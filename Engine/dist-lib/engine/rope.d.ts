/**
 * 轻绳 + 滑轮(调研报告 §3.2 / 设计文档 §5「轻绳+滑轮」、§7.4 统一线性求解)。
 *
 * 物理模型(理想轻绳,只拉不推):
 *   绳两端各挂一个链上物体(自由悬挂用竖直 mu=0 轨道表达;free 物体编译期拒绝)。
 *   绳两侧为直线段,各指向本侧滑轮点;端点物体所在链的每段必须与滑轮共线
 *   (编译期校验),因此速率系数恒为 ±1:
 *     c_i = ê_i·t̂_i,ê_i = (pulley_i − pos_i)/ℓ_i(由物体指向滑轮的单位矢量)
 *     c_i = +1 ⟺ +s 方向指向滑轮 ⟺ 侧绳长 ℓ_i 随 s_i 增大而减小:dℓ_i/ds_i = −c_i。
 *   (简报公式 c = −(pulley−pos)·t̂/ℓ 的负号与其自身语义 dℓ/ds = −c 矛盾,
 *    按语义取 c = +(pulley−pos)·t̂/ℓ。)
 *
 * 绷紧约束:ℓ_a + ℓ_b = L ⇒ c_a·v_a + c_b·v_b = 0 ⇒ c_a·a_a + c_b·a_b = 0。
 * 张力 T ≥ 0 拉物体向滑轮:物体 i 切向受力 += c_i·T。每步线性组(未知量 [a_a, a_b, T]):
 *   m_a·a_a − c_a·T = F_a_ext
 *   m_b·a_b − c_b·T = F_b_ext
 *   c_a·a_a + c_b·a_b = 0
 * F_ext = 除张力外的切向力(m·gravityDrive + 弹簧切向力;链段 mu 必须全 0 → 无摩擦项)。
 * 张力是约束力:净功率 T·(c_a·v_a + c_b·v_b) = 0,不进能量账。
 *
 * 体制(不加新 mode,用体制变量 regime:ropeSlack:<id> ∈ {0 绷紧, 1 松弛}):
 *   紧→松:T 由正穿负(绳需推才行 = 不可能)→ 置松弛,rec:ropeSlack:<id>。
 *   松→紧:ℓ_a+ℓ_b 增大穿越 L → 绷紧冲量(完全非弹性):J = −(c_a·v_a+c_b·v_b)/(c_a²/m_a+c_b²/m_b),
 *   v_i' = v_i + c_i·J/m_i(满足约束);动能损失入 aux 槽 heat:ropeSnap,
 *   rec:ropeSnap:<id> = [t, v_a, v_b, v_a', v_b', heat, J]。
 *   两探针在 apply 后均由「对侧体制守卫返回非零常数」防重触,无需吸附。
 *
 * 已知限制:绳端物体脱链(链端飞出)后绳不再作用(探针/rhs 均按双方 slide 守卫);
 * 圆弧/传送带段、mu>0 段编译期拒绝;comoving/stick 与绳绷紧不同时出现(mu=0 不会进入)。
 */
import { type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { BasicSimState, type EventProbe, type Vec2 } from './types';
/** 绷紧冲量耗热 aux 槽键(能量账以 heatRopeSnap 条目入账) */
export declare const HEAT_ROPE_SNAP = "heat:ropeSnap";
export interface RopeCtx {
    id: string;
    a: string;
    b: string;
    pulleyA: Vec2;
    pulleyB: Vec2;
    L: number;
    /** 速率系数 c_a / c_b = ±1(+s 指向滑轮为正;dℓ_i/ds_i = −c_i) */
    ca: number;
    cb: number;
    /** 体制变量键:regime:ropeSlack:<id> ∈ {0 绷紧, 1 松弛} */
    slackKey: string;
}
/** 查找物体所属的绳(无则 null) */
export declare function ropeOf(ctx: Ctx, id: string): RopeCtx | null;
/** 编译期绳分类与校验(端点非木板、链上、全链光滑直线段且与滑轮共线、初始绳长/速度约束) */
export declare function classifyRopes(dsl: SceneDSL, inits: MobileInit[]): RopeCtx[];
/**
 * 绷紧绳的每步线性组(未知量 [a_a, a_b, T]),供 rhs 与测试共用:
 *   m_a·a_a − c_a·T = F_a_ext
 *   m_b·a_b − c_b·T = F_b_ext
 *   c_a·a_a + c_b·a_b = 0
 */
export declare function ropeSystem(ctx: Ctx, r: RopeCtx, st: BasicSimState): {
    A: number[][];
    b: number[];
};
/** 求解绷紧绳:加速度与张力 */
export declare function solveRope(ctx: Ctx, r: RopeCtx, st: BasicSimState): {
    aa: number;
    ab: number;
    T: number;
};
/**
 * 绷紧绳 slide 体制的 rhs(由 compile/rhs.ts 分派):约束加速度 + 张力。
 * 只在处理 a 侧物体时写两物体槽位(b 侧分派到时为空操作),模式照 chainLockRhs。
 */
export declare function ropeSlideRhs(ctx: Ctx, r: RopeCtx, st: BasicSimState, out: number[], callerId: string): void;
/** 初始体制:true = 松弛启动(初始 ℓ 和小于 L,或绷紧位形下 T(0) < 0 无法绷紧) */
export declare function ropeSlack0(ctx: Ctx, r: RopeCtx, st: BasicSimState): boolean;
/** 绳事件探针(紧→松 / 松→紧绷紧冲量;追加在弹簧探针之后) */
export declare function ropeProbes(ctx: Ctx): EventProbe<BasicSimState>[];
//# sourceMappingURL=rope.d.ts.map