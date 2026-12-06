/**
 * 理想变压器与远距离输电(调研报告 §3.7 P2):代数模板,非 MNA。
 * 全部按交流**有效值**计算;理想变压器无耗:P_入 = P_出,U₁/U₂ = n₁/n₂。
 */
import type { TransformerDSL, TransmissionDSL } from '../engine/dsl';
export interface TransformerResult {
    /** 副边电压有效值 (V):U₂ = U₁·n₂/n₁ */
    U2: number;
    /** 负载电流有效值 (A) */
    I2: number;
    /** 传输功率 (W),P₁ = P₂ */
    P: number;
    /** 原边电流有效值 (A):I₁ = P/U₁ */
    I1: number;
    /** 副边电压最大值 (V):Um = √2·U₂(瞬时值 u(t) = Um·sin(ωt)) */
    Um2: number;
    /** 角频率 (rad/s):2πf */
    omega: number;
}
export declare function evalTransformer(d: TransformerDSL): TransformerResult;
export interface TransmissionResult {
    /** 升压副边电压(输送电压, V) */
    U2: number;
    /** 降压器初级等效负载 (Ω):R' = load·(n₃/n₄)² */
    Rref: number;
    /** 输电线电流 (A):I = U₂/(lineR + R') */
    Iline: number;
    /** 输电线损 (W):P = I²·lineR */
    Ploss: number;
    /** 降压器初级电压 (V) */
    U3: number;
    /** 用户电压 (V) */
    U4: number;
    /** 用户电流 (A) */
    I4: number;
    /** 用户功率 (W) */
    Pload: number;
    /** 源输出功率 (W):P = U₂·I_line */
    Psrc: number;
    /** 源电流 (A) */
    I1: number;
    /** 输电效率 η = P_load / P_src */
    eta: number;
    omega: number;
}
export declare function evalTransmission(d: TransmissionDSL): TransmissionResult;
//# sourceMappingURL=index.d.ts.map