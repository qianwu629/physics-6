import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import { HEAT_ROPE_SNAP, ropeSystem } from '../rope';
import { solveLinear } from '../solver';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 轻绳 + 滑轮基准(调研报告 §3.2 / 设计文档 §5):全部对照解析解。
 * 符号约定:c_i = ê_i·t̂_i = ±1(+s 指向滑轮为正),约束 c_a·v + c_b·v = 0,
 * 张力使物体 i 切向受力 += c_i·T(见 rope.ts 头注释)。
 */

/** 推进到精确时刻(末步取部分步长,消除整步过冲) */
function stepTo(engine: Engine<BasicSimState>, t: number): void {
  while (engine.simTime < t - 1e-12) {
    engine.step(Math.min(engine.H, t - engine.simTime));
  }
}

/** 阿特伍德机 DSL(两侧竖直轨,t̂ 朝下 → c_a = c_b = −1) */
function atwoodDSL() {
  return {
    env: { g: 10 },
    objects: [
      { id: 'a', m: 1 },
      { id: 'b', m: 2 },
    ],
    structures: [
      { type: 'track', id: 'TA', from: [0, 8], to: [0, 4], mu: 0 },
      { type: 'track', id: 'TB', from: [2, 8], to: [2, 4], mu: 0 },
    ],
    // s=2 → pos y=6,ℓ_a = ℓ_b = 4 → L = 8 初始绷紧
    ropes: [{ id: 'r', a: 'a', b: 'b', pulleyA: [0, 10], pulleyB: [2, 10], L: 8 }],
    init: [
      { obj: 'a', on: 'TA', s: 2, v: 0 },
      { obj: 'b', on: 'TB', s: 2, v: 0 },
    ],
  };
}

describe('轻绳与滑轮(P0)', () => {
  it('阿特伍德机:a = (m₂−m₁)g/(m₁+m₂) = 10/3,T = 40/3', () => {
    const { scene, ctx } = compileScene(atwoodDSL());
    const engine = new Engine(scene);
    stepTo(engine, 0.5);
    const a = engine.state.objects.get('a')!;
    const b = engine.state.objects.get('b')!;
    // 解析:a 上升(a_a = −10/3),b 下降(a_b = +10/3);t = 0.5
    expect(a.v!).toBeCloseTo(-5 / 3, 9); // v = a·t
    expect(b.v!).toBeCloseTo(5 / 3, 9);
    expect(a.s!).toBeCloseTo(2 - 5 / 12, 9); // s = 2 − ½·(10/3)·t²
    expect(b.s!).toBeCloseTo(2 + 5 / 12, 9);
    // 张力:rhs 与测试共用同一装配(ropeSystem),解 [a_a, a_b, T]
    const { A, b: rhs } = ropeSystem(ctx, ctx.ropes[0], engine.state);
    const [aa, ab, T] = solveLinear(A, rhs);
    expect(aa).toBeCloseTo(-10 / 3, 9);
    expect(ab).toBeCloseTo(10 / 3, 9);
    expect(T).toBeCloseTo(40 / 3, 9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('斜面+悬挂:30° 光滑斜面,a = g(1−sin30°)/2 = 2.5,T = 7.5', () => {
    const c30 = Math.cos(Math.PI / 6);
    const s30 = 0.5;
    const { scene, ctx } = compileScene({
      env: { g: 10 },
      objects: [
        { id: 'a', m: 1 },
        { id: 'b', m: 1 },
      ],
      structures: [
        { type: 'track', id: 'TA', from: [0, 0], to: [2 * c30, 2 * s30], mu: 0 },
        { type: 'track', id: 'TB', from: [3, 8], to: [3, 4], mu: 0 },
      ],
      // pulleyA 在斜面顶端延长线上再伸 0.5 m;a 于 s=1 → ℓ_a = 1.5;b 于 s=2 → ℓ_b = 4
      ropes: [
        {
          id: 'r',
          a: 'a',
          b: 'b',
          pulleyA: [2.5 * c30, 1 + 0.5 * s30],
          pulleyB: [3, 10],
          L: 5.5,
        },
      ],
      init: [
        { obj: 'a', on: 'TA', s: 1, v: 0 },
        { obj: 'b', on: 'TB', s: 2, v: 0 },
      ],
    });
    const engine = new Engine(scene);
    stepTo(engine, 0.5);
    const a = engine.state.objects.get('a')!;
    const b = engine.state.objects.get('b')!;
    expect(a.v!).toBeCloseTo(1.25, 9); // a 沿斜面上行(c_a = +1)
    expect(b.v!).toBeCloseTo(1.25, 9); // b 下行(c_b = −1;约束 a_a = a_b)
    expect(a.s!).toBeCloseTo(1 + 0.3125, 9);
    expect(b.s!).toBeCloseTo(2 + 0.3125, 9);
    const { A, b: rhs } = ropeSystem(ctx, ctx.ropes[0], engine.state);
    const [aa, ab, T] = solveLinear(A, rhs);
    expect(aa).toBeCloseTo(2.5, 9);
    expect(ab).toBeCloseTo(2.5, 9);
    expect(T).toBeCloseTo(7.5, 9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('松→紧绷紧冲量:J = √6,冲后共速 2+√6,耗热 6 J 入账', () => {
    // a 水平轨朝滑轮 v=2(本侧绳长缩短),b 竖直轨静止后自由落体(本侧绳长加大);
    // ℓsum(t) = 9 − 2t + 5t²,绷紧时刻 5t² − 2t − 1 = 0 → t* = (1+√6)/5
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [
        { id: 'a', m: 1 },
        { id: 'b', m: 1 },
      ],
      structures: [
        { type: 'track', id: 'TA', from: [0, 0], to: [6, 0], mu: 0 },
        { type: 'track', id: 'TB', from: [3, 8], to: [3, 0], mu: 0 },
      ],
      // ℓ_a = 5,ℓ_b = 4,和 9 < L = 10 → 初始松弛
      ropes: [{ id: 'r', a: 'a', b: 'b', pulleyA: [6, 0], pulleyB: [3, 10], L: 10 }],
      init: [
        { obj: 'a', on: 'TA', s: 1, v: 2 },
        { obj: 'b', on: 'TB', s: 2, v: 0 },
      ],
    });
    const engine = new Engine(scene);
    expect(engine.state.extra.get('regime:ropeSlack:r')![0]).toBe(1); // 初始松弛
    stepTo(engine, 1);
    const rec = engine.state.extra.get('rec:ropeSnap:r')!;
    expect(rec).toBeDefined();
    expect(rec.length).toBe(7);
    const sq6 = Math.sqrt(6);
    const tStar = (1 + sq6) / 5;
    const [t, va, vb, v1a, v1b, heat, J] = rec;
    expect(t).toBeCloseTo(tStar, 6);
    expect(va).toBeCloseTo(2, 6); // a 匀速
    expect(vb).toBeCloseTo(2 + 2 * sq6, 6); // b 自由落体 g·t*
    // 冲量:J = −(c_a·v_a + c_b·v_b)/(c_a²/m + c_b²/m) = (v_b − v_a)/2 = √6;v' = v + c·J/m
    expect(v1a).toBeCloseTo(2 + sq6, 6);
    expect(v1b).toBeCloseTo(2 + sq6, 6);
    expect(heat).toBeCloseTo(6, 5); // ΔKE = (16+4√6) − (10+4√6) = 6
    expect(J).toBeCloseTo(sq6, 6);
    expect(engine.state.extra.get(HEAT_ROPE_SNAP)![0]).toBeCloseTo(6, 5);
    expect(engine.state.extra.get('regime:ropeSlack:r')![0]).toBe(0); // 冲后绷紧
    // 绷紧后公共加速度 ã = g/2 = 5(仅 b 重力驱动,约束 v_a = v_b):
    // v(1) = (2+√6) + 5(1−t*) = 6;s_a(1) = 1 + 2t* + v'(1−t*) + 2.5(1−t*)² = 4
    const a = engine.state.objects.get('a')!;
    const b = engine.state.objects.get('b')!;
    expect(a.v!).toBeCloseTo(6, 6);
    expect(b.v!).toBeCloseTo(6, 6);
    expect(a.s!).toBeCloseTo(4, 6);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('紧→松:弹簧把 a 拉向滑轮,需求 T<0 → 松弛后各自独立', () => {
    // 水平轨上 a 被弹簧(anchor [8,0],k = 4,L0 = 0)拉向滑轮:F_a = 4(8−x),
    // T = (m_b·g − F_a)/2 = 2x − 11:x = 5.5 处 T 由正穿负(常斜率系统 T 恒定,
    // 必须引入变力才能过零——简报的「纯水平+初速」场景 T = m_b·g/2 > 0 恒成立,物理上不可能)
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [
        { id: 'a', m: 1 },
        { id: 'b', m: 1 },
      ],
      structures: [
        { type: 'track', id: 'TA', from: [0, 0], to: [8, 0], mu: 0 },
        { type: 'track', id: 'TB', from: [3, 8], to: [3, 4], mu: 0 },
      ],
      springs: [{ id: 'sp', a: 'a', anchor: [8, 0], k: 4, L0: 0 }],
      // ℓ_a = 2,ℓ_b = 4 → L = 6 初始绷紧;约束初速 v_b = v_a = −3.5(c_a=1, c_b=−1)
      ropes: [{ id: 'r', a: 'a', b: 'b', pulleyA: [8, 0], pulleyB: [3, 10], L: 6 }],
      init: [
        { obj: 'a', on: 'TA', s: 6, v: -3.5 },
        { obj: 'b', on: 'TB', s: 2, v: -3.5 },
      ],
    });
    const engine = new Engine(scene);
    expect(engine.state.extra.get('regime:ropeSlack:r')![0]).toBe(0); // 初始绷紧(T0 = 1 > 0)
    stepTo(engine, 0.6);
    const rec = engine.state.extra.get('rec:ropeSlack:r')!;
    expect(rec).toBeDefined();
    expect(rec.length).toBe(1); // 恰好松弛一次
    expect(engine.state.extra.get('regime:ropeSlack:r')![0]).toBe(1);
    const a = engine.state.objects.get('a')!;
    const b = engine.state.objects.get('b')!;
    expect(a.mode).toBe('slide');
    expect(b.mode).toBe('slide');
    // 松弛瞬间:x_a = 5.5(T = 0),v² = v0² − 2∫_{5.5}^{6}(21−2x)dx = 3.5² − 9.5 = 2.75,s_b = 1.5
    // 松弛后各自独立:a 仅受弹簧 → ½v_a² + ½k(8−x_a)² = 2.75/2 + 2·2.5² = 13.875
    const eA = 0.5 * a.v! * a.v! + 2 * (8 - a.s!) * (8 - a.s!);
    expect(eA).toBeCloseTo(13.875, 6);
    // b 仅受重力 → ½v_b² + g·y_b = 2.75/2 + 10·6.5 = 66.375(y = 8 − s_b)
    const eB = 0.5 * b.v! * b.v! + 10 * (8 - b.s!);
    expect(eB).toBeCloseTo(66.375, 6);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:阿特伍德机两次运行逐位一致', () => {
    const mk = () => compileScene(atwoodDSL()).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 1000; i++) e.step(e.H);
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });

  it('solveLinear:3×3 已知解、入参不变、奇异矩阵中文报错', () => {
    const A = [
      [2, 1, -1],
      [-3, -1, 2],
      [-2, 1, 2],
    ];
    const b = [8, -11, -3];
    const x = solveLinear(A, b);
    expect(x[0]).toBeCloseTo(2, 12);
    expect(x[1]).toBeCloseTo(3, 12);
    expect(x[2]).toBeCloseTo(-1, 12);
    // 入参不被修改
    expect(A).toEqual([
      [2, 1, -1],
      [-3, -1, 2],
      [-2, 1, 2],
    ]);
    expect(b).toEqual([8, -11, -3]);
    expect(() => solveLinear([[1, 2], [2, 4]], [3, 6])).toThrow(/奇异/);
  });
});
