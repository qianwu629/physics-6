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
export declare const R_GAS = 8.314;
export interface GasParams {
    n: number;
    gamma: number;
}
/** 由 PV 补全状态(T = PV/(nR)) */
export declare function stateOf(gas: GasParams, P: number, V: number): ThermalState;
/** 求解单过程:初态 + 目标参量 → 末态与 W/Q/ΔU */
export declare function solveStep(gas: GasParams, from: ThermalState, proc: ThermalProcessDSL): ThermalStep;
//# sourceMappingURL=process.d.ts.map