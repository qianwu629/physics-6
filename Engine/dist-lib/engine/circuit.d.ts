/**
 * 电磁导轨(调研报告 P2 / 设计文档 §6/§7 电路-力学联合仿真):单回路 KVL 分析。
 * (为后续全 MNA 预留扩展点,本期只做单回路。)
 *
 * 模型:直轨段(kind='rails')+ 垂直纸面匀强磁场 B,杆 = 链上滑块切割磁感线。
 * 绕向符号 w_i:杆按初始位置沿导轨方向排序,第 1 根 +1,之后交替(单杆 w=+1);
 * 双杆 w = (+1,−1) 时 F₁ = −BLI、F₂ = +BLI,动量守恒 F₁+F₂ = 0(楞次内建)。
 *
 * 回路方程(ε_net = Σ_活跃杆 w_i·B·L·u_i,活跃 = 当前段为该导轨且 slide):
 *   电阻型(R > 0):I = (ε_net − q_C/C)/R 为纯状态函数;杆受力 F_i = −w_i·B·L·I;
 *     q̇_C = I(有 C 时),q̇_pass = I,Q̇_joule = I²R。
 *   纯电容(R = 0,代数环,设计文档 §7.4):KVL q_C/C = ε_net ⇒ I = C·B·L·Σ w_i·a_i,
 *     与杆牛顿方程 m_i·a_i + w_i·B·L·I = F_ext_i 联立,未知量 [a_1..a_n, I],
 *     每步 solveLinear(n+1 阶)(统一求解器,与绳张力同炉);R = 0 无焦耳热。
 *
 * aux 槽(每导轨条件装配):circuit:q:<id>(C>0)、circuit:qpass:<id>(∫I dt,
 * 与 q = BLΔx/R 互校)、heat:joule:<id>(∫I²R dt)。能量条目:jouleHeat:<id>、
 * capacitor:<id> = q_C²/(2C);qPassed 是纯记录量,不进能量账。
 *
 * 稳态探针:g = |dI/dt| − 1e-9,direction −1,一次(fired 体制标志防重复)。
 * 注意判据是电流变化率而非 |I|:恒力收尾的稳态 I → 常数 ≠ 0(简报 |I|<1e-9
 * 只覆盖自由减速场景)。纯 C(R=0)无稳态记录(恒力下 I 恒定,g 恒为 −1)。
 *
 * 杆出段(链端 → flight)回路断开:activeRods 按当前段过滤,出力自然归零;
 * chainEnd 事件已精确切步,无不连续泄漏。comoving/stick/圆弧段不加(导轨是直段);
 * lockSlide 组合体不进 activeRods(混合锁定 + 导轨为未建模角,见限制)。
 */
import { type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { BasicSimState, type EventProbe } from './types';
/** 导轨电路编译期信息 */
export interface CircuitCtx {
    /** 导轨段 id */
    id: string;
    B: number;
    L: number;
    R: number;
    C: number;
    mu: number;
    /** 杆名单(按初始位置沿导轨方向排序),w = 绕向符号 ±1(第 1 根 +1,交替) */
    rods: {
        id: string;
        w: number;
    }[];
    qKey: string;
    qpassKey: string;
    jouleKey: string;
    steadyKey: string;
}
/** 编译期导轨电路表(杆名单 + 绕向) */
export declare function classifyCircuits(dsl: SceneDSL, inits: MobileInit[]): CircuitCtx[];
/** 物体当前是否活跃杆(在导轨段上且 slide;每 rhs 按当前段过滤,出段即回路断开) */
export declare function activeRods(ctx: Ctx, rc: CircuitCtx, st: BasicSimState): {
    id: string;
    w: number;
}[];
/** 按段 id 查导轨电路(无则 null) */
export declare function circuitOf(ctx: Ctx, segId: string): CircuitCtx | null;
/** 回路电流(纯状态函数;探针与测试共用):无活跃杆 = 回路断开,I = 0 */
export declare function circuitCurrent(ctx: Ctx, rc: CircuitCtx, st: BasicSimState): number;
/** 电流变化率(纯状态函数,稳态探针用;仅电阻型有定义,纯 C 返回 0) */
export declare function circuitCurrentRate(ctx: Ctx, rc: CircuitCtx, st: BasicSimState): number;
/**
 * 导轨上 slide 杆的 rhs(由 compile/rhs.ts 分派):
 * 电阻型各杆自写(电流为纯状态函数),aux 速率由第一根活跃杆写;
 * 纯 C 由第一根活跃杆装配代数环、写全部活跃杆槽位(照 ropeSlideRhs 模式)。
 */
export declare function circuitSlideRhs(ctx: Ctx, rc: CircuitCtx, st: BasicSimState, out: number[], callerId: string): void;
/** 导轨事件探针:稳态记录(|dI/dt| 下穿 1e-9 一次,fired 标志防重复) */
export declare function railProbes(ctx: Ctx): EventProbe<BasicSimState>[];
//# sourceMappingURL=circuit.d.ts.map