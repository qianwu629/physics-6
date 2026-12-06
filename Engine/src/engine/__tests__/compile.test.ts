import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import type { BasicSimState } from '../types';
import { run } from './helpers';

const modeOf = (st: BasicSimState, id: string) => st.objects.get(id)!.mode;

describe('编译与元件(斜面/传送带/圆弧)', () => {
  it('斜面上滑:μ > tanθ 时停住并粘滞,停点 = v₀²/(2a)', () => {
    const theta = Math.PI / 6;
    const L = 2;
    const v0 = 2;
    const mu = 0.8;
    const g = 10;
    const { scene, sliderId } = compileScene({
      env: { g },
      objects: [{ id: 's', m: 1 }],
      structures: [
        { type: 'track', id: 'ramp', from: [0, 0], to: [L * Math.cos(theta), L * Math.sin(theta)], mu },
      ],
      init: [{ obj: 's', on: 'ramp', s: 0, v: v0 }],
    });
    const engine = new Engine(scene);
    run(engine, 5);
    const a = g * (Math.sin(theta) + mu * Math.cos(theta));
    const sStop = (v0 * v0) / (2 * a);
    const b = engine.state.objects.get(sliderId)!;
    expect(modeOf(engine.state, sliderId)).toBe('stick');
    expect(Math.abs(b.s! - sStop) / sStop).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('斜面上滑:μ < tanθ 时滑回底端,返回速率满足 (sinθ−μcosθ)/(sinθ+μcosθ)', () => {
    const theta = Math.PI / 6;
    const L = 2;
    const v0 = 2;
    const mu = 0.5;
    const g = 10;
    const { scene, sliderId } = compileScene({
      env: { g },
      objects: [{ id: 's', m: 1 }],
      structures: [
        { type: 'track', id: 'ramp', from: [0, 0], to: [L * Math.cos(theta), L * Math.sin(theta)], mu },
      ],
      init: [{ obj: 's', on: 'ramp', s: 0, v: v0 }],
    });
    const engine = new Engine(scene);
    run(engine, 10);
    expect(modeOf(engine.state, sliderId)).toBe('done'); // 滑出链端(贴地即终止)
    const exit = engine.state.extra.get('rec:exit');
    expect(exit).toBeDefined();
    const vBack = exit![2];
    const ratio = (Math.sin(theta) - mu * Math.cos(theta)) / (Math.sin(theta) + mu * Math.cos(theta));
    const vExpected = v0 * Math.sqrt(ratio);
    expect(Math.abs(Math.abs(vBack) - vExpected) / vExpected).toBeLessThan(1e-3);
  });

  it('反向传送带「弹回」:返回接缝时速率与进入时相等', () => {
    const v0 = Math.sqrt(3); // 减速度 4 m/s²,深入 0.375 m < 带长 0.5 m
    const { scene, sliderId } = compileScene({
      env: { g: 10 },
      objects: [{ id: 's', m: 1 }],
      structures: [
        { type: 'track', id: 'T', from: [0, 0], to: [1, 0], mu: 0 },
        { type: 'conveyor', id: 'C', from: [1, 0], to: [1.5, 0], mu: 0.4, belt: -3 },
      ],
      init: [{ obj: 's', on: 'T', s: 0, v: v0 }],
    });
    const engine = new Engine(scene);
    run(engine, 10);
    expect(modeOf(engine.state, sliderId)).toBe('done');
    const joints = engine.state.extra.get('rec:joint')!;
    // 两次穿越同一接缝:进入(u>0)与返回(u<0)
    expect(joints.length).toBe(6);
    const uIn = joints[2];
    const uOut = joints[5];
    expect(uIn).toBeGreaterThan(0);
    expect(uOut).toBeLessThan(0);
    expect(Math.abs(Math.abs(uOut) - uIn) / uIn).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('同向传送带:加速至共速后吸附,以带速离开', () => {
    const { scene, sliderId } = compileScene({
      env: { g: 10 },
      objects: [{ id: 's', m: 1 }],
      structures: [
        { type: 'track', id: 'T', from: [0, 0], to: [1, 0], mu: 0 },
        { type: 'conveyor', id: 'C', from: [1, 0], to: [3, 0], mu: 0.4, belt: 3 },
      ],
      init: [{ obj: 's', on: 'T', s: 0, v: 1 }],
    });
    const engine = new Engine(scene);
    run(engine, 10);
    expect(modeOf(engine.state, sliderId)).toBe('done');
    // 共速记录:Δx = (3²−1²)/(2·4) = 1 m,在带内达成共速
    const comoving = engine.state.extra.get('rec:comoving');
    expect(comoving).toBeDefined();
    expect(comoving![1]).toBeCloseTo(3, 9);
    // 离开链端时速度 = 带速
    const exit = engine.state.extra.get('rec:exit')!;
    expect(Math.abs(exit[2] - 3)).toBeLessThan(3e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('外轨脱轨:脱离点 sinφ = 2/3(解析结论),随后抛体落地', () => {
    const { scene, sliderId } = compileScene({
      env: { g: 10 },
      objects: [{ id: 's', m: 1 }],
      structures: [
        { type: 'arc', id: 'hump', center: [0, 0], r: 1, mode: 'outer', a0: Math.PI / 2, a1: 0 },
      ],
      init: [{ obj: 's', on: 'hump', s: 0, v: 0.01 }],
    });
    const engine = new Engine(scene);
    run(engine, 10);
    expect(modeOf(engine.state, sliderId)).toBe('done');
    const detach = engine.state.extra.get('rec:detach:hump')!;
    expect(detach).toBeDefined();
    const yDetach = detach[2];
    // v₀=0.01 的修正:(2g + v₀²/r)/(3g) ≈ 0.66667
    const expected = (2 * 10 + 0.01 * 0.01) / (3 * 10);
    expect(Math.abs(yDetach - expected) / expected).toBeLessThan(1e-3);
    expect(engine.state.extra.get('rec:land')).toBeDefined();
  });

  it('DSL 校验:中文报错并指出字段路径', () => {
    expect(() =>
      compileScene({ objects: [{ id: 'a' }], structures: [{ type: 'track', id: 'T', from: [0, 0], to: [1, 0] }], init: [] }),
    ).toThrow(/objects\[0\]\.m/);
    expect(() =>
      compileScene({
        objects: [{ id: 'a', m: 1 }],
        structures: [{ type: 'track', id: 'T', from: [0, 0], to: [1, 0] }],
        init: [{ obj: 'a', on: 'NOPE', s: 0, v: 1 }],
      }),
    ).toThrow(/init\[0\]\.on/);
    expect(() =>
      compileScene({
        objects: [
          { id: 'a', m: 1 },
          { id: 'b', m: 1 },
        ],
        structures: [{ type: 'track', id: 'T', from: [0, 0], to: [1, 0] }],
        init: [{ obj: 'a', on: 'T', s: 0, v: 1 }],
      }),
    ).toThrow(/缺少初始条件/);
    expect(() =>
      compileScene({
        env: { g: 10 },
        objects: [
          { id: 'a', m: 1 },
          { id: 'bd', m: 1 },
        ],
        structures: [{ type: 'track', id: 'T', from: [0, 0], to: [1, 0] }],
        couplings: [{ type: 'stack', top: 'a', bottom: 'bd', mu: 0.4, ground: { mu: 0.1 }, boardLength: 0.6, boardAt: [5, 5] }],
        init: [{ obj: 'a', on: 'T', s: 0, v: 1 }],
      }),
    ).toThrow(/boardAt/);
  });
});
