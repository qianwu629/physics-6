import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import { simulate } from '../simulate';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 一维碰撞基准(调研报告 §3.3 P0):解析公式互校 + 碰撞三原则。
 * 碰撞三原则:动量守恒、动能不增加、碰后不穿透(v_前' ≥ v_后')。
 */
describe('一维碰撞(P0)', () => {
  it('弹性碰撞(e=1,等质量):速度交换;自动配对生效', () => {
    // 光滑水平轨:a (s=1, v=3) 撞静止 b (s=5)。同链未声明 → 自动配对 e=1
    const { scene } = compileScene({
      env: { g: 10 },
      objects: [
        { id: 'a', m: 1 },
        { id: 'b', m: 1 },
      ],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [10, 0], mu: 0 }],
      init: [
        { obj: 'a', on: 'T', s: 1, v: 3 },
        { obj: 'b', on: 'T', s: 5, v: 0 },
      ],
    });
    const engine = new Engine(scene);
    for (let i = 0, n = Math.ceil(3 / engine.H); i < n; i++) engine.step(engine.H);
    const rec = engine.state.extra.get('rec:collision:a~b')!;
    expect(rec).toBeDefined();
    const [t, u1, u2, v1, v2, heat] = rec;
    expect(t).toBeCloseTo(4 / 3, 3); // (5−1)/3
    expect(u1).toBeCloseTo(3, 9);
    expect(u2).toBeCloseTo(0, 12);
    expect(v1).toBeCloseTo(0, 9); // 等质量弹性:速度交换
    expect(v2).toBeCloseTo(3, 9);
    expect(heat).toBeCloseTo(0, 9); // 弹性零损失
    // a 停在碰撞点(μ=0 水平面,静判定粘住),b 以 3 m/s 离开链端
    expect(engine.state.objects.get('a')!.mode).toBe('stick');
    const exit = engine.state.extra.get('rec:exit')!;
    expect(exit[2]).toBeCloseTo(3, 6);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('完全非弹性(e=0):共速 v = m₁u₁/(m₁+m₂),ΔE 解析,粘连 lockSlide', () => {
    const { scene } = compileScene({
      env: { g: 10 },
      objects: [
        { id: 'a', m: 2 },
        { id: 'b', m: 1 },
      ],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [20, 0], mu: 0 }],
      collisions: [{ a: 'a', b: 'b', e: 0 }],
      init: [
        { obj: 'a', on: 'T', s: 1, v: 3 },
        { obj: 'b', on: 'T', s: 5, v: 0 },
      ],
    });
    const engine = new Engine(scene);
    for (let i = 0, n = Math.ceil(2 / engine.H); i < n; i++) engine.step(engine.H);
    const rec = engine.state.extra.get('rec:collision:a~b')!;
    expect(rec[3]).toBeCloseTo(2, 9); // v' = 2·3/3
    expect(rec[4]).toBeCloseTo(2, 9);
    expect(rec[5]).toBeCloseTo(3, 9); // ΔE = ½·2·9 − ½·3·4 = 3 J
    const a = engine.state.objects.get('a')!;
    const b = engine.state.objects.get('b')!;
    expect(a.mode).toBe('lockSlide');
    expect(b.mode).toBe('lockSlide');
    expect(a.v!).toBeCloseTo(2, 9);
    expect(b.v!).toBeCloseTo(2, 9);
    // 组合体匀速(光滑):t=2 时位于 5 + 2·(2 − 4/3) = 6.333…
    expect(a.s!).toBeCloseTo(5 + 2 * (2 - 4 / 3), 3);
    expect(Math.abs(b.s! - a.s!)).toBeLessThan(1e-9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('一般恢复系数(e=0.5,自由粒子):解析速度 + 动能损失', () => {
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [
          { id: 'a', m: 2, gravity: false },
          { id: 'b', m: 1, gravity: false },
        ],
        structures: [],
        collisions: [{ a: 'a', b: 'b', e: 0.5 }],
        init: [
          { obj: 'a', at: [0, 0], vel: [2, 0] },
          { obj: 'b', at: [4, 0], vel: [0, 0] },
        ],
      },
      { tMax: 3 },
    );
    const rec = r.records['rec:collision:a~b']!;
    // v₁' = (4 + 1·0.5·(−2))/3 = 1;v₂' = (4 + 2·0.5·2)/3 = 2
    expect(rec[3]).toBeCloseTo(1, 9);
    expect(rec[4]).toBeCloseTo(2, 9);
    expect(rec[5]).toBeCloseTo(1, 9); // ΔKE = 4 − 3 = 1 J
    expect(r.objects['a'].speed).toBeCloseTo(1, 9);
    expect(r.objects['b'].speed).toBeCloseTo(2, 9);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('完全非弹性(自由粒子):粘连 lockFlight,组合体共同速度', () => {
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [
          { id: 'a', m: 1, gravity: false },
          { id: 'b', m: 1, gravity: false },
        ],
        structures: [],
        collisions: [{ a: 'a', b: 'b', e: 0 }],
        init: [
          { obj: 'a', at: [0, 0], vel: [3, 0] },
          { obj: 'b', at: [3, 0], vel: [0, 0] },
        ],
      },
      { tMax: 2 },
    );
    const rec = r.records['rec:collision:a~b']!;
    expect(rec[3]).toBeCloseTo(1.5, 9);
    expect(rec[5]).toBeCloseTo(2.25, 9); // ½·1·9 − ½·2·1.5²
    expect(r.objects['a'].mode).toBe('lockFlight');
    expect(r.objects['b'].mode).toBe('lockFlight');
    // 碰后共同匀速:x = 3 + 1.5·(t−1),t=2 → 4.5
    expect(r.objects['a'].pos[0]).toBeCloseTo(4.5, 6);
    expect(r.objects['b'].pos[0]).toBeCloseTo(4.5, 6);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('级联碰撞(牛顿摆一维):1→2→3 顺序与终速,碰撞三原则', () => {
    const { scene } = compileScene({
      env: { g: 10 },
      objects: [
        { id: 'a', m: 1 },
        { id: 'b', m: 1 },
        { id: 'c', m: 1 },
      ],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [20, 0], mu: 0 }],
      init: [
        { obj: 'a', on: 'T', s: 1, v: 2 },
        { obj: 'b', on: 'T', s: 5, v: 0 },
        { obj: 'c', on: 'T', s: 9, v: 0 },
      ],
    });
    const engine = new Engine(scene);
    for (let i = 0, n = Math.ceil(4.5 / engine.H); i < n; i++) engine.step(engine.H);
    const ab = engine.state.extra.get('rec:collision:a~b')!;
    const bc = engine.state.extra.get('rec:collision:b~c')!;
    // 顺序:a 碰 b(t=2),b 碰 c(t=4)
    expect(ab[0]).toBeCloseTo(2, 3);
    expect(bc[0]).toBeCloseTo(4, 3);
    // 等质量弹性逐次交换:最终 a、b 停,c 以 2 m/s 前进
    expect(ab[3]).toBeCloseTo(0, 9);
    expect(ab[4]).toBeCloseTo(2, 9);
    expect(bc[3]).toBeCloseTo(0, 9);
    expect(bc[4]).toBeCloseTo(2, 9);
    // 三原则:每次碰撞动量守恒(公式内建)、动能不增、不穿透(v_前' ≥ v_后')
    for (const r of [ab, bc]) {
      expect(r[5]).toBeGreaterThanOrEqual(-1e-12);
      expect(r[4]).toBeGreaterThanOrEqual(r[3] - 1e-12);
    }
    expect(engine.state.objects.get('a')!.mode).toBe('stick');
    expect(engine.state.objects.get('b')!.mode).toBe('stick');
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:级联场景两次运行逐位一致', () => {
    const mk = () =>
      compileScene({
        env: { g: 10 },
        objects: [
          { id: 'a', m: 1 },
          { id: 'b', m: 2 },
        ],
        structures: [{ type: 'track', id: 'T', from: [0, 0], to: [10, 0], mu: 0.1 }],
        collisions: [{ a: 'a', b: 'b', e: 0.3 }],
        init: [
          { obj: 'a', on: 'T', s: 1, v: 3 },
          { obj: 'b', on: 'T', s: 5, v: 0 },
        ],
      }).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 2000; i++) e.step(e.H);
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
