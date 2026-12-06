/**
 * 直流电路 MNA 求解器(设计文档 §7.3 迷你 MNA;调研报告 §3.7 P2)。
 *
 * 改进节点分析:未知量 = 非地节点电压 V_i + 零阻支路电流 I_k
 * (理想电源/电流表/闭合电键)。含内阻电源:电动势支路 + 内阻进 D 矩阵
 * (V_t − V_f + r·I = emf,电流正方向 = 支路内 from→to,放电为正)。
 * 理想电压表不进矩阵(∞ 内阻),只做节点电压差测量。
 *
 * 规模 ≤ 高中题量级(节点 ≤ 10),复用引擎 solver.ts 的高斯消元,纯函数确定性。
 */
import type { CircuitDSL } from '../engine/dsl';
export interface CircuitSolution {
    /** 节点电压 (V),含 gnd = 0 */
    nodeV: Record<string, number>;
    /** 支路电流 (A),正方向 = from→to;电压表与开路电键为 0 */
    branchI: Record<string, number>;
    /** 功率 (W):电阻 = I²R(耗散);电源 = emf·I(输出,放电为正);其余 0 */
    powers: Record<string, number>;
    /** 电源内阻耗热 I²r(仅 r > 0 的源) */
    sourceHeat: Record<string, number>;
    /** 电表读数:电流表 = 支路电流;电压表 = V_from − V_to */
    measures: Record<string, number>;
}
export declare function solveCircuit(dsl: CircuitDSL): CircuitSolution;
//# sourceMappingURL=mna.d.ts.map