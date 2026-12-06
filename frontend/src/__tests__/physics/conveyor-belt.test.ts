/**
 * 传送带物理回归 — 真实 Rapier 仿真（与生产同引擎、同一份 conveyorCalc 驱动逻辑）
 *
 * 场景：fixed cuboid 传送带（6×0.15×1.5，顶面 y=2.15）+ dynamic 方块（半高 0.3，落放在带面上）。
 * 每步 world.step() 前执行与 ConveyorBeltSystem 相同的驱动：
 *   检测盒判定 → conveyorAccel（maxDv = 2μg·dt，1× 抵消 Rapier 静止带面摩擦）→ setLinvel 增量
 *
 * 验收：
 * - 正常摩擦（μ = 0.5×0.6 = 0.3）：方块净加速 a ≈ μg，约 0.7s 收敛到带速 2 m/s，之后跟随带速
 * - 低摩擦（μ = 0.02×0.02）：驱动极弱，方块打滑，2s 后远未达到带速
 */

import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  beltFrameFromPose,
  beltBox,
  isInsideBeltBox,
  localXVelocity,
  conveyorAccel,
  worldDeltaFromLocalX,
} from '../../ecs/conveyorCalc';

const DT = 1 / 120;
const BELT_Y = 2;
const BELT_TOP = BELT_Y + 0.15;
const BOX_HALF = 0.3;
const BELT_SPEED = 2;
const BELT_PARAMS = { halfWidth: 6, halfHeight: 0.15, halfDepth: 1.5 };

interface RunResult {
  vx: number[];   // 每步方块 x 速度
  x: number[];    // 每步方块 x 位置
  y: number[];    // 每步方块 y 位置
}

/** 用生产同款 conveyorCalc 逻辑驱动方块，跑 seconds 秒 */
function runBelt(beltMu: number, boxMu: number, seconds: number): RunResult {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;

  // 传送带：fixed 体 + cuboid collider（Multiply 合成，同生产 EntityRenderer）
  const beltBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, BELT_Y, 0));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(6, 0.15, 1.5)
      .setFriction(beltMu)
      .setRestitution(0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply),
    beltBody,
  );

  // 方块：静止落放在带面中央（锁定旋转，隔离倾覆力矩，专注验证线速度收敛；
  // 生产中方块受带面摩擦倾覆属真实物理行为）
  const boxBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, BELT_TOP + BOX_HALF, 0).lockRotations(),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(BOX_HALF, BOX_HALF, BOX_HALF)
      .setFriction(boxMu)
      .setRestitution(0)
      .setDensity(1)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply),
    boxBody,
  );

  // 传送带局部系（fixed → transform 位姿）
  const frame = beltFrameFromPose([0, BELT_Y, 0], [0, 0, 0]);
  const box = beltBox(BELT_PARAMS);
  const mu = beltMu * boxMu;

  const result: RunResult = { vx: [], x: [], y: [] };
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    // ── 与 ConveyorBeltSystem 相同的驱动 ──
    const pos = boxBody.translation();
    if (isInsideBeltBox(pos, frame, box)) {
      const vel = boxBody.linvel();
      const relVx = localXVelocity(vel, frame) - BELT_SPEED;
      if (relVx !== 0) {
        const dv = conveyorAccel(relVx, mu, DT);
        if (dv !== 0) {
          const d = worldDeltaFromLocalX(dv, frame);
          boxBody.setLinvel({ x: vel.x + d.x, y: vel.y + d.y, z: vel.z + d.z }, true);
        }
      }
    }
    world.step();
    const v = boxBody.linvel();
    const p = boxBody.translation();
    result.vx.push(v.x);
    result.x.push(p.x);
    result.y.push(p.y);
  }
  world.free();
  return result;
}

describe('传送带 — 方块驱动收敛', () => {
  let normal: RunResult;
  let slippery: RunResult;

  beforeAll(async () => {
    await RAPIER.init();
    normal = runBelt(0.5, 0.6, 3);      // μ = 0.3
    slippery = runBelt(0.02, 0.02, 2);  // μ = 4e-4
  }, 60000);

  it('正常摩擦：方块收敛到带速 2 m/s（末 0.5s 平均误差 < 0.1）', () => {
    const tail = normal.vx.slice(-Math.round(0.5 / DT));
    const mean = tail.reduce((a, b) => a + b, 0) / tail.length;
    expect(mean).toBeGreaterThan(BELT_SPEED - 0.1);
    expect(mean).toBeLessThan(BELT_SPEED + 0.1);
  });

  it('正常摩擦：方块被输送（3s 内 x 位移 > 1m）且留在带面上', () => {
    expect(normal.x[normal.x.length - 1] - normal.x[0]).toBeGreaterThan(1);
    for (const y of normal.y) {
      expect(Math.abs(y - (BELT_TOP + BOX_HALF))).toBeLessThan(0.15);
    }
  });

  it('低摩擦：方块打滑，2s 后远未达到带速（vx < 0.5）', () => {
    const tail = slippery.vx.slice(-Math.round(0.5 / DT));
    const mean = tail.reduce((a, b) => a + b, 0) / tail.length;
    expect(mean).toBeLessThan(0.5);
    expect(mean).toBeGreaterThanOrEqual(0); // 不会反向
  });
});
