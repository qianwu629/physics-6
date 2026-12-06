import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import { simulate } from '../simulate';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 多物体地基(Phase 0)冒烟:多物体场景可编译、各自独立动力学、确定性保持。
 * 解析对照:两自由粒子在匀强 E 场中各自类平抛;两滑块在两斜面上各自停点。
 */
describe('多物体场景', () => {
  it('两个自由粒子在同一 E 场中独立类平抛,能量账合并闭合', () => {
    // E=(0,2),q=m=1,a=2;粒子 p1 从 (0,0) 以 (1,0) 出发,p2 从 (0,1) 以 (2,0) 出发
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [
          { id: 'p1', m: 1, q: 1, gravity: false },
          { id: 'p2', m: 1, q: 2, gravity: false },
        ],
        structures: [],
        fields: [
          { type: 'field', id: 'E', kind: 'E', region: { shape: 'rect', x0: -10, y0: -10, x1: 10, y1: 10 }, E: [0, 2] },
        ],
        init: [
          { obj: 'p1', at: [0, 0], vel: [1, 0] },
          { obj: 'p2', at: [0, 1], vel: [2, 0] },
        ],
      },
      { tMax: 1 },
    );
    expect(r.outcome).toBe('timeout'); // 无重力不出区,匀速前进
    // p1: y = ½·2·t² = 1;x = 1
    expect(r.objects['p1'].pos[0]).toBeCloseTo(1, 9);
    expect(r.objects['p1'].pos[1]).toBeCloseTo(1, 9);
    // p2: a = qE/m = 4;y = 1 + 2t² = 3;x = 2
    expect(r.objects['p2'].pos[0]).toBeCloseTo(2, 9);
    expect(r.objects['p2'].pos[1]).toBeCloseTo(3, 9);
    // 能量账:KE = ½(1+4) + ½(4+16) = 12.5;WF = ΔKE = 12.5 − 2.5 = 10
    expect(r.energy.terms['world:kinetic']).toBeCloseTo(12.5, 8);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('两个滑块分别在两条斜面上滑动,各自停点独立正确', () => {
    // 两条相同斜面(θ=30°, μ=0.8, g=10),v0 不同:停点 s = v²/2a,a = g(sinθ+μcosθ)
    const theta = Math.PI / 6;
    const L = 3;
    const g = 10;
    const mu = 0.8;
    const mk = (id: string, x0: number) => ({
      type: 'track',
      id,
      from: [x0, 0],
      to: [x0 + L * Math.cos(theta), L * Math.sin(theta)],
      mu,
    });
    const { scene, mobileIds } = compileScene({
      env: { g },
      objects: [
        { id: 'a', m: 1 },
        { id: 'b', m: 2 },
      ],
      structures: [mk('TA', 0), mk('TB', 5)],
      init: [
        { obj: 'a', on: 'TA', s: 0, v: 2 },
        { obj: 'b', on: 'TB', s: 0, v: 3 },
      ],
    });
    expect(mobileIds).toEqual(['a', 'b']);
    const engine = new Engine(scene);
    // 全员终止判定(helpers.run 只盯首个物体,多物体场景须等所有物体停住)
    for (let i = 0, n = Math.ceil(10 / engine.H); i < n; i++) {
      engine.step(engine.H);
      const modes = [...engine.state.objects.values()].map((o) => o.mode);
      if (modes.every((m) => m === 'done' || m === 'stick' || m === 'idle')) break;
    }
    const a = engine.state.objects.get('a')!;
    const b = engine.state.objects.get('b')!;
    const acc = g * (Math.sin(theta) + mu * Math.cos(theta));
    expect(a.mode).toBe('stick');
    expect(b.mode).toBe('stick');
    const sA = (2 * 2) / (2 * acc);
    const sB = (3 * 3) / (2 * acc);
    expect(Math.abs(a.s! - sA) / sA).toBeLessThan(1e-3);
    expect(Math.abs(b.s! - sB) / sB).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('确定性:多物体场景两次运行逐位一致', () => {
    const mkScene = () =>
      compileScene({
        env: { g: 10 },
        objects: [
          { id: 'p1', m: 1, q: 1, gravity: false },
          { id: 'p2', m: 1 },
        ],
        structures: [{ type: 'track', id: 'T', from: [0, 0], to: [2, 0], mu: 0.2 }],
        fields: [
          { type: 'field', id: 'B', kind: 'B', region: { shape: 'circle', center: [0, 5], r: 5 }, B: 1 },
        ],
        init: [
          { obj: 'p1', at: [0, 5], vel: [1, 0] },
          { obj: 'p2', on: 'T', s: 0, v: 2 },
        ],
      }).scene;
    const runOnce = (): BasicSimState => {
      const engine = new Engine(mkScene());
      for (let i = 0; i < 500; i++) engine.step(engine.H);
      return engine.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
