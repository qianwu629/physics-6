import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import { run } from './helpers';
import type { BasicSimState } from '../types';

/**
 * 湖州三模第 16 题全链路基准(设计文档 §9.2 M1 基准题;数值已经与原型网页的解析解互校过)。
 *
 * 装置:AB 光滑直轨 → BCD 半圆细管道(R=0.4)→ DE 粗糙直轨(l₁=1, μ₁=0.4)
 *       → EF 反向传送带(l₂=0.5, 带速 −3)→ FG 光滑直轨 → 木板(l₃=0.6, 板间 μ₁=0.4, 地面 μ₂=0.1)
 * m = M = 0.2 kg,g = 10 m/s²。三个临界能量:0.8 J / 1.2 J / 1.92 J。
 */
function huzhou(ep: number) {
  return {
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
      {
        type: 'stack',
        top: 'slider',
        bottom: 'board',
        mu: 0.4,
        ground: { mu: 0.1 },
        boardLength: 0.6,
        boardAt: [3.6, 0],
      },
    ],
    init: [{ obj: 'slider', on: 'AB', s: 0, v: Math.sqrt((2 * ep) / 0.2) }],
  };
}

function simulate(ep: number, tMax = 12): Engine<BasicSimState> {
  const { scene } = compileScene(huzhou(ep));
  const engine = new Engine(scene);
  run(engine, tMax);
  return engine;
}

describe('湖州三模 16 题基准', () => {
  it('Ep = 0.9 J:管道最高点 v_C = 1.00 m/s,管道作用力 F_N = 1.50 N(向上顶);最终停在 DE', () => {
    const engine = simulate(0.9);
    const top = engine.state.extra.get('rec:arcTop:BCD')!;
    expect(top).toBeDefined();
    const u = top[1];
    const n = top[2];
    expect(Math.abs(u - 1)).toBeLessThan(1e-3);
    // 管道模式 N 为向心正;−1.5 N 表示外壁(向上顶滑块)
    expect(Math.abs(n - -1.5)).toBeLessThan(1.5e-3);
    // 停点:E 左侧 0.125 m(动能 0.1 J / 耗散率 0.8 J·m⁻¹)
    const b = engine.state.objects.get('slider')!;
    expect(b.mode).toBe('stick');
    expect(Math.abs(b.pos[0] - 2.675) / 2.675).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('Ep = 1.1 J(0.8 < Ep ≤ 1.2):被传送带弹回,停在 DE 上,距 E 0.375 m', () => {
    const engine = simulate(1.1);
    const b = engine.state.objects.get('slider')!;
    expect(b.mode).toBe('stick');
    expect(b.pos[0]).toBeGreaterThan(1.8);
    expect(b.pos[0]).toBeLessThan(2.8);
    expect(Math.abs(b.pos[0] - 2.425) / 2.425).toBeLessThan(1e-3);
    // 从未滑上木板
    expect(engine.state.extra.get('rec:stackEnter')).toBeUndefined();
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('Ep = 1.6 J:木板位移 x = 1/3 m(解析值),共速 v = 2/3 m/s', () => {
    const engine = simulate(1.6);
    const comoving = engine.state.extra.get('rec:stackComoving')!;
    expect(comoving).toBeDefined();
    expect(Math.abs(comoving[1] - 2 / 3) / (2 / 3)).toBeLessThan(1e-3);
    const done = engine.state.extra.get('rec:boardDone')!;
    expect(done).toBeDefined();
    const disp = done[2];
    expect(Math.abs(disp - 1 / 3) / (1 / 3)).toBeLessThan(1e-3);
    expect(engine.state.objects.get('slider')!.mode).toBe('done');
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });

  it('Ep = 2.0 J(> 1.92 J):滑块从木板右端滑出', () => {
    const engine = simulate(2.0);
    expect(engine.state.extra.get('rec:slideOff')).toBeDefined();
    expect(engine.state.objects.get('slider')!.mode).toBe('done');
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-5);
  });
});
