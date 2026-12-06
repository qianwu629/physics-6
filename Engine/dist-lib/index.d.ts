/**
 * physis-engine 库总入口:力学引擎 + 独立子系统(几何光学/热学/直流电路/变压器)。
 * 纯 TS、零 DOM 依赖;力学引擎入口保持 './engine/index' 不变(本地源码引用不受影响)。
 */
export * from './engine/index';
export { C0, traceOptics, traceRay } from './optics';
export type { TraceOptions } from './optics';
export type { InterfaceEvent, Medium, RayResult, RaySpec } from './optics';
export { R_GAS, evalThermal, solveStep, stateOf } from './thermal';
export type { GasParams, ThermalProcessKind, ThermalResult, ThermalState, ThermalStep, } from './thermal';
export { solveCircuit } from './dcircuit';
export type { CircuitSolution } from './dcircuit';
export { evalTransformer, evalTransmission } from './transformer';
export type { TransformerResult, TransmissionResult } from './transformer';
//# sourceMappingURL=index.d.ts.map