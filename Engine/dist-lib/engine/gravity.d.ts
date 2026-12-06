/**
 * 万有引力与航天(调研报告 §3.2 P1):中心力场、双星/多体、变轨冲量。
 *
 * 适用范围(限制):只对 flight 体制的自由物体生效——链上/摆/lockFlight 体制不加引力
 * (摆/链约束未建模引力耦合);与 objects[i].gravity(均匀重力开关)相互独立,
 * 行星运动场景物体通常设 gravity: false。
 *
 *   中心力场:a_i += −G·M·(p_i−c)/|p_i−c|³;势能条目 gravPotential:<centerId> = Σ −G·M·m/r
 *     (只对当前 flight 的物体求和,与力的作用范围一致;落地结算会破坏该账目——
 *     引力场景请把 env.ground 设到轨道永远触及不到的高度)。
 *   双星/多体(pairwise):自由初始化物体两两相吸,a_i += −G·m_j·(p_i−p_j)/r³;
 *     势能条目 gravPotential:pair = Σ_{i<j} −G·m_i·m_j/r_ij(双方均 flight 时计入)。
 *   变轨冲量(kicks):g = t − t_kick(direction +1),apply:vel += dv,
 *     ΔKE 入 aux 槽 work:kick(能量账以 −W 入账,同 work:field 模式),
 *     rec:kick:<obj> = [t, vx, vy, vx', vy']。防重触靠 fired 体制标志(落点在穿越前侧,
 *     「时间单调」挡不住续积轮次重触,见 kickProbes 注释)。
 *
 * 奇点防护:r < 1e-9 时跳过引力项(不处理中心碰撞/穿透,仅防 NaN)。
 * 已知限制:kick 只作用于 flight 体制(其余体制静默跳过);t = 0 的 kick 因
 * 「步首 g=0 不候选」规则永不到达,编译期拒绝(请并入初速度)。
 */
import { type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { BasicSimState, type EventProbe, type Vec2 } from './types';
/** 变轨冲量做功 aux 槽键(能量账以 kickWork = −W 条目入账) */
export declare const WORK_KICK = "work:kick";
export interface GravityCenter {
    id: string;
    pos: Vec2;
    M: number;
}
export interface GravityCtx {
    G: number;
    centers: GravityCenter[];
    pairwise: boolean;
    /** 参与 pairwise 的物体 id(自由初始化物体) */
    pairIds: string[];
    /** 自适应步长参考角速度(圆轨道 ω = √(G·M/r³),r 取初始最近距离) */
    omegaRef: number;
}
export interface KickCtx {
    objId: string;
    t: number;
    dv: Vec2;
}
/** 编译期引力表 + 参考角速度 */
export declare function classifyGravity(dsl: SceneDSL, inits: MobileInit[]): GravityCtx | null;
/** 编译期变轨冲量表(按时刻排序,确定性) */
export declare function classifyKicks(dsl: SceneDSL, inits: MobileInit[]): KickCtx[];
/** flight 体制附加引力加速度(中心场 + pairwise;r < 1e-9 奇点跳过) */
export declare function gravityAccel(ctx: Ctx, objId: string, st: BasicSimState): Vec2;
/** 引力势能条目(位置函数,直接入账;作用范围与力一致:仅当前 flight 物体) */
export declare function gravityPotentialTerms(ctx: Ctx, st: BasicSimState): Record<string, number>;
/** 变轨冲量探针:g = t − t_kick(direction +1)。
 *  防重触:二分落点在 t_kick 前侧 ≤1e-9 s,「时间单调」挡不住续积轮次对同一穿越的
 *  重复触发(会重复施加 dv 直至齐诺报错)——apply 消费后置 fired 体制标志,
 *  g 恒为正常数(同绳探针的体制守卫模式);非 flight 体制的 kick 被丢弃但仍消费。 */
export declare function kickProbes(ctx: Ctx): EventProbe<BasicSimState>[];
//# sourceMappingURL=gravity.d.ts.map