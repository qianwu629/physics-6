import { describe, expect, it } from 'vitest';
import { evalTransformer, evalTransmission } from '../index';

/**
 * 理想变压器与远距离输电基准(调研报告 §3.7 P2):匝数比、功率守恒、线损与效率。
 */
describe('理想变压器', () => {
  it('U₂ = U₁·n₂/n₁,P 守恒,I₁ = P/U₁', () => {
    const r = evalTransformer({ U1: 220, n1: 100, n2: 50, load: 10, f: 50 });
    expect(r.U2).toBeCloseTo(110, 12);
    expect(r.I2).toBeCloseTo(11, 12);
    expect(r.P).toBeCloseTo(1210, 10);
    expect(r.I1).toBeCloseTo(5.5, 12);
    expect(r.Um2).toBeCloseTo(110 * Math.SQRT2, 10);
    expect(r.omega).toBeCloseTo(100 * Math.PI, 10);
  });

  it('f 缺省 50 Hz', () => {
    const r = evalTransformer({ U1: 100, n1: 1, n2: 2, load: 8 });
    expect(r.omega).toBeCloseTo(100 * Math.PI, 10);
  });
});

describe('远距离输电', () => {
  it('升压 → 线损 → 降压:全链解析对照', () => {
    const r = evalTransmission({ U: 220, nUp: [1, 10], lineR: 5, nDown: [10, 1], load: 20, f: 50 });
    // U₂ = 2200;R' = 20·(10/1)² = 2000;I = 2200/2005
    expect(r.U2).toBeCloseTo(2200, 10);
    expect(r.Rref).toBeCloseTo(2000, 10);
    const I = 2200 / 2005;
    expect(r.Iline).toBeCloseTo(I, 12);
    expect(r.Ploss).toBeCloseTo(I * I * 5, 10);
    expect(r.U3).toBeCloseTo(I * 2000, 10);
    expect(r.U4).toBeCloseTo((I * 2000) / 10, 10);
    expect(r.I4).toBeCloseTo(r.U4 / 20, 12);
    expect(r.Psrc).toBeCloseTo(2200 * I, 10);
    expect(r.I1).toBeCloseTo(r.Psrc / 220, 12);
    expect(r.eta).toBeCloseTo(2000 / 2005, 12);
    // 理想变压器功率守恒(两级各自):P_src = P_loss + P_load
    expect(r.Ploss + r.Pload).toBeCloseTo(r.Psrc, 9);
  });

  it('升压降损:同样负载,不升压直送的线损大得多', () => {
    // 升压方案线损
    const hv = evalTransmission({ U: 220, nUp: [1, 10], lineR: 5, nDown: [10, 1], load: 20 });
    // 不升压:线直串负载,I = 220/(5+20) = 8.8,P_loss = 8.8²·5
    const directLoss = 8.8 * 8.8 * 5;
    expect(directLoss).toBeGreaterThan(50 * hv.Ploss);
  });
});
