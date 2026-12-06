import { describe, expect, it } from 'vitest';
import { compileScene } from '../../engine/compile';
import { Engine, simulate, validateDSL } from '../../engine/index';
import { evalThermal, R_GAS } from '../index';
import type { ThermalDSL } from '../../engine/dsl';

/**
 * 理想气体与热力学过程基准(调研报告 §3.6 P2):全部解析对照。
 * 符号约定:Q 吸热为正,W 气体对外做功为正,ΔU = Q − W;R = 8.314。
 */

/** 相对偏差 |a/b − 1| */
function rel(a: number, b: number): number {
  return Math.abs(a / b - 1);
}

/** 从场景 JSON 取出校验后的 thermal 节并求解 */
function evalScene(scene: unknown) {
  const thermal = validateDSL(scene).thermal!;
  return evalThermal(thermal);
}

/** 基准气体:n = 1,γ = 5/3(缺省),初态 P = 1e5,V = 0.01(PV = 1000 J) */
const BASE = {
  gas: { n: 1 },
  initial: { P: 1e5, V: 0.01 },
};
const T1 = 1000 / R_GAS; // 初态温度

describe('理想气体与热力学过程(P2)', () => {
  it('状态方程与等温:T = PV/(nR);V 翻倍则 P 减半、T 不变', () => {
    const r = evalScene({ thermal: { ...BASE, processes: [{ kind: 'isothermal', V: 0.02 }] } });
    expect(rel(r.states[0].T, T1)).toBeLessThan(1e-12);
    expect(rel(r.states[1].P, 5e4)).toBeLessThan(1e-12);
    expect(rel(r.states[1].V, 0.02)).toBeLessThan(1e-12);
    expect(rel(r.states[1].T, T1)).toBeLessThan(1e-12);
  });

  it('等温膨胀:W = nRT·ln2,Q = W,ΔU = 0', () => {
    const r = evalScene({ thermal: { ...BASE, processes: [{ kind: 'isothermal', V: 0.02 }] } });
    const s = r.steps[0];
    expect(rel(s.W, 1000 * Math.LN2)).toBeLessThan(1e-12);
    expect(rel(s.Q, s.W)).toBeLessThan(1e-12);
    expect(s.dU).toBe(0);
    // 给 P 目标:V₂ = P₁V₁/P₂
    const r2 = evalScene({ thermal: { ...BASE, processes: [{ kind: 'isothermal', P: 5e4 }] } });
    expect(rel(r2.states[1].V, 0.02)).toBeLessThan(1e-12);
  });

  it('等压加热:V 加倍则 T 加倍;W = PΔV,Q = (5/2)nRΔT', () => {
    const r = evalScene({ thermal: { ...BASE, processes: [{ kind: 'isobaric', V: 0.02 }] } });
    const s = r.steps[0];
    expect(rel(r.states[1].T, 2 * T1)).toBeLessThan(1e-12);
    expect(rel(s.W, 1e5 * 0.01)).toBeLessThan(1e-12); // 1000
    expect(rel(s.dU, 1500)).toBeLessThan(1e-12); // nRΔT/(γ−1) = Δ(PV)·3/2
    expect(rel(s.Q, 2500)).toBeLessThan(1e-12); // (5/2)nRΔT
    expect(rel(s.Q, s.dU + s.W)).toBeLessThan(1e-12);
    // 直线过程 2 点折线
    expect(s.path.length).toBe(2);
    // 给 T 目标
    const r2 = evalScene({ thermal: { ...BASE, processes: [{ kind: 'isobaric', T: 2 * T1 }] } });
    expect(rel(r2.states[1].V, 0.02)).toBeLessThan(1e-12);
  });

  it('等容:W = 0,Q = ΔU', () => {
    const r = evalScene({ thermal: { ...BASE, processes: [{ kind: 'isochoric', P: 2e5 }] } });
    const s = r.steps[0];
    expect(rel(r.states[1].T, 2 * T1)).toBeLessThan(1e-12);
    expect(s.W).toBe(0);
    expect(rel(s.dU, 1500)).toBeLessThan(1e-12); // ΔT = T₁ → nRΔT/(γ−1) = 1500
    expect(rel(s.Q, 1500)).toBeLessThan(1e-12);
  });

  it('绝热:PV^γ、TV^(γ−1) 恒定;W = (P₁V₁−P₂V₂)/(γ−1),Q = 0,ΔU = −W', () => {
    const r = evalScene({ thermal: { ...BASE, processes: [{ kind: 'adiabatic', V: 0.02 }] } });
    const g = 5 / 3;
    const [a, b] = r.states;
    expect(rel(b.P * Math.pow(b.V, g), a.P * Math.pow(a.V, g))).toBeLessThan(1e-12);
    expect(rel(b.T * Math.pow(b.V, g - 1), a.T * Math.pow(a.V, g - 1))).toBeLessThan(1e-12);
    const s = r.steps[0];
    const W = (a.P * a.V - b.P * b.V) / (g - 1);
    expect(rel(s.W, W)).toBeLessThan(1e-12);
    expect(s.Q).toBe(0);
    expect(rel(s.dU, -s.W)).toBeLessThan(1e-12);
    expect(s.path.length).toBe(64); // 绝热曲线 64 点
    // 给 P 目标:V₂ = V₁(P₁/P₂)^(1/γ)
    const r2 = evalScene({
      thermal: { ...BASE, processes: [{ kind: 'adiabatic', P: 1e5 * Math.pow(0.5, g) }] },
    });
    expect(rel(r2.states[1].V, 0.02)).toBeLessThan(1e-12);
  });

  it('类卡诺循环闭合:等温→绝热→等温→绝热回初态,ΣW = ΣQ,ΣΔU ≈ 0', () => {
    // A(1e5, 0.01, T₁) → 等温 T₁ 膨胀到 0.02 → 绝热膨胀到 T₁/2(V·2^1.5)
    // → 等温 T₁/2 压缩到 0.01·2^1.5 → 绝热压缩回 A
    const vC = 0.02 * Math.pow(2, 1.5);
    const vD = 0.01 * Math.pow(2, 1.5);
    const thermal: ThermalDSL = {
      gas: { n: 1 },
      initial: { P: 1e5, V: 0.01 },
      processes: [
        { kind: 'isothermal', V: 0.02 },
        { kind: 'adiabatic', V: vC },
        { kind: 'isothermal', V: vD },
        { kind: 'adiabatic', V: 0.01 },
      ],
    };
    const r = evalThermal(validateDSL({ thermal }).thermal!);
    // 闭合:末态 = 初态
    const first = r.states[0];
    const last = r.states[r.states.length - 1];
    expect(rel(last.P, first.P)).toBeLessThan(1e-9);
    expect(rel(last.V, first.V)).toBeLessThan(1e-9);
    expect(rel(last.T, first.T)).toBeLessThan(1e-9);
    // ΣΔU ≈ 0;ΣW = ΣQ = nR(T_hot − T_cold)·ln2 = 500·ln2
    expect(Math.abs(r.totals.dU)).toBeLessThan(1e-9);
    expect(rel(r.totals.W, 500 * Math.LN2)).toBeLessThan(1e-9);
    expect(rel(r.totals.Q, 500 * Math.LN2)).toBeLessThan(1e-9);
    expect(rel(r.totals.W, r.totals.Q)).toBeLessThan(1e-9);
    // 折线首尾相接:每步 path 起点 = from、终点 = to,相邻步相连
    for (let i = 0; i < r.steps.length; i++) {
      const st = r.steps[i];
      expect(st.path[0][0]).toBe(st.from.P);
      expect(st.path[0][1]).toBe(st.from.V);
      const tail = st.path[st.path.length - 1];
      expect(rel(tail[0], st.to.P)).toBeLessThan(1e-12);
      expect(rel(tail[1], st.to.V)).toBeLessThan(1e-12);
      if (i + 1 < r.steps.length) {
        const next = r.steps[i + 1];
        expect(rel(tail[0], next.path[0][0])).toBeLessThan(1e-12);
        expect(rel(tail[1], next.path[0][1])).toBeLessThan(1e-12);
      }
    }
  });

  it('场景编译:纯热学场景可编译与步进;混合场景两子系统互不影响', () => {
    // 纯热学场景(无 objects/structures/init)
    const pure = { thermal: { ...BASE, processes: [{ kind: 'isothermal', V: 0.02 }] } };
    const compiled = compileScene(pure);
    const engine = new Engine(compiled.scene);
    for (let i = 0; i < 10; i++) engine.step(engine.H); // 无物体步进不崩
    const r = simulate(pure, { tMax: 1 });
    expect(r.outcome).toBe('stick');
    // 无 objects 的非子系统场景仍报错(回归保护)
    expect(() => validateDSL({})).toThrow(/objects/);
    // 混合场景:力学照跑(μ 轨道减速停 x = 1.9),热学独立出结果
    const mixed = {
      env: { g: 10 },
      objects: [{ id: 's', m: 1 }],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [5, 0], mu: 0.5 }],
      init: [{ obj: 's', on: 'T', s: 1, v: 3 }],
      thermal: { ...BASE, processes: [{ kind: 'isothermal', V: 0.02 }] },
    };
    const mr = simulate(mixed, { tMax: 2 });
    expect(mr.outcome).toBe('stick');
    expect(mr.finalPos[0]).toBeCloseTo(1.9, 6);
    const tr = evalThermal(validateDSL(mixed).thermal!);
    expect(rel(tr.steps[0].W, 1000 * Math.LN2)).toBeLessThan(1e-12);
  });
});
