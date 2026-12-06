/**
 * 单摆与竖直圆周绳/杆模型(调研报告 §3.1 / 设计文档 §5「摆」)。
 *
 * 模型:摆物体占用其 (q, u) 槽:q = φ(从竖直向下方向起算,逆时针为正,φ=0 最低点),
 * u = ω。位形派生(derive):
 *   pos = pivot + L·(sinφ, −cosφ);t̂ = (cosφ, sinφ);vel = ωL·t̂;structure = pendulum:<id>。
 * 径向方程(e_r = (sinφ, −cosφ) 外法向):T = m·g·cosφ + m·ω²L
 *   (T ≥ 0 绳保持绷紧;kind='rod' 杆可为负 = 推,永不松弛)。
 * rhs:q̇ = ω;ü = −(g/L)·sinφ + a_t/L,a_t = 附加切向加速度(弹簧/场力沿 t̂ 投影,照 flight 模式)。
 * 张力是约束力,净功为零,不进能量账。
 *
 * 事件(体制守卫防重触——apply 改变 mode 或吸附 φ,对侧探针 g 恒为非零常数):
 *   松弛(仅 rope):g = T(st) 纯状态函数,direction −1;apply 转 flight
 *     (pos/vel 已是派生好的当前值,flight 下即槽位本身),rec:pendSlack:<id> = [t, x, y, vx, vy]。
 *   绷紧(仅 rope,flight 中):g = |pos−pivot| − L,direction +1;apply 径向速度湮灭
 *     (完全非弹性):vel = (v·t̂)·t̂,½m·v_r² 入 heat:ropeSnap(复用绳模块槽位),
 *     mode='pendulum',φ/ω 重写进 s/v 槽,rec:pendCatch:<id> = [t, v_r, v_t]。
 *     direction +1 已保证径向外离,apply 不再附加 v·e_r > 0 条件(掠射角下该条件会
 *     阻止跃迁但 g 已穿越 → 续积轮次反复重触直至齐诺报错)。
 *   顶点/底点考点:g = sinφ,双向;cosφ > 0 → rec:pendBottom:<id> = [t, |ωL|, T],
 *     否则 rec:pendTop:<id>。吸附 φ ← nπ + sign(ω)·1e-12(同 arcTop:不吸附则
 *     落点在穿越前侧,续积轮次会反复触发同一穿越 → 齐诺;「光滑穿越无需吸附」不成立)。
 *
 * 初始化(classifyPendulums 在 prepareMobiles 之后跑,改写 MobileInit):
 *   |at−pivot| 在 L±1e-6 内且 |v·e_r| ≤ 1e-6 → 初始 pendulum(φ₀/ω₀ 位形分解);
 *   |at−pivot| < L−1e-6 → 初始 flight(绳松弛,后续可绷紧);
 *   |at−pivot| > L+1e-6 → 报错「初始位置在摆长之外」;
 *   |at−pivot| ≈ L 且 v·e_r > 1e-6(初始即外离)→ 编译期施加绷紧冲量
 *   (½m·v_r² 由 pendulumInitFlush 在 t=0 入 heat:ropeSnap 并记录),否则事件引擎
 *   对 t=0 的既有穿越不敏感(步首 g=0 不候选 + 后续无符号变化,绳会永久失效);
 *   v·e_r < −1e-6(向圆内):rope → flight;rod → 刚性约束双向,同样施加冲量。
 *
 * 已知限制:摆圆最低点低于地面时编译报错「摆圆穿透地面」;摆物体不与轨道链/板块耦合。
 */
import { type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { BasicSimState, type EventProbe, type Vec2 } from './types';
export interface PendulumCtx {
    id: string;
    objId: string;
    pivot: Vec2;
    L: number;
    /** rope 绳(只拉,可松弛)/ rod 杆(拉压双向,永不松弛) */
    kind: 'rope' | 'rod';
    /** 初始绷紧冲量记录(outward-at-L 初始化;0 = 无) */
    snapHeat0: number;
    snapVr0: number;
    snapVt0: number;
}
/** 查找物体所属的摆(无则 null) */
export declare function pendulumOf(ctx: Ctx, id: string): PendulumCtx | null;
/** 编译期摆分类与校验 + 初始体制判定(改写 MobileInit 的 mode/q0/u0) */
export declare function classifyPendulums(dsl: SceneDSL, inits: MobileInit[], g: number, ground: number): PendulumCtx[];
/** 编译期初始绷紧冲量入账与记录(t = 0;在 assembleInitial 的 extra 置零之后调用) */
export declare function pendulumInitFlush(ctx: Ctx, st: BasicSimState): void;
/** 绳/杆张力(纯状态函数):T = m·g·cosφ + m·ω²L(≥0 绳绷紧;<0 绳需推 = 应松弛) */
export declare function pendTension(ctx: Ctx, p: PendulumCtx, st: BasicSimState): number;
/** pendulum 体制 rhs(由 compile/rhs.ts 分派):q̇ = ω;ü = −(g/L)sinφ + a_t/L */
export declare function pendulumRhs(ctx: Ctx, p: PendulumCtx, st: BasicSimState, out: number[]): void;
/** 摆事件探针(顶/底点考点;rope 另有松弛与绷紧) */
export declare function pendulumProbes(ctx: Ctx): EventProbe<BasicSimState>[];
//# sourceMappingURL=pendulum.d.ts.map