/**
 * conveyorCalc — 传送带驱动计算核心（纯函数）
 *
 * 模型：库仑摩擦驱动。带面以 speed 沿实体局部 +X 运动，
 * 带面上方检测盒内的 dynamic 刚体受摩擦牵引，切向速度向带速收敛：
 *   每步速度增量 Δv = clamp(−relVx, −maxDv, +maxDv)
 *   relVx = 物体局部 X 速度 − 带速
 *   maxDv = DRIVE_COMPENSATION × μ·g·dt
 *   μ = 带顶面摩擦 × 物体摩擦（与 collider 的 Multiply 合成规则一致）
 * 能一步收敛（|relVx| ≤ maxDv）时直接吸附到带速（静摩擦捕捉）。
 *
 * 为什么 DRIVE_COMPENSATION = 2：Rapier 里的带面 collider 实际是静止的，
 * 接触摩擦会把带面上的物体往「相对静止带面 = 速度 0」拖（减速度 μg）。
 * 真实传送带的摩擦应把物体往「带速」拖。本系统额外施加 2×μg 上限：
 * 1×μg 抵消 Rapier 静止带面的错误摩擦，1×μg 是真实带面摩擦驱动，
 * 净效果 = 物体以 a = μg 向带速收敛（与真实传送带一致）。
 *
 * 检测盒：传送带局部系 AABB —— 覆盖带体并向上延伸 BELT_TOP_MARGIN，
 * 使静止在带面上的物体（中心约在顶面之上一个半径/半高）稳定落入盒内。
 * 已知限制：中心高出顶面超过 BELT_TOP_MARGIN 的大物体（半高 > 0.6m）不受驱动。
 */

import * as THREE from 'three';
import type { ColliderParams, ColliderShape } from './types';
import { boundsCorners } from './placementCalc';

/** 顶面上方检测余量 (m)——覆盖默认尺寸物体（球半径/方块半高 ≤ 0.6）静止在带面上的情形 */
export const BELT_TOP_MARGIN = 0.6;
/** 盒底向下余量 (m)，容错穿透 */
export const BELT_BOTTOM_MARGIN = 0.02;
/** 重力加速度 (m/s²)，用于摩擦驱动加速度上限 μg */
export const GRAVITY = 9.81;
/** 驱动补偿系数：1× 抵消 Rapier 静止带面摩擦，1× 提供真实带面摩擦驱动 */
export const DRIVE_COMPENSATION = 2;

/**
 * 物体局部 AABB 的 Y 半高（复用 placementCalc.boundsCorners）。
 * 用于按被驱物体尺寸放宽检测盒——大物体（半高 > BELT_TOP_MARGIN）
 * 静止在带面上时中心高出默认余量，需按其实际半高判定。
 */
export function colliderHalfHeight(shape: ColliderShape, params: ColliderParams): number {
  let halfH = 0;
  for (const c of boundsCorners(shape, params)) {
    halfH = Math.max(halfH, Math.abs(c[1]));
  }
  return halfH;
}

/** 传送带局部坐标架（origin + 双向四元数） */
export interface BeltFrame {
  origin: THREE.Vector3;
  quat: THREE.Quaternion;     // 局部 → 世界
  quatInv: THREE.Quaternion;  // 世界 → 局部
}

/** 由实体位姿（位置 + 欧拉 XYZ 旋转）构造局部坐标架 */
export function beltFrameFromPose(
  position: [number, number, number],
  rotation: [number, number, number],
): BeltFrame {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ'));
  return {
    origin: new THREE.Vector3(...position),
    quat,
    quatInv: quat.clone().invert(),
  };
}

/** 由实体位姿（位置 + 四元数）构造局部坐标架（用于 dynamic 传送带取 Rapier 实时位姿） */
export function beltFrameFromQuatPose(
  position: { x: number; y: number; z: number },
  quaternion: { x: number; y: number; z: number; w: number },
): BeltFrame {
  const quat = new THREE.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  return {
    origin: new THREE.Vector3(position.x, position.y, position.z),
    quat,
    quatInv: quat.clone().invert(),
  };
}

/** 传送带检测盒（局部系）：中心沿 +Y 偏移，上半部分高出于顶面 */
export function beltBox(params: ColliderParams): { center: [number, number, number]; halfExtents: [number, number, number] } {
  const hw = params.halfWidth ?? 1;
  const hh = params.halfHeight ?? 0.15;
  const hd = params.halfDepth ?? 1;
  const yMin = -hh - BELT_BOTTOM_MARGIN;
  const yMax = hh + BELT_TOP_MARGIN;
  return {
    center: [0, (yMin + yMax) / 2, 0],
    halfExtents: [hw, (yMax - yMin) / 2, hd],
  };
}

/** 世界坐标点是否落在检测盒内（局部系 AABB 判定） */
export function isInsideBeltBox(
  worldPos: { x: number; y: number; z: number },
  frame: BeltFrame,
  box: { center: [number, number, number]; halfExtents: [number, number, number] },
  objectHalfHeight?: number,
): boolean {
  const v = new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z).sub(frame.origin).applyQuaternion(frame.quatInv);
  // 顶余量按被驱物体半高放宽（只向上扩，盒底不变——大物体中心高出默认余量但底部仍贴在带面上）
  const topMargin = Math.max(BELT_TOP_MARGIN, (objectHalfHeight ?? 0) + 0.1);
  const yMin = box.center[1] - box.halfExtents[1];
  const yMax = box.center[1] + box.halfExtents[1] - BELT_TOP_MARGIN + topMargin;
  return (
    Math.abs(v.x - box.center[0]) <= box.halfExtents[0] &&
    v.y >= yMin &&
    v.y <= yMax &&
    Math.abs(v.z - box.center[2]) <= box.halfExtents[2]
  );
}

/** 世界速度在局部 X 轴（带运动方向）上的分量 */
export function localXVelocity(
  worldVel: { x: number; y: number; z: number },
  frame: BeltFrame,
): number {
  const v = new THREE.Vector3(worldVel.x, worldVel.y, worldVel.z).applyQuaternion(frame.quatInv);
  return v.x;
}

/**
 * 本步摩擦驱动速度增量（局部 X 方向，m/s）。
 * @param relVx 物体相对带面的切向速度（v_body_x − speed）
 * @param mu    合成摩擦系数（带面摩擦 × 物体摩擦）
 * @param dt    物理步长 (s)
 */
export function conveyorAccel(relVx: number, mu: number, dt: number): number {
  if (mu <= 0 || dt <= 0) return 0;
  const maxDv = DRIVE_COMPENSATION * mu * GRAVITY * dt;
  // 能一步收敛 → 静摩擦捕捉，直接吸附到带速
  if (Math.abs(relVx) <= maxDv) return -relVx;
  return -Math.sign(relVx) * maxDv;
}

/** 局部 X 方向的速度增量转换为世界系速度向量 */
export function worldDeltaFromLocalX(
  dv: number,
  frame: BeltFrame,
): { x: number; y: number; z: number } {
  const v = new THREE.Vector3(dv, 0, 0).applyQuaternion(frame.quat);
  return { x: v.x, y: v.y, z: v.z };
}
