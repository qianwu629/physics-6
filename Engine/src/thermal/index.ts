/**
 * 理想气体与热力学过程(调研报告 §3.6 P2)公共入口。
 * 独立于力学引擎:纯状态计算 + 纯函数入口;DSL 的 thermal 节可直接喂给 evalThermal。
 */
import type { ThermalDSL } from '../engine/dsl';
import { solveStep, stateOf, type GasParams } from './process';
import type { ThermalResult, ThermalStep } from './types';

export { R_GAS, solveStep, stateOf } from './process';
export type { GasParams } from './process';
export type { ThermalProcessKind, ThermalResult, ThermalState, ThermalStep } from './types';

/**
 * 顺序求解一条热力学过程链(纯函数、确定性)。
 * 闭合校验:循环过程 ΣdU ≈ 0 由数据保证(测试断言,此处不做硬校验)。
 */
export function evalThermal(dsl: ThermalDSL): ThermalResult {
  const gas: GasParams = { n: dsl.gas.n, gamma: dsl.gas.gamma ?? 5 / 3 };
  const states = [stateOf(gas, dsl.initial.P, dsl.initial.V)];
  const steps: ThermalStep[] = [];
  let W = 0;
  let Q = 0;
  let dU = 0;
  for (const proc of dsl.processes) {
    const step = solveStep(gas, states[states.length - 1], proc);
    steps.push(step);
    states.push(step.to);
    W += step.W;
    Q += step.Q;
    dU += step.dU;
  }
  return { states, steps, totals: { W, Q, dU } };
}
