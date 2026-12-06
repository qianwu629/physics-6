/**
 * 库公共入口(physis-engine)的用法验证:与内部路径 import 的结果应一致,
 * 并演示 simulate() 一键求解 API。
 */
import { describe, expect, it } from 'vitest';
import { compileScene, Engine, simulate, validateDSL } from '../index';

const HUZHOU = {
  env: { g: 10 },
  objects: [
    { id: 'slider', m: 0.2 },
    { id: 'board', m: 0.2 },
  ],
  structures: [
    { type: 'track', id: 'AB', from: [0, 0], to: [1, 0], mu: 0 },
    { type: 'arc', id: 'BCD', center: [1.4, 0], r: 0.4, mode: 'pipe' },
    { type: 'track', id: 'DE', from: [1.8, 0], to: [2.8, 0], mu: 0.4 },
    { type: 'conveyor', id: 'EF', from: [2.8, 0], to: [3.3, 0], mu: 0.4, belt: -3 },
    { type: 'track', id: 'FG', from: [3.3, 0], to: [3.6, 0], mu: 0 },
  ],
  couplings: [
    { type: 'stack', top: 'slider', bottom: 'board', mu: 0.4, ground: { mu: 0.1 }, boardLength: 0.6, boardAt: [3.6, 0] },
  ],
  init: [{ obj: 'slider', on: 'AB', s: 0, v: 4 }], // Ep = 1.6 J
};

describe('库公共入口', () => {
  it('simulate() 一键求解:结构化结果正确', () => {
    const r = simulate(HUZHOU, { tMax: 12 });
    expect(r.outcome).toBe('done');
    expect(r.records['rec:boardDone']).toBeDefined();
    const disp = r.records['rec:boardDone'][2];
    expect(Math.abs(disp - 1 / 3) / (1 / 3)).toBeLessThan(1e-3);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-5);
    expect(r.finalSpeed).toBeLessThan(1e-9);
  });

  it('compileScene + Engine 细粒度用法', () => {
    const { scene, sliderId } = compileScene(HUZHOU);
    const engine = new Engine(scene);
    for (let i = 0; i < 5000; i++) engine.step(engine.H);
    expect(engine.simTime).toBeCloseTo(1, 9);
    expect(engine.state.objects.get(sliderId)).toBeDefined();
  });

  it('validateDSL 可从入口使用', () => {
    expect(() => validateDSL({})).toThrow(/objects/);
  });
});
