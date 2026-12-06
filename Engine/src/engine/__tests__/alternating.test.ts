import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 交变电磁场基准(调研报告 §3.4 挑战 5 / P2):全部对照解析解。
 * 方波翻转由 fieldTimeProbes 精确切步;场景 ground 均 −100,区域取大矩形。
 */

/** 推进到精确时刻(末步取部分步长) */
function stepTo(engine: Engine<BasicSimState>, t: number): void {
  while (engine.simTime < t - 1e-12) {
    engine.step(Math.min(engine.H, t - engine.simTime));
  }
}

const BIG_RECT = { shape: 'rect', x0: -50, y0: -50, x1: 50, y1: 50 } as const;

/** 方波 E 场景(T = 2,duty = 0.5,E0 = 1 沿 +x) */
function squareEDSL() {
  return {
    env: { g: 10, ground: -100 },
    objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
    structures: [],
    fields: [
      {
        type: 'field',
        id: 'E1',
        kind: 'E',
        region: BIG_RECT,
        E: [1, 0],
        time: { kind: 'square', period: 2, duty: 0.5 },
      },
    ],
    init: [{ obj: 'p', at: [0, 0], vel: [0, 0] }],
  };
}

describe('交变电磁场(P2)', () => {
  it('正弦 E:v_y(t) = (E0/ω)(1−cos ωt),t=1 达 4/π,t=2 回零', () => {
    // E(t) = 2·sin(πt) ŷ,q = m = 1,v₀ = 0
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
      structures: [],
      fields: [
        {
          type: 'field',
          id: 'E1',
          kind: 'E',
          region: BIG_RECT,
          E: [0, 2],
          time: { kind: 'sine', omega: Math.PI, phase: 0 },
        },
      ],
      init: [{ obj: 'p', at: [0, 0], vel: [0, 0] }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 1);
    let b = engine.state.objects.get('p')!;
    expect(b.vel[1]).toBeCloseTo(4 / Math.PI, 6); // (2/π)(1−cos π) = 4/π
    expect(Math.abs(b.vel[0])).toBeLessThan(1e-12);
    stepTo(engine, 2);
    b = engine.state.objects.get('p')!;
    expect(Math.abs(b.vel[1])).toBeLessThan(1e-6); // (2/π)(1−cos 2π) = 0
    // 零初始能量场景(gravity:false 且 v₀=0):用绝对残差(relResidual 相对基准失效)
    expect(Math.abs(engine.energy.residual)).toBeLessThan(1e-9);
  });

  it('方波 E 精确对齐:分段线性速度 v(1)=1, v(2)=0, v(3)=1', () => {
    // f: [0,1) +1,[1,2) −1 交替;a = ±1,翻转时刻与事件切步对齐
    const { scene } = compileScene(squareEDSL());
    const engine = new Engine(scene);
    stepTo(engine, 1);
    expect(engine.state.objects.get('p')!.vel[0]).toBeCloseTo(1, 6);
    stepTo(engine, 2);
    expect(engine.state.objects.get('p')!.vel[0]).toBeCloseTo(0, 6);
    stepTo(engine, 3);
    const b = engine.state.objects.get('p')!;
    expect(b.vel[0]).toBeCloseTo(1, 6);
    expect(b.pos[0]).toBeCloseTo(1.5, 6); // 三角波位移:0.5 + 1.0 + 0.5(此处为 x(3))
    expect(Math.abs(engine.energy.residual)).toBeLessThan(1e-9); // 零初始能量:绝对残差
  });

  it('方波 B 反转旋向:前段顺时针圆,翻转后逆时针圆,速率不变', () => {
    // q = m = 1,v = 2,B0 = 2 → r = mv/(qB0) = 1,ω = 2;方波 T = 2(duty 0.5),首翻 t = 1
    // 引擎约定 a = (qB/m)[v_y, −v_x]:前段(0≤t<1)vx = 2cos2t, vy = −2sin2t(顺时针),
    // pos = (sin2t, cos2t − 1);翻转后 B → −2,速度矢量改逆时针旋转
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
      structures: [],
      fields: [
        {
          type: 'field',
          id: 'B1',
          kind: 'B',
          region: { shape: 'rect', x0: -6, y0: -6, x1: 6, y1: 6 },
          B: 2,
          time: { kind: 'square', period: 2, duty: 0.5 },
        },
      ],
      init: [{ obj: 'p', at: [0, 0], vel: [2, 0] }],
    });
    const engine = new Engine(scene);
    // 翻转前 1/4 回旋周期(t = π/4):pos = (1, −1)
    stepTo(engine, Math.PI / 4);
    let b = engine.state.objects.get('p')!;
    expect(b.pos[0]).toBeCloseTo(1, 6);
    expect(b.pos[1]).toBeCloseTo(-1, 6);
    expect(Math.hypot(b.vel[0], b.vel[1])).toBeCloseTo(2, 9); // B 不做功
    // 翻转后 1/4 周期(t = 1 + π/4):解析延拓(两段圆弧拼接)
    const s2 = Math.sin(2);
    const c2 = Math.cos(2);
    stepTo(engine, 1 + Math.PI / 4);
    b = engine.state.objects.get('p')!;
    expect(b.pos[0]).toBeCloseTo(2 * s2 + c2, 6);
    expect(b.pos[1]).toBeCloseTo(2 * c2 - 1 - s2, 6);
    expect(Math.hypot(b.vel[0], b.vel[1])).toBeCloseTo(2, 9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:方波场景两次运行逐位一致', () => {
    const mk = () => compileScene(squareEDSL()).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 5000; i++) e.step(e.H);
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
