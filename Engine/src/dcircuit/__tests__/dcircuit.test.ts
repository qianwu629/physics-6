import { describe, expect, it } from 'vitest';
import { solveCircuit } from '../index';
import type { CircuitDSL } from '../../engine/dsl';
import { compileScene } from '../../engine/compile';
import { simulate } from '../../engine/simulate';

/**
 * 直流电路 MNA 基准(调研报告 §3.7 P2):串并联、含内阻电源、理想电表、电键。
 * 全部对照解析解(rel err < 1e-9)。
 */
describe('直流电路 MNA', () => {
  it('串联分压:I=1,V_R1=2,V_R2=4', () => {
    const s = solveCircuit({
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
        { id: 'R1', kind: 'R', from: 'a', to: 'b', R: 2 },
        { id: 'R2', kind: 'R', from: 'b', to: 'gnd', R: 4 },
      ],
    });
    expect(s.branchI['R1']).toBeCloseTo(1, 12);
    expect(s.branchI['R2']).toBeCloseTo(1, 12);
    expect(s.branchI['E']).toBeCloseTo(1, 12);
    expect(s.nodeV['a']).toBeCloseTo(6, 12);
    expect(s.nodeV['b']).toBeCloseTo(4, 12);
    expect(s.powers['R1']).toBeCloseTo(2, 12);
    expect(s.powers['R2']).toBeCloseTo(4, 12);
    expect(s.powers['E']).toBeCloseTo(6, 12); // 输出功率 = 总耗散
  });

  it('并联分流:I1=3,I2=2,总电流 5', () => {
    const s = solveCircuit({
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
        { id: 'R1', kind: 'R', from: 'a', to: 'gnd', R: 2 },
        { id: 'R2', kind: 'R', from: 'a', to: 'gnd', R: 3 },
      ],
    });
    expect(s.branchI['R1']).toBeCloseTo(3, 12);
    expect(s.branchI['R2']).toBeCloseTo(2, 12);
    expect(s.branchI['E']).toBeCloseTo(5, 12);
  });

  it('含内阻电源:路端电压 U = ε − Ir', () => {
    const s = solveCircuit({
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 1 },
        { id: 'R', kind: 'R', from: 'a', to: 'gnd', R: 5 },
      ],
    });
    expect(s.branchI['R']).toBeCloseTo(1, 12);
    expect(s.nodeV['a']).toBeCloseTo(5, 12); // 路端电压
    expect(s.powers['E']).toBeCloseTo(6, 12); // 电源总功率
    expect(s.sourceHeat['E']).toBeCloseTo(1, 12); // 内阻耗
    expect(s.powers['R']).toBeCloseTo(5, 12); // 输出到负载
  });

  it('理想电表:电流表串入不改变电流,电压表读数 = 跨接电压且不影响电路', () => {
    const base: CircuitDSL = {
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
        { id: 'R1', kind: 'R', from: 'a', to: 'b', R: 2 },
        { id: 'R2', kind: 'R', from: 'b', to: 'gnd', R: 4 },
      ],
    };
    const withMeters: CircuitDSL = {
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
        { id: 'R1', kind: 'R', from: 'a', to: 'b', R: 2 },
        { id: 'A1', kind: 'meter', ideal: 'ammeter', from: 'b', to: 'c' },
        { id: 'R2', kind: 'R', from: 'c', to: 'gnd', R: 4 },
        { id: 'V1', kind: 'meter', ideal: 'voltmeter', from: 'b', to: 'gnd' },
      ],
    };
    const s0 = solveCircuit(base);
    const s1 = solveCircuit(withMeters);
    expect(s1.measures['A1']).toBeCloseTo(s0.branchI['R1'], 12); // 电流表 = 串联电流
    expect(s1.measures['V1']).toBeCloseTo(4, 12); // 电压表 = R2 电压
    expect(s1.branchI['R1']).toBeCloseTo(s0.branchI['R1'], 12); // 电路不受影响
    expect(s1.branchI['R2']).toBeCloseTo(s0.branchI['R2'], 12);
    expect(s1.branchI['V1']).toBe(0); // 电压表无电流
  });

  it('电键:断开使支路开路,闭合恢复', () => {
    const mk = (closed: boolean): CircuitDSL => ({
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
        { id: 'R1', kind: 'R', from: 'a', to: 'gnd', R: 2 },
        { id: 'S', kind: 'switch', from: 'a', to: 'b', closed },
        { id: 'R2', kind: 'R', from: 'b', to: 'gnd', R: 3 },
      ],
    });
    const open = solveCircuit(mk(false));
    expect(open.branchI['R2']).toBe(0);
    expect(open.branchI['R1']).toBeCloseTo(3, 12);
    expect(open.branchI['E']).toBeCloseTo(3, 12);
    const closed = solveCircuit(mk(true));
    expect(closed.branchI['R1']).toBeCloseTo(3, 12);
    expect(closed.branchI['R2']).toBeCloseTo(2, 12);
    expect(closed.branchI['E']).toBeCloseTo(5, 12);
    expect(closed.branchI['S']).toBeCloseTo(2, 12); // 电键承载 R2 支路电流
  });

  it('混联:R1 串 (R2∥R3)', () => {
    // R = 1 + 6/5 = 11/5;I1 = 6/(11/5) = 30/11;V_并 = 6·(6/5)/(11/5) = 36/11
    const s = solveCircuit({
      branches: [
        { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
        { id: 'R1', kind: 'R', from: 'a', to: 'b', R: 1 },
        { id: 'R2', kind: 'R', from: 'b', to: 'gnd', R: 2 },
        { id: 'R3', kind: 'R', from: 'b', to: 'gnd', R: 3 },
      ],
    });
    expect(s.branchI['R1']).toBeCloseTo(30 / 11, 10);
    expect(s.branchI['R2']).toBeCloseTo(18 / 11, 10);
    expect(s.branchI['R3']).toBeCloseTo(12 / 11, 10);
    expect(s.nodeV['b']).toBeCloseTo(36 / 11, 10);
  });

  it('悬空节点报中文错(只接电压表)', () => {
    expect(() =>
      solveCircuit({
        branches: [
          { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
          { id: 'V', kind: 'meter', ideal: 'voltmeter', from: 'a', to: 'x' },
        ],
      }),
    ).toThrow(/无直流通路/);
  });

  it('场景兼容:纯电路场景(无 objects/init)可编译并可步进', () => {
    const r = simulate(
      {
        circuit: {
          branches: [
            { id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
            { id: 'R', kind: 'R', from: 'a', to: 'gnd', R: 2 },
          ],
        },
      },
      { tMax: 0.01 },
    );
    expect(r.outcome).toBe('stick'); // 无物体,立即返回
    // 混合场景:力学部分照跑
    const { scene } = compileScene({
      objects: [{ id: 's', m: 1 }],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [2, 0], mu: 0.2 }],
      circuit: { branches: [{ id: 'E', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 }] },
      init: [{ obj: 's', on: 'T', s: 0, v: 2 }],
    });
    expect(scene.initial.objects.get('s')).toBeDefined();
  });
});
