/**
 * 几何光学子系统公共入口(调研报告 §3.5 P1)。
 * 独立于力学引擎:纯几何计算 + 纯函数入口;DSL 的 optics 节可直接喂给 traceOptics。
 */
export { C0, traceOptics, traceRay } from './trace';
export type { TraceOptions } from './trace';
export type { InterfaceEvent, Medium, RayResult, RaySpec } from './types';
//# sourceMappingURL=index.d.ts.map