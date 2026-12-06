/**
 * 四过程解析求解(调研报告 §3.6 P2):
 *   状态方程 PV = nRT;内能 ΔU = n·R/(γ−1)·ΔT(只由温度决定)。
 *   等温:T 恒定,P₂ = P₁V₁/V₂;W = nRT·ln(V₂/V₁),ΔU = 0,Q = W。
 *   等压:P 恒定,T₂ = T₁V₂/V₁;W = P·ΔV,Q = ΔU + W = nRγ/(γ−1)·ΔT。
 *   等容:V 恒定,P₂ = P₁T₂/T₁;W = 0,Q = ΔU。
 *   绝热:PV^γ、TV^(γ−1) 恒定;W = (P₁V₁ − P₂V₂)/(γ−1) = −ΔU,Q = 0。
 * 全部解析闭式,无迭代;目标参量合法性由 dsl.ts 校验保证。
 */
import type { ThermalProcessDSL } from '../engine/dsl';
import type { ThermalState, ThermalStep } from './types';

/** 摩尔气体常数 (J/(mol·K)) */
export const R_GAS = 8.314;

export interface GasParams {
  n: number;
  gamma: number;
}

/** 由 PV 补全状态(T = PV/(nR)) */
export function stateOf(gas: GasParams, P: number, V: number): ThermalState {
  return { P, V, T: (P * V) / (gas.n * R_GAS) };
}

/** P-V 图采样折线:等温/绝热曲线 64 点(P = P₁·(V₁/V)^k),直线过程 2 点 */
function samplePath(from: ThermalState, to: ThermalState, curveExp: number | null): [number, number][] {
  if (curveExp === null) {
    return [
      [from.P, from.V],
      [to.P, to.V],
    ];
  }
  const path: [number, number][] = [];
  for (let i = 0; i < 64; i++) {
    const V = from.V + ((to.V - from.V) * i) / 63;
    path.push([from.P * Math.pow(from.V / V, curveExp), V]);
  }
  return path;
}

/** 求解单过程:初态 + 目标参量 → 末态与 W/Q/ΔU */
export function solveStep(gas: GasParams, from: ThermalState, proc: ThermalProcessDSL): ThermalStep {
  const { n, gamma } = gas;
  const gm1 = gamma - 1;
  let to: ThermalState;
  let W: number;
  let dU: number;
  let Q: number;
  let curveExp: number | null = null;

  if (proc.kind === 'isothermal') {
    const V2 = proc.V ?? (from.P * from.V) / proc.P!;
    to = stateOf(gas, (from.P * from.V) / V2, V2);
    W = n * R_GAS * from.T * Math.log(V2 / from.V);
    dU = 0;
    Q = W;
    curveExp = 1;
  } else if (proc.kind === 'isobaric') {
    const V2 = proc.V ?? (from.V * proc.T!) / from.T;
    to = stateOf(gas, from.P, V2);
    W = from.P * (V2 - from.V);
    dU = ((n * R_GAS) / gm1) * (to.T - from.T);
    Q = dU + W;
  } else if (proc.kind === 'isochoric') {
    const P2 = proc.P ?? (from.P * proc.T!) / from.T;
    to = stateOf(gas, P2, from.V);
    W = 0;
    dU = ((n * R_GAS) / gm1) * (to.T - from.T);
    Q = dU;
  } else {
    // adiabatic
    const V2 = proc.V ?? from.V * Math.pow(from.P / proc.P!, 1 / gamma);
    const P2 = from.P * Math.pow(from.V / V2, gamma);
    to = stateOf(gas, P2, V2);
    W = (from.P * from.V - to.P * to.V) / gm1;
    Q = 0;
    dU = -W;
    curveExp = gamma;
  }
  return { kind: proc.kind, from, to, W, Q, dU, path: samplePath(from, to, curveExp) };
}
