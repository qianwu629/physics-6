/**
 * 理想气体与热力学过程(调研报告 §3.6 P2)公共入口。
 * 独立于力学引擎:纯状态计算 + 纯函数入口;DSL 的 thermal 节可直接喂给 evalThermal。
 */
import type { ThermalDSL } from '../engine/dsl';
import type { ThermalResult } from './types';
export { R_GAS, solveStep, stateOf } from './process';
export type { GasParams } from './process';
export type { ThermalProcessKind, ThermalResult, ThermalState, ThermalStep } from './types';
/**
 * 顺序求解一条热力学过程链(纯函数、确定性)。
 * 闭合校验:循环过程 ΣdU ≈ 0 由数据保证(测试断言,此处不做硬校验)。
 */
export declare function evalThermal(dsl: ThermalDSL): ThermalResult;
//# sourceMappingURL=index.d.ts.map