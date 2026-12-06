import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 电磁导轨基准(调研报告 P2 / 设计文档 §6):全部对照解析解。
 * aux 槽:circuit:qpass:<id>(∫I dt,与 q = BLΔx/R 互校)、heat:joule:<id>、
 * circuit:q:<id>(电容电量);rec:steady:<id> = [t, 各杆速度…](|dI/dt| 下穿 1e-9 一次)。
 */

/** 推进到精确时刻(末步取部分步长) */
function stepTo(engine: Engine<BasicSimState>, t: number): void {
  while (engine.simTime < t - 1e-12) {
    engine.step(Math.min(engine.H, t - engine.simTime));
  }
}

/** 双杆共速场景 DSL */
function doubleRodDSL() {
  return {
    env: { g: 10, ground: -100 },
    objects: [
      { id: 'r1', m: 1 },
      { id: 'r2', m: 1 },
    ],
    structures: [{ type: 'rails', id: 'rail', from: [0, 0], to: [20, 0], mu: 0, B: 1, L: 1, circuit: { R: 1 } }],
    init: [
      { obj: 'r1', on: 'rail', s: 1, v: 4 },
      { obj: 'r2', on: 'rail', s: 5, v: 0 },
    ],
  };
}

describe('电磁导轨(P2)', () => {
  it('单杆纯 R 自由减速:v = v₀·e^(−t/τ),qpass = BLΔx/R,焦耳热闭合', () => {
    // 水平 mu=0,B = L = R = m = 1,v₀ = 2:τ = mR/(B²L²) = 1
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'rod', m: 1 }],
      structures: [{ type: 'rails', id: 'rail', from: [0, 0], to: [6, 0], mu: 0, B: 1, L: 1, circuit: { R: 1 } }],
      init: [{ obj: 'rod', on: 'rail', s: 1, v: 2 }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 3);
    const b = engine.state.objects.get('rod')!;
    const e3 = Math.exp(-3);
    expect(b.v!).toBeCloseTo(2 * e3, 9); // v = 2e⁻³
    expect(b.s!).toBeCloseTo(1 + 2 * (1 - e3), 9); // Δx = 2(1−e⁻³)
    // qpass = BLΔx/R = Δx(互校 q = BLΔx/R)
    expect(engine.state.extra.get('circuit:qpass:rail')![0]).toBeCloseTo(2 * (1 - e3), 9);
    // 焦耳热 = ½m(v₀² − v²)
    expect(engine.state.extra.get('heat:joule:rail')![0]).toBeCloseTo(0.5 * (4 - 4 * e3 * e3), 9);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('单杆 R + 恒力:收尾速度 v_m = FR/(B²L²) = 5,稳态记录', () => {
    // 30° 下降轨(长 120 m,从 [0,60] 到 [120cos30°, 0]),g = 10:F = mg·sin30° = 5
    const c30 = Math.cos(Math.PI / 6);
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'rod', m: 1 }],
      structures: [
        { type: 'rails', id: 'rail', from: [0, 60], to: [120 * c30, 0], mu: 0, B: 1, L: 1, circuit: { R: 1 } },
      ],
      init: [{ obj: 'rod', on: 'rail', s: 1, v: 0 }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 5);
    const b = engine.state.objects.get('rod')!;
    const e5 = Math.exp(-5);
    expect(b.v!).toBeCloseTo(5 * (1 - e5), 6); // v = v_m(1−e^(−t/τ)),τ = 1
    // qpass = ∫I dt = ∫BLv/R dt = 5(t − 1 + e^(−t))
    expect(engine.state.extra.get('circuit:qpass:rail')![0]).toBeCloseTo(5 * (5 - 1 + e5), 6);
    // 焦耳热 = ∫I²R dt = ∫v² dt = 25[t − 2(1−e^(−t)) + (1−e^(−2t))/2]
    const joule5 = 25 * (5 - 2 * (1 - e5) + (1 - e5 * e5) / 2);
    expect(engine.state.extra.get('heat:joule:rail')![0]).toBeCloseTo(joule5, 6);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
    // 稳态:|dI/dt| = 5e^(−t) 下穿 1e-9 → t* = ln(5e9) ≈ 22.03
    stepTo(engine, 23);
    const rec = engine.state.extra.get('rec:steady:rail')!;
    expect(rec).toBeDefined();
    expect(rec[0]).toBeCloseTo(Math.log(5e9), 3);
    expect(rec[1]).toBeCloseTo(5, 6); // 稳态杆速 ≈ v_m
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('单杆纯 C(R=0 代数环):恒力匀加速 a = F/(m+B²L²C),无焦耳热', () => {
    // 30° 下降轨(长 30 m),C = 1:a = 5/(1+1) = 2.5 恒定
    const c30 = Math.cos(Math.PI / 6);
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'rod', m: 1 }],
      structures: [
        { type: 'rails', id: 'rail', from: [0, 15], to: [30 * c30, 0], mu: 0, B: 1, L: 1, circuit: { C: 1 } },
      ],
      init: [{ obj: 'rod', on: 'rail', s: 1, v: 0 }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 2);
    const b = engine.state.objects.get('rod')!;
    expect(b.v!).toBeCloseTo(5, 9); // v = a·t = 2.5·2
    expect(b.s!).toBeCloseTo(1 + 5, 9); // ½at² = 5
    // q_C = C·B·L·v = 5(KVL q/C = ε = BLv);qpass = ∫I dt = I·t = 2.5·2
    expect(engine.state.extra.get('circuit:q:rail')![0]).toBeCloseTo(5, 9);
    expect(engine.state.extra.get('circuit:qpass:rail')![0]).toBeCloseTo(5, 9);
    expect(engine.state.extra.get('heat:joule:rail')![0]).toBe(0); // R = 0 无焦耳热
    // 能量:½mv² + q²/(2C) − mg·Δh 闭合(审计内置)
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('双杆共速:动量守恒 v_共 = 2,u_rel = 4e^(−2t),焦耳热 = 4', () => {
    // 水平 mu=0,B = L = R = m₁ = m₂ = 1:du_rel/dt = −(B²L²/R)(1/m₁+1/m₂)·u_rel = −2u_rel
    const { scene } = compileScene(doubleRodDSL());
    const engine = new Engine(scene);
    stepTo(engine, 6);
    const e12 = Math.exp(-12);
    const b1 = engine.state.objects.get('r1')!;
    const b2 = engine.state.objects.get('r2')!;
    expect(b1.v!).toBeCloseTo(2 + 2 * e12, 9); // u₁ = 2 + 2e^(−2t)
    expect(b2.v!).toBeCloseTo(2 - 2 * e12, 9); // u₂ = 2 − 2e^(−2t)
    expect(Math.abs(b1.v! - 2)).toBeLessThan(2e-5); // 物理共速(t=6 时残余 e^(−12) 量级)
    expect(Math.abs(b2.v! - 2)).toBeLessThan(2e-5);
    // qpass = BL·Δx_rel/R = ∫u_rel dt = 2(1−e^(−12))
    expect(engine.state.extra.get('circuit:qpass:rail')![0]).toBeCloseTo(2 * (1 - e12), 9);
    // 焦耳热 = ½m₁u₁₀² − ½(m₁+m₂)v_共² = 8 − 4(含 e^(−24) 修正)
    expect(engine.state.extra.get('heat:joule:rail')![0]).toBeCloseTo(4 - 4 * e12 * e12, 9);
    // 杆距保持 ≥ 2(初始 4,Δx_rel = 2):自动配对碰撞探针不应触发
    expect(engine.state.extra.get('rec:collision:r1~r2')).toBeUndefined();
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:双杆共速场景两次运行逐位一致', () => {
    const mk = () => compileScene(doubleRodDSL()).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 10000; i++) e.step(e.H);
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
