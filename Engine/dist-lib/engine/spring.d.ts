/**
 * 弹簧与简谐运动(调研报告 §3.2 P0 / 设计文档 §5「弹簧」)。
 *
 * 力模型:两端点位形 Δx = p_a − p_b(或 p_a − anchor),len = |Δx|,stretch = len − L0;
 * a 受力 F_a = −k·stretch·Δx̂(拉为正,即 stretch>0 时把 a 拉向 b),b 受反作用力。
 * oneWay 截断:pullOnly 仅 stretch>0 有力(只能拉),pushOnly 仅 stretch<0 有力(只能推,
 * 类碰撞);力在 stretch = 0 处连续(导数折点 kink 由事件切步,见 kinkProbe)。
 *
 * 端点位置/速度统一读 BodyState.pos/vel:链上体制由 derive 维护(= 流形位置/切向速度),
 * flight/lockFlight 即向量槽位本身——几何量对体制无感。
 *
 * 力接入(rhs/碰撞组合体):
 *   flight / lockFlight:加速度 += F/m(逐分量,lockFlight 经 freeAccel 进公共加速度);
 *   slide:ü += (F·t̂)/m;lockSlide:切向力累加进 lockForces 的 F_i;
 *   comoving 速率锁定带速、stick 冻结、stack 系:弹簧力不进入 rhs(见文件尾限制)。
 *
 * 防重触(事件引擎:落点在穿越前侧、步首 g=0 不候选):
 *   kink 探针    — 位置吸附:把 len 推过折点 η = |v_rel|·2e-9 + 1e-12(新侧),盖过二分
 *                  定位残差 |v_rel|·1e-9;否则续积轮次会反复触发同一穿越(齐诺)。
 *                  折点处力为 0,位移扰动对能量账为二阶小量。端点均不可吸附时
 *                  (stack/done/退化切向夹角)退化为偏置兜底:g = stretch − offset,
 *                  apply 令 offset := 落点 stretch,步首 g 恰为 0 而跳过。
 *   extremum 探针 — v_rel 是速度空间量,位置吸附改变不了 g,速度扰动又会污染能量审计
 *                  (最大压缩点共速 v≠0,单侧冲量 ΔKE = m·v·δv 是一阶量);改用偏置:
 *                  g = sepRate − offset(sepRate = (v_a−v_b)·Δx,未归一化以便在
 *                  len = 0 尖点处保持光滑),apply 令 offset := 落点 sepRate,
 *                  步首 g≡0 跳过。偏置为 ~1e-9 小量,后续过零时刻偏移同量级,可忽略。
 *
 * 已知限制:弹簧力的法向分量不进支持力/脱离判据(圆弧段 + 弹簧 + 摩擦/脱离的组合);
 * 初始体制与静摩擦保持判定(prepareMobiles/stop 探针)不含弹簧力(μ>0 且弹簧驱动
 * 反向的场景);stack 体制物体不受弹簧力。
 */
import { type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { BasicSimState, type EventProbe, type Vec2 } from './types';
export interface SpringCtx {
    id: string;
    /** 端点 a:物体 id */
    a: string;
    /** 端点 b:物体 id;anchor 弹簧为 null */
    bId: string | null;
    /** 固定锚点;双物体弹簧为 null */
    anchor: Vec2 | null;
    k: number;
    L0: number;
    oneWay?: 'pushOnly' | 'pullOnly';
}
/** 编译期弹簧分类与校验(端点须为非木板运动物体;DSL 层已保证 id 存在且 b/anchor 二选一) */
export declare function classifySprings(dsl: SceneDSL, inits: MobileInit[]): SpringCtx[];
/** 弹簧对 objId 的合力(不参与则为 [0,0]);len = 0 退化(方向未定义)时为零力 */
export declare function springForceOn(ctx: Ctx, objId: string, st: BasicSimState): Vec2;
/** 自由体制(flight/lockFlight)的弹簧加速度:F/m 逐分量 */
export declare function springAccel(ctx: Ctx, objId: string, st: BasicSimState): Vec2;
/** 链上体制(slide/lockSlide)的弹簧切向力:F·t̂(t̂ 取物体当前流形位置切向) */
export declare function springTangentForce(ctx: Ctx, objId: string, st: BasicSimState): number;
/** 单弹簧弹性势能 ½k·effStretch²(oneWay 无力区为 0,与实际力状态一致) */
export declare function springPotential(sp: SpringCtx, st: BasicSimState): number;
/** 弹簧事件探针(oneWay 折点切步 + 极值考点;追加在碰撞探针之后) */
export declare function springProbes(ctx: Ctx): EventProbe<BasicSimState>[];
//# sourceMappingURL=spring.d.ts.map