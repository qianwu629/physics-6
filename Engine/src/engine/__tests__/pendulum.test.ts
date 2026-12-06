import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 单摆与竖直圆周绳/杆基准(调研报告 §3.1):全部对照解析解。
 * φ 从竖直向下起算逆时针为正;rec:pendBottom/Top:<id> = [t, v, T](v = |ωL|);
 * rec:pendSlack:<id> = [t, x, y, vx, vy];rec:pendCatch:<id> = [t, v_r, v_t]。
 * 回摆每周期过底 2 次,周期 = 2 × 相邻 bottom 记录间隔。
 */

/** 推进到精确时刻(末步取部分步长) */
function stepTo(engine: Engine<BasicSimState>, t: number): void {
  while (engine.simTime < t - 1e-12) {
    engine.step(Math.min(engine.H, t - engine.simTime));
  }
}

/** 逐步推进直到某 rec 键出现(事件发生在步内,观测时已过后续 ≤ H) */
function stepUntil(engine: Engine<BasicSimState>, key: string, maxSteps = 20000): void {
  for (let i = 0; i < maxSteps && !engine.state.extra.has(key); i++) engine.step(engine.H);
}

/** [t, v, T] 三元组展开 */
function apexRecords(rec: number[]): Array<{ t: number; v: number; T: number }> {
  const out: Array<{ t: number; v: number; T: number }> = [];
  for (let i = 0; i + 2 < rec.length; i += 3) out.push({ t: rec[i], v: rec[i + 1], T: rec[i + 2] });
  return out;
}

/** 第一类完全椭圆积分 K(k),AGM 法 */
function ellipticK(k: number): number {
  let a = 1;
  let g = Math.sqrt(1 - k * k);
  for (let i = 0; i < 12; i++) {
    const an = (a + g) / 2;
    g = Math.sqrt(a * g);
    a = an;
  }
  return Math.PI / (2 * a);
}

/** 临界场景 DSL(绳或杆):pivot [0,3],L = 1,最低点 [0,2] 以 v0 水平抛出 */
function criticalDSL(v0: number, kind: 'rope' | 'rod') {
  return {
    env: { g: 10, ground: -100 },
    objects: [{ id: 'ball', m: 1 }],
    structures: [],
    pendulums: [{ id: 'p', obj: 'ball', pivot: [0, 3], L: 1, kind }],
    init: [{ obj: 'ball', at: [0, 2], vel: [v0, 0] }],
  };
}

describe('单摆与竖直圆周(P0)', () => {
  it('小角单摆:T₀ = 2π√(L/g),最低点张力 mg + mv²/L', () => {
    // L = 1,g = 10,振幅 5° 静止释放(pivot [0,3])
    const phi0 = (5 * Math.PI) / 180;
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'ball', m: 1 }],
      structures: [],
      pendulums: [{ id: 'p', obj: 'ball', pivot: [0, 3], L: 1, kind: 'rope' }],
      init: [{ obj: 'ball', at: [Math.sin(phi0), 3 - Math.cos(phi0)], vel: [0, 0] }],
    });
    const engine = new Engine(scene);
    expect(engine.state.objects.get('ball')!.mode).toBe('pendulum');
    stepTo(engine, 4); // T₀ ≈ 1.9869 s,覆盖 4 次过底
    const rec = apexRecords(engine.state.extra.get('rec:pendBottom:p')!);
    expect(rec.length).toBeGreaterThanOrEqual(4);
    const T = 2 * (rec[1].t - rec[0].t); // 回摆每周期过底 2 次
    expect(Math.abs(T / (2 * Math.PI / Math.sqrt(10)) - 1)).toBeLessThan(1e-3);
    // 最低点:v² = 2gL(1−cos5°),T = mg + mv²/L
    const v2 = 2 * 10 * (1 - Math.cos(phi0));
    expect(rec[0].v).toBeCloseTo(Math.sqrt(v2), 3);
    expect(rec[0].T).toBeCloseTo(10 + v2, 3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('大振幅(120°):T = 4√(L/g)·K(sin60°),AGM 参考,且 T > T₀', () => {
    // 椭圆积分周期是「刚性圆周摆」的性质;绳在 120° 静止释放时 T(0) = mg·cos120° < 0
    // 根本绷不紧(会松弛转抛体),故本基准用杆(rod,拉压双向、永不松弛)
    const phi0 = (2 * Math.PI) / 3;
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'ball', m: 1 }],
      structures: [],
      pendulums: [{ id: 'p', obj: 'ball', pivot: [0, 3], L: 1, kind: 'rod' }],
      init: [{ obj: 'ball', at: [Math.sin(phi0), 3 - Math.cos(phi0)], vel: [0, 0] }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 5.6); // T ≈ 2.7282 s
    const rec = apexRecords(engine.state.extra.get('rec:pendBottom:p')!);
    expect(rec.length).toBeGreaterThanOrEqual(4);
    const T = 2 * (rec[1].t - rec[0].t);
    const TExact = 4 * Math.sqrt(1 / 10) * ellipticK(Math.sin(Math.PI / 3));
    expect(Math.abs(T / TExact - 1)).toBeLessThan(1e-3);
    expect(T).toBeGreaterThan((2 * Math.PI) / Math.sqrt(10)); // 大振幅周期变长
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('绳模型临界:v₀ = 1.01·√(5gL) 过顶(T_top > 0)', () => {
    const v0 = Math.sqrt(50) * 1.01;
    const { scene } = compileScene(criticalDSL(v0, 'rope'));
    const engine = new Engine(scene);
    stepTo(engine, 1.5);
    const tops = apexRecords(engine.state.extra.get('rec:pendTop:p')!);
    expect(tops.length).toBeGreaterThanOrEqual(1);
    // v_top² = v0² − 4gL;T_top = m·v_top²/L − mg
    const vTop2 = v0 * v0 - 40;
    expect(tops[0].v).toBeCloseTo(Math.sqrt(vTop2), 3);
    expect(tops[0].T).toBeCloseTo(vTop2 - 10, 3);
    expect(tops[0].T).toBeGreaterThan(0); // 绳在顶点仍绷紧
    expect(engine.state.extra.get('rec:pendSlack:p')).toBeUndefined();
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('绳模型临界:v₀ = 0.99·√(5gL) 顶点前松弛,松弛角解析对照', () => {
    const v0 = Math.sqrt(50) * 0.99;
    const { scene } = compileScene(criticalDSL(v0, 'rope'));
    const engine = new Engine(scene);
    stepUntil(engine, 'rec:pendSlack:p');
    const rec = engine.state.extra.get('rec:pendSlack:p')!;
    expect(rec).toBeDefined();
    // 松弛点:T = 0 且能量守恒 ⟹ cosφ* = (2 − v0²/(gL))/3
    const cosStar = (2 - (v0 * v0) / 10) / 3;
    const phiStar = Math.acos(cosStar);
    const [, x, y] = rec;
    const phiRec = Math.atan2(x - 0, -(y - 3));
    expect(Math.abs(phiRec - phiStar)).toBeLessThan(1e-3);
    // 松弛即转 flight(事件步内观测)
    expect(engine.state.objects.get('ball')!.mode).toBe('flight');
    expect(engine.state.extra.get('rec:pendTop:p')).toBeUndefined();
    stepTo(engine, 1.2);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('杆模型:v₀ = 1.01·√(4gL) 以微小速度过顶(T < 0 杆推),无松弛', () => {
    const v0 = Math.sqrt(40) * 1.01;
    const { scene } = compileScene(criticalDSL(v0, 'rod'));
    const engine = new Engine(scene);
    stepTo(engine, 2.5);
    const tops = apexRecords(engine.state.extra.get('rec:pendTop:p')!);
    expect(tops.length).toBeGreaterThanOrEqual(1);
    const vTop2 = v0 * v0 - 40; // 0.804 > 0:刚好过顶
    expect(tops[0].v).toBeCloseTo(Math.sqrt(vTop2), 3);
    expect(tops[0].T).toBeCloseTo(vTop2 - 10, 2); // ≈ −9.2:杆在顶点推
    expect(tops[0].T).toBeLessThan(0);
    expect(engine.state.extra.get('rec:pendSlack:p')).toBeUndefined(); // 杆无松弛探针
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('松弛→抛体→绷紧回摆:径向速度湮灭,耗热入账,ω = v_t/L 自洽', () => {
    // pivot [0,0],L = 1;从圆内 [0.9, 0] 以 [0, 4] 上抛:
    // dist² = 0.81 + y(t)² = 1 → 5t² − 4t + √0.19 = 0,首根 t₁ 外穿绷紧
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'ball', m: 1 }],
      structures: [],
      pendulums: [{ id: 'p', obj: 'ball', pivot: [0, 0], L: 1, kind: 'rope' }],
      init: [{ obj: 'ball', at: [0.9, 0], vel: [0, 4] }],
    });
    const engine = new Engine(scene);
    expect(engine.state.objects.get('ball')!.mode).toBe('flight'); // 圆内出发,绳松弛
    stepUntil(engine, 'rec:pendCatch:p');
    const rec = engine.state.extra.get('rec:pendCatch:p')!;
    expect(rec).toBeDefined();
    const yStar = Math.sqrt(0.19);
    const t1 = (4 - Math.sqrt(16 - 20 * yStar)) / 10;
    const vy = 4 - 10 * t1;
    const vR = vy * yStar; // e_r = (0.9, y*)
    const vT = vy * 0.9; // t̂ = (−y*, 0.9)
    expect(rec[0]).toBeCloseTo(t1, 6);
    expect(rec[1]).toBeCloseTo(vR, 6);
    expect(rec[2]).toBeCloseTo(vT, 6);
    expect(engine.state.extra.get('heat:ropeSnap')![0]).toBeCloseTo(0.5 * vR * vR, 6);
    // 绷紧后:mode = pendulum,ω = v_t/L(事件步内观测,漂移 ≤ (g/L)·H ≈ 2e-3)
    const b = engine.state.objects.get('ball')!;
    expect(b.mode).toBe('pendulum');
    expect(Math.abs(b.v! - vT / 1)).toBeLessThan(1e-2);
    stepTo(engine, 0.6); // 含绷紧耗热的全程账目
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:绳临界松弛场景两次运行逐位一致', () => {
    const mk = () => compileScene(criticalDSL(Math.sqrt(50) * 0.99, 'rope')).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 3000; i++) e.step(e.H);
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
