/**
 * conveyorCalc 纯函数单元测试
 *
 * 覆盖：检测盒 AABB 判定（含旋转局部系）、摩擦驱动收敛、
 * 静摩擦捕捉、负带速反向、μ=0 不驱动、局部 X 增量转世界系。
 */

import { describe, it, expect } from 'vitest';
import {
  BELT_TOP_MARGIN,
  GRAVITY,
  beltFrameFromPose,
  beltFrameFromQuatPose,
  beltBox,
  isInsideBeltBox,
  localXVelocity,
  conveyorAccel,
  worldDeltaFromLocalX,
  colliderHalfHeight,
} from '../conveyorCalc';

const PARAMS = { halfWidth: 3, halfHeight: 0.15, halfDepth: 1.5 };
const IDENTITY: [number, number, number] = [0, 0, 0];

describe('colliderHalfHeight', () => {
  it('各形状 Y 半高：球=半径 / 方块=halfHeight / 圆柱=halfHeight / 凸形=轮廓Y半高', () => {
    expect(colliderHalfHeight('sphere', { radius: 2 })).toBe(2);
    expect(colliderHalfHeight('cuboid', { halfWidth: 3, halfHeight: 0.15, halfDepth: 1.5 })).toBeCloseTo(0.15, 10);
    expect(colliderHalfHeight('cylinder', { radius: 0.5, halfHeight: 1.2 })).toBeCloseTo(1.2, 10);
    const profile: [number, number][] = [[-1, 0], [1, 0], [1, 0.8], [-1, 0.8]];
    expect(colliderHalfHeight('convexProfile', { profile, thickness: 2, mode: 'extrude' })).toBeCloseTo(0.8, 10);
  });
});

describe('beltBox 检测盒', () => {
  it('覆盖带体并向上延伸 BELT_TOP_MARGIN', () => {
    const box = beltBox(PARAMS);
    const yMin = box.center[1] - box.halfExtents[1];
    const yMax = box.center[1] + box.halfExtents[1];
    expect(yMax).toBeCloseTo(0.15 + BELT_TOP_MARGIN, 10);
    expect(yMin).toBeLessThanOrEqual(-0.15);
    expect(box.halfExtents[0]).toBeCloseTo(3, 10);
    expect(box.halfExtents[2]).toBeCloseTo(1.5, 10);
  });
});

describe('isInsideBeltBox', () => {
  const frame = beltFrameFromPose([0, 2, 0], IDENTITY);
  const box = beltBox(PARAMS);

  it('带面上的物体（中心在顶面上方）在盒内', () => {
    // 球半径 0.3 静止在带上：中心 y = 2 + 0.15 + 0.3
    expect(isInsideBeltBox({ x: 1, y: 2.45, z: 0 }, frame, box)).toBe(true);
  });

  it('盒外点判定：x 超出半宽 / y 高出余量 / z 超出半深', () => {
    expect(isInsideBeltBox({ x: 3.2, y: 2.45, z: 0 }, frame, box)).toBe(false);
    expect(isInsideBeltBox({ x: 0, y: 2 + 0.15 + BELT_TOP_MARGIN + 0.1, z: 0 }, frame, box)).toBe(false);
    expect(isInsideBeltBox({ x: 0, y: 2.45, z: 1.6 }, frame, box)).toBe(false);
  });

  it('按物体半高放宽：半径 2m 大球静止在带面上 → 盒内（中心高出默认余量）', () => {
    // 大球 r=2 静止在带上：中心 y = 2 + 0.15 + 2 = 4.15（远超默认余量 0.6）
    expect(isInsideBeltBox({ x: 0, y: 4.15, z: 0 }, frame, box, 2)).toBe(true);
    // 不传半高时仍按默认余量判定 → 盒外（向后兼容）
    expect(isInsideBeltBox({ x: 0, y: 4.15, z: 0 }, frame, box)).toBe(false);
  });

  it('按物体半高放宽：0.3 小球在带面上方 3m 飞过 → 盒外（不误驱动）', () => {
    expect(isInsideBeltBox({ x: 0, y: 2 + 0.15 + 3, z: 0 }, frame, box, 0.3)).toBe(false);
  });

  it('放宽只向上：带体下方的物体不落入盒内', () => {
    // 盒底不随半高拉深：中心在带体下方 1m 处（如从带下穿过）→ 盒外
    expect(isInsideBeltBox({ x: 0, y: 2 - 0.15 - 1, z: 0 }, frame, box, 2)).toBe(false);
  });

  it('旋转 90°（绕 Y 轴）的传送带：局部 X 对齐世界 −Z', () => {
    const rotFrame = beltFrameFromPose([0, 2, 0], [0, Math.PI / 2, 0]);
    // 世界 −Z 方向 2m 处 = 局部 +X 方向 2m 处（半宽 3 内）→ 在盒内
    expect(isInsideBeltBox({ x: 0, y: 2.45, z: -2 }, rotFrame, box)).toBe(true);
    // 世界 +X 方向 2m 处 = 局部 +Z 方向 2m 处（半深 1.5 外）→ 在盒外
    expect(isInsideBeltBox({ x: 2, y: 2.45, z: 0 }, rotFrame, box)).toBe(false);
  });
});

describe('localXVelocity / worldDeltaFromLocalX', () => {
  it('恒等旋转下局部 X = 世界 X', () => {
    const frame = beltFrameFromPose([0, 0, 0], IDENTITY);
    expect(localXVelocity({ x: 1.5, y: -3, z: 0.7 }, frame)).toBeCloseTo(1.5, 10);
  });

  it('绕 Y 轴 90° 时局部 X 对齐世界 −Z，增量可往返转换', () => {
    const frame = beltFrameFromPose([0, 0, 0], [0, Math.PI / 2, 0]);
    expect(localXVelocity({ x: 0, y: 0, z: -2 }, frame)).toBeCloseTo(2, 6);
    const d = worldDeltaFromLocalX(1, frame);
    expect(d.x).toBeCloseTo(0, 6);
    expect(d.z).toBeCloseTo(-1, 6);
  });

  it('beltFrameFromQuatPose 与欧拉路径一致', () => {
    const q = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }; // 绕 Y 90°
    const frame = beltFrameFromQuatPose({ x: 0, y: 0, z: 0 }, q);
    expect(localXVelocity({ x: 0, y: 0, z: -2 }, frame)).toBeCloseTo(2, 6);
  });
});

describe('conveyorAccel 摩擦驱动', () => {
  const dt = 1 / 120;
  // maxDv = DRIVE_COMPENSATION × μ·g·dt（2×：1× 抵消 Rapier 静止带面摩擦，1× 真实驱动）

  it('相对速度大时按 2μg·dt 限速收敛', () => {
    // relVx = 5（物体比带快），μ = 0.3 → Δv = −2·μ·g·dt
    const dv = conveyorAccel(5, 0.3, dt);
    expect(dv).toBeCloseTo(-2 * 0.3 * GRAVITY * dt, 10);
  });

  it('物体比带慢时正向加速', () => {
    const dv = conveyorAccel(-5, 0.3, dt);
    expect(dv).toBeCloseTo(2 * 0.3 * GRAVITY * dt, 10);
  });

  it('能一步收敛时静摩擦捕捉（直接吸附到带速）', () => {
    // |relVx| = 0.01 < 2μg·dt ≈ 0.049 → Δv = −relVx
    expect(conveyorAccel(0.01, 0.3, dt)).toBeCloseTo(-0.01, 10);
    expect(conveyorAccel(-0.01, 0.3, dt)).toBeCloseTo(0.01, 10);
  });

  it('μ = 0 不驱动', () => {
    expect(conveyorAccel(5, 0, dt)).toBe(0);
  });

  it('反复迭代收敛到带速（含负带速反向）', () => {
    // 模拟物体从静止被 μ=0.3 的带牵引到 speed = −2
    let v = 0;
    const speed = -2;
    for (let i = 0; i < 120 * 10; i++) {
      v += conveyorAccel(v - speed, 0.3, dt);
    }
    expect(v).toBeCloseTo(speed, 6);
  });
});
