import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 万有引力与航天基准(调研报告 §3.2 P1):全部对照解析解。
 * 场景统一 ground: -1e9、物体 gravity: false(均匀重力与万有引力是独立概念)。
 */

/** 推进到精确时刻(末步取部分步长) */
function stepTo(engine: Engine<BasicSimState>, t: number): void {
  while (engine.simTime < t - 1e-12) {
    engine.step(Math.min(engine.H, t - engine.simTime));
  }
}

/** 圆轨道 DSL:G=1,M=10,半径 r 切向出发(逆时针) */
function circularDSL(r: number, objId = 'p') {
  const v = Math.sqrt(10 / r);
  return {
    env: { g: 10, ground: -1e9 },
    objects: [{ id: objId, m: 1, gravity: false }],
    structures: [],
    gravity: { G: 1, centers: [{ pos: [0, 0], M: 10 }] },
    init: [{ obj: objId, at: [r, 0], vel: [0, v] }],
  };
}

describe('万有引力与航天(P1)', () => {
  it('圆轨道:r = 1,v = √10,一整周期回到出发点,速率恒定', () => {
    const v0 = Math.sqrt(10);
    const { scene } = compileScene(circularDSL(1));
    const engine = new Engine(scene);
    const T = (2 * Math.PI) / Math.sqrt(10);
    stepTo(engine, T);
    const b = engine.state.objects.get('p')!;
    expect(Math.abs(b.pos[0] - 1)).toBeLessThan(1e-4);
    expect(Math.abs(b.pos[1])).toBeLessThan(1e-4);
    const speed = Math.hypot(b.vel[0], b.vel[1]);
    expect(Math.abs(speed / v0 - 1)).toBeLessThan(1e-9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('椭圆轨道:比能与角动量守恒,每周期回到近地点', () => {
    // v₀ = 1.2√10 > v_circ:[1,0] 为近地点;ε = v²/2 − GM/r = −2.8 → a = 25/14
    const v0 = 1.2 * Math.sqrt(10);
    const { scene } = compileScene({
      env: { g: 10, ground: -1e9 },
      objects: [{ id: 'p', m: 1, gravity: false }],
      structures: [],
      gravity: { G: 1, centers: [{ pos: [0, 0], M: 10 }] },
      init: [{ obj: 'p', at: [1, 0], vel: [0, v0] }],
    });
    const engine = new Engine(scene);
    const a = 25 / 14;
    const T = 2 * Math.PI * Math.sqrt((a * a * a) / 10);
    const L0 = 1 * v0; // 比角动量 |x·vy − y·vx|(m = 1)
    const eps0 = (v0 * v0) / 2 - 10; // 比能 = −2.8
    // 中途任取一点:角动量/比能守恒
    stepTo(engine, T / 3);
    let b = engine.state.objects.get('p')!;
    const L1 = Math.abs(b.pos[0] * b.vel[1] - b.pos[1] * b.vel[0]);
    const eps1 = (b.vel[0] ** 2 + b.vel[1] ** 2) / 2 - 10 / Math.hypot(b.pos[0], b.pos[1]);
    expect(Math.abs(L1 / L0 - 1)).toBeLessThan(1e-9);
    expect(Math.abs(eps1 / eps0 - 1)).toBeLessThan(1e-9);
    // 第一圈回到近地点
    stepTo(engine, T);
    b = engine.state.objects.get('p')!;
    expect(Math.abs(b.pos[0] - 1)).toBeLessThan(1e-3);
    expect(Math.abs(b.pos[1])).toBeLessThan(1e-3);
    // 第二圈再验角动量
    stepTo(engine, 2 * T);
    b = engine.state.objects.get('p')!;
    expect(Math.abs(b.pos[0] - 1)).toBeLessThan(1e-3);
    expect(Math.abs(b.pos[1])).toBeLessThan(1e-3);
    const L2 = Math.abs(b.pos[0] * b.vel[1] - b.pos[1] * b.vel[0]);
    expect(Math.abs(L2 / L0 - 1)).toBeLessThan(1e-9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('开普勒第三定律:T²/r³ 一致(T₂ = 8·T₁),周期点双双回归', () => {
    const { scene } = compileScene({
      env: { g: 10, ground: -1e9 },
      objects: [
        { id: 'p1', m: 1, gravity: false },
        { id: 'p2', m: 1, gravity: false },
      ],
      structures: [],
      gravity: { G: 1, centers: [{ pos: [0, 0], M: 10 }] },
      init: [
        { obj: 'p1', at: [1, 0], vel: [0, Math.sqrt(10)] },
        { obj: 'p2', at: [4, 0], vel: [0, Math.sqrt(2.5)] },
      ],
    });
    const engine = new Engine(scene);
    const T1 = 2 * Math.PI * Math.sqrt(1 / 10);
    const T2 = 2 * Math.PI * Math.sqrt(64 / 10);
    expect(Math.abs((T1 * T1) / 1 / ((T2 * T2) / 64) - 1)).toBeLessThan(1e-12); // 定律解析自洽
    stepTo(engine, T1);
    let b1 = engine.state.objects.get('p1')!;
    expect(Math.abs(b1.pos[0] - 1)).toBeLessThan(1e-3); // p1 第一圈回归
    expect(Math.abs(b1.pos[1])).toBeLessThan(1e-3);
    stepTo(engine, T2); // T2 = 8·T1:p2 第一圈、p1 第八圈同时回归
    b1 = engine.state.objects.get('p1')!;
    const b2 = engine.state.objects.get('p2')!;
    expect(Math.abs(b1.pos[0] - 1)).toBeLessThan(1e-3);
    expect(Math.abs(b1.pos[1])).toBeLessThan(1e-3);
    expect(Math.abs(b2.pos[0] - 4)).toBeLessThan(1e-3);
    expect(Math.abs(b2.pos[1])).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('变轨冲量:T/4 处切向加速 → 新椭圆周期回归,kickWork 入账', () => {
    // t = T/4 时物体在 [0,1],速度 [−√10, 0];切向 kick dv = [−0.2√10, 0]
    // (简报写的 [0, +0.2√10] 在该点是径向,与其自身 ε′ 公式矛盾;切向应为 −x)
    const v0 = Math.sqrt(10);
    const T = (2 * Math.PI) / Math.sqrt(10);
    const { scene } = compileScene({
      env: { g: 10, ground: -1e9 },
      objects: [{ id: 'p', m: 1, gravity: false }],
      structures: [],
      gravity: { G: 1, centers: [{ pos: [0, 0], M: 10 }] },
      kicks: [{ obj: 'p', t: T / 4, dv: [-0.2 * v0, 0] }],
      init: [{ obj: 'p', at: [1, 0], vel: [0, v0] }],
    });
    const engine = new Engine(scene);
    // kick 后:ε′ = (1.2√10)²/2 − 10 = −2.8 → a′ = 25/14,T′ = 2π√(a′³/10);kick 点为近地点
    const a1 = 25 / 14;
    const T1 = 2 * Math.PI * Math.sqrt((a1 * a1 * a1) / 10);
    stepTo(engine, T / 4 + T1);
    const rec = engine.state.extra.get('rec:kick:p')!;
    expect(rec).toBeDefined();
    expect(rec[0]).toBeCloseTo(T / 4, 6);
    expect(rec[1]).toBeCloseTo(-v0, 6); // kick 前速度
    expect(Math.abs(rec[2])).toBeLessThan(1e-7); // vy 过零点,落点早 ≤1e-9 s → 残差 ~a·δt
    expect(rec[3]).toBeCloseTo(-1.2 * v0, 6); // kick 后速度
    expect(Math.abs(rec[4])).toBeLessThan(1e-7);
    // ΔKE = ½·1·((1.2√10)² − 10) = 2.2,能量账以 −W 入账
    expect(engine.energy.terms['world:kickWork']).toBeCloseTo(-2.2, 9);
    // 新椭圆一整周期回到 kick 点 [0,1]
    const b = engine.state.objects.get('p')!;
    expect(Math.abs(b.pos[0])).toBeLessThan(2e-3);
    expect(Math.abs(b.pos[1] - 1)).toBeLessThan(2e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('双星:质心不动,ω = √(G(m₁+m₂)/d³),一整周期各自回归', () => {
    // m₁ = 1 在 [−2/3, 0],m₂ = 2 在 [1/3, 0](质心在原点,d = 1),ω = √3
    // 同向(逆时针)公转:m₁ 在 −x 侧速度 +y,m₂ 在 +x 侧速度 −y
    const omega = Math.sqrt(3);
    const { scene } = compileScene({
      env: { g: 10, ground: -1e9 },
      objects: [
        { id: 's1', m: 1, gravity: false },
        { id: 's2', m: 2, gravity: false },
      ],
      structures: [],
      gravity: { G: 1, pairwise: true },
      init: [
        { obj: 's1', at: [-2 / 3, 0], vel: [0, (omega * 2) / 3] },
        { obj: 's2', at: [1 / 3, 0], vel: [0, (-omega * 1) / 3] },
      ],
    });
    const engine = new Engine(scene);
    const T = (2 * Math.PI) / omega;
    stepTo(engine, T / 2); // 半周期:质心仍应在原点
    let s1 = engine.state.objects.get('s1')!;
    let s2 = engine.state.objects.get('s2')!;
    const comx = (m: number, x: number, m2v: number, x2: number) => (m * x + m2v * x2) / 3;
    expect(Math.abs(comx(1, s1.pos[0], 2, s2.pos[0]))).toBeLessThan(1e-8);
    expect(Math.abs(comx(1, s1.pos[1], 2, s2.pos[1]))).toBeLessThan(1e-8);
    stepTo(engine, T);
    s1 = engine.state.objects.get('s1')!;
    s2 = engine.state.objects.get('s2')!;
    expect(Math.abs(s1.pos[0] + 2 / 3)).toBeLessThan(1e-3);
    expect(Math.abs(s1.pos[1])).toBeLessThan(1e-3);
    expect(Math.abs(s2.pos[0] - 1 / 3)).toBeLessThan(1e-3);
    expect(Math.abs(s2.pos[1])).toBeLessThan(1e-3);
    expect(Math.abs(comx(1, s1.pos[0], 2, s2.pos[0]))).toBeLessThan(1e-8);
    expect(Math.abs(comx(1, s1.pos[1], 2, s2.pos[1]))).toBeLessThan(1e-8);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:变轨场景两次运行逐位一致', () => {
    const v0 = Math.sqrt(10);
    const T = (2 * Math.PI) / Math.sqrt(10);
    const mk = () =>
      compileScene({
        env: { g: 10, ground: -1e9 },
        objects: [{ id: 'p', m: 1, gravity: false }],
        structures: [],
        gravity: { G: 1, centers: [{ pos: [0, 0], M: 10 }] },
        kicks: [{ obj: 'p', t: T / 4, dv: [-0.2 * v0, 0] }],
        init: [{ obj: 'p', at: [1, 0], vel: [0, v0] }],
      }).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 8000; i++) e.step(e.H);
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
