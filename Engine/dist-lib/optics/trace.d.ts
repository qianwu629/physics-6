import type { Medium, RayResult, RaySpec } from './types';
/** 真空光速 (m/s) */
export declare const C0 = 299792458;
export interface TraceOptions {
    /** 无交点后的延长长度 (m),默认 20 */
    maxLength?: number;
}
/** 追踪单条光线 */
export declare function traceRay(media: Medium[], ray: RaySpec, maxLength: number): RayResult;
/** 追踪一组光线(纯函数、确定性;输入与 DSL 的 optics 节同形) */
export declare function traceOptics(input: {
    media?: Medium[];
    rays?: RaySpec[];
}, opts?: TraceOptions): RayResult[];
//# sourceMappingURL=trace.d.ts.map