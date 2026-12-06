/**
 * 一维碰撞(调研报告 §3.3 P0 / 设计文档 §5「碰撞」):解析冲量公式,不用数值积分。
 *
 * 碰撞对(kind):
 *   chain  — 同一轨道链上的两滑块(slide/stick 体制);g = q_前 − q_后;
 *   flight — 两自由粒子,沿初始连线方向 d̂ 的一维正碰;g = (p_前 − p_后)·d̂。
 *   垂直于 d̂ 的速度分量不受影响(弹性/一般 e);e=0 完全非弹性时粘连为组合体
 *   (lockSlide / lockFlight 体制,共同加速度 = ΣF/Σm,垂直分量耗散进 heat:collision)。
 *
 * 解析公式(恢复系数 e):v₁' = (m₁u₁ + m₂u₂ + m₂e(u₂−u₁)) / (m₁+m₂),v₂' 同理;
 * e=1 退化为弹性碰撞经典公式。动能损失进 aux 槽 heat:collision(能量账闭合)。
 *
 * 自动配对:同一条链上未显式声明的滑块对自动建碰撞探针(e=1);
 * 自由粒子碰撞须显式声明(collision 线由初始连线决定)。
 *
 * 已知限制:混合体制(一方已脱链/脱轨)不响应碰撞;comoving 体制内不响应;
 * lockSlide 在圆弧段上的正压力按当前位置逐段计算(直线段精确)。
 */
import type { SceneDSL } from './dsl';
import { type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import { BasicSimState, type EventProbe, type Vec2 } from './types';
/** 碰撞耗热 aux 槽键(能量账以 heatCollision 条目入账) */
export declare const HEAT_COLLISION = "heat:collision";
export interface CollisionCtx {
    /** 位置在后者 id */
    behind: string;
    /** 位置在前者 id */
    ahead: string;
    /** 恢复系数 ∈ [0,1] */
    e: number;
    kind: 'chain' | 'flight';
    /** flight:碰撞线单位方向(behind → ahead) */
    dir: Vec2;
    /** 排序后的配对键(记录/体制变量命名用) */
    key: string;
}
/** 一维碰撞解析冲量:v₁' = (m₁u₁ + m₂u₂ + m₂e(u₂−u₁))/(m₁+m₂) */
export declare function impulse1D(m1: number, u1: number, m2: number, u2: number, e: number): [number, number];
/** 编译期碰撞对分类与校验(+同链未声明对的自动配对,e=1) */
export declare function classifyCollisions(dsl: SceneDSL, inits: MobileInit[]): CollisionCtx[];
export declare function lockSigmaKey(c: CollisionCtx): string;
/** 组合体公共加速度由 chainLockRhs 内联计算(f1+f2)/(m1+m2)。 */
/**
 * lockSlide 体制的 rhs(由 compile/rhs.ts 分派):组合体公共加速度。
 * 只在处理 behind 物体时写两物体槽位(ahead 物体分派到时为空操作)。
 */
export declare function chainLockRhs(ctx: Ctx, c: CollisionCtx, st: BasicSimState, out: number[], callerId: string): void;
/** lockFlight 体制的 rhs(逐物体独立计算,组合体公共加速度相同) */
export declare function flightLockRhs(ctx: Ctx, c: CollisionCtx, st: BasicSimState, out: number[], callerId: string): void;
/** 查找物体所属的碰撞对(locked 体制处理用) */
export declare function lockPairOf(ctx: Ctx, id: string): CollisionCtx | null;
/** 碰撞事件探针(追加在逐物体探针之后) */
export declare function collisionProbes(ctx: Ctx): EventProbe<BasicSimState>[];
//# sourceMappingURL=collision.d.ts.map