/**
 * 统一线性求解器(设计文档 §7.4):稠密高斯消元(Gauss-Jordan,部分主元)。
 *
 * 用途:轻绳/滑轮等多体约束的每步小品线性组(规模 ≤ 10),在 rhs 求值内装配求解,
 * 零内核改动。纯函数、确定性:固定循环顺序、固定主元规则,无随机无平台相关路径。
 */
/**
 * 解 Ax = b。返回新数组 x;入参 A、b 不被修改。
 * 奇异(主元为 0)或形状不合法时抛中文错误。
 */
export declare function solveLinear(A: number[][], b: number[]): number[];
//# sourceMappingURL=solver.d.ts.map