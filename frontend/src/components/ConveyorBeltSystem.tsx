/**
 * ConveyorBeltSystem — 传送带驱动管道
 *
 * 每个物理步前，对 ECS 中含 conveyorBelt 组件的实体（传送带）：
 * 1. 以传送带位姿构造局部坐标架（可滑动传送带取 Rapier body 实时位姿，否则用 transform 组件）
 * 2. 检测盒 = 带体局部系 AABB + 顶面上方 BELT_TOP_MARGIN 余量（纯 JS 判定，同 SpliceRenderer 范式）
 * 3. 盒内 dynamic 刚体按库仑摩擦模型向带速收敛（conveyorCalc.conveyorAccel）：
 *    驱动加速度上限 μg，μ = 带顶面摩擦 × 物体摩擦（与 collider Multiply 合成规则一致），
 *    能一步收敛时直接吸附到带速（静摩擦捕捉）
 *
 * 关键设计：
 * - 用 `useBeforePhysicsStep`（与 ForceFieldSystem 一致），每步从 store 取最新状态，
 *   因此属性面板改带速/摩擦即时生效，无需命令式同步通道。
 * - 步长 dt 取自 `world.timestep`（Scene3D 的 Physics timeStep），不硬编码。
 * - 改速度用 setLinvel 的增量形式（v + Δv），只调整局部 X 分量，不影响竖直/横向运动。
 * - 防御：所有 Rapier 方法调用前做 typeof 检查（StrictMode 双挂载下 ref 可能短暂失效）。
 *
 * 不挂载任何 JSX，纯 hook side-effect 组件。
 */

import { useBeforePhysicsStep as useBeforeStep } from '@react-three/rapier';
import { useSimulationStore } from '../store';
import { useRigidBodyRefRegistry } from './RigidBodyRefContext';
import {
  beltFrameFromPose,
  beltFrameFromQuatPose,
  beltBox,
  isInsideBeltBox,
  localXVelocity,
  conveyorAccel,
  worldDeltaFromLocalX,
  colliderHalfHeight,
  type BeltFrame,
} from '../ecs/conveyorCalc';
import type {
  ColliderComponent,
  ConveyorBeltComponent,
  RigidBodyComponent,
  TransformComponent,
} from '../ecs/types';

/** world.timestep 不可用时的回退步长（与 Scene3D.tsx 中 Physics timeStep 一致） */
const FALLBACK_DT = 1 / 120;

export function ConveyorBeltSystem() {
  const { getRef } = useRigidBodyRefRegistry();

  useBeforeStep((world) => {
    const state = useSimulationStore.getState();
    const entities = state.entities;
    if (entities.size === 0) return;

    const dt = typeof world?.timestep === 'number' && world.timestep > 0 ? world.timestep : FALLBACK_DT;

    // ── 1. 收集传送带快照（位姿 + 带速 + 顶面摩擦）──
    const belts: Array<{ entityId: string; speed: number; topFriction: number; frame: BeltFrame; box: ReturnType<typeof beltBox> }> = [];

    for (const [entityId, entity] of entities) {
      const belt = entity.components.get('conveyorBelt') as ConveyorBeltComponent | undefined;
      if (!belt || belt.speed === 0) continue;

      const rb = entity.components.get('rigidBody') as RigidBodyComponent | undefined;
      const collider = entity.components.get('collider') as ColliderComponent | undefined;
      const tr = entity.components.get('transform') as TransformComponent | undefined;
      if (!rb || !collider || !tr) continue;

      // 位姿：dynamic（可滑动）传送带取物理体实时位姿，fixed 用 transform 组件
      let frame: BeltFrame;
      const ref = getRef(entityId);
      const body = ref?.current;
      if (rb.kind === 'dynamic' && body && typeof body.translation === 'function' && typeof body.rotation === 'function') {
        frame = beltFrameFromQuatPose(body.translation(), body.rotation());
      } else {
        frame = beltFrameFromPose(tr.position, tr.rotation);
      }

      // 顶面摩擦：有 faces 取 'top' 面（pinned 视为 ∞，同 EntityRenderer 的 1e6 语义），否则回退 rigidBody.friction
      let topFriction = rb.friction;
      const topFace = collider.faces?.find((f) => f.id === 'top');
      if (topFace) topFriction = topFace.pinned ? 1e6 : topFace.friction;

      belts.push({ entityId, speed: belt.speed, topFriction, frame, box: beltBox(collider.params) });
    }

    if (belts.length === 0) return;

    // ── 2. 对检测盒内的 dynamic 刚体施加摩擦牵引 ──
    for (const belt of belts) {
      for (const [entityId, entity] of entities) {
        if (entityId === belt.entityId) continue;
        if (entity.components.has('constraint')) continue;
        const rbComp = entity.components.get('rigidBody') as RigidBodyComponent | undefined;
        if (!rbComp || rbComp.kind !== 'dynamic') continue;

        const ref = getRef(entityId);
        const body = ref?.current;
        if (!body || typeof body.translation !== 'function') continue;
        if (typeof body.linvel !== 'function' || typeof body.setLinvel !== 'function') continue;

        const pos = body.translation();
        // 检测判定考虑被驱物体半高（大物体底部贴带面但中心高出默认余量的情形）
        const objCollider = entity.components.get('collider') as ColliderComponent | undefined;
        const objHalfH = objCollider ? colliderHalfHeight(objCollider.shape, objCollider.params) : undefined;
        if (!isInsideBeltBox(pos, belt.frame, belt.box, objHalfH)) continue;

        const vel = body.linvel();
        const relVx = localXVelocity(vel, belt.frame) - belt.speed;
        if (relVx === 0) continue;

        const mu = belt.topFriction * rbComp.friction;
        const dv = conveyorAccel(relVx, mu, dt);
        if (dv === 0) continue;

        const d = worldDeltaFromLocalX(dv, belt.frame);
        body.setLinvel({ x: vel.x + d.x, y: vel.y + d.y, z: vel.z + d.z }, true);
      }
    }
  });

  return null;
}
