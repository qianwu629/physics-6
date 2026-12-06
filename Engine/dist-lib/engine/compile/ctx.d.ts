/**
 * 编译产物共享上下文:rhs / probes / energy / derive / init 各模块共用。
 * 后续物理模块(弹簧/绳/碰撞/导轨……)在此追加各自的编译期表。
 */
import type { Chain } from '../chain';
import type { CircuitCtx } from '../circuit';
import type { CollisionCtx } from '../collision';
import type { Field } from '../fields';
import type { GravityCtx, KickCtx } from '../gravity';
import type { PendulumCtx } from '../pendulum';
import type { RopeCtx } from '../rope';
import type { SpringCtx } from '../spring';
import type { StackParams } from '../stack';
import type { BasicSimState } from '../types';
import type { Layout } from './layout';
/** 事件落点记录(写进 state.extra,随 clone 传播;只由 apply 追加,rhs 不碰) */
export declare function rec(s: BasicSimState, key: string, ...vals: number[]): void;
/** 木板(板块耦合)编译期信息 */
export interface BoardInfo {
    id: string;
    m: number;
    /** 板左端初始 x */
    x0: number;
    /** 板面高度 */
    y: number;
    length: number;
    muTop: number;
    muGround: number;
}
/** 运动物体编译期信息(每物体一条链;空链 = 纯自由粒子) */
export interface MobileCtx {
    id: string;
    m: number;
    /** 电荷 (C),缺省 0 */
    q: number;
    /** 是否受重力(题面「不计重力」→ false) */
    hasGravity: boolean;
    /** 该物体初始化所在的轨道链;自由初始化为空链 */
    chain: Chain;
    /** 该物体的摩擦方向体制变量键(regime:sigma:<id>) */
    sigmaKey: string;
}
/** 板块耦合编译期信息(stack 暂不泛化:全场景至多一组) */
export interface BoardCtx {
    info: BoardInfo;
    params: StackParams;
    /** 允许进入板块体制的滑块 id(couplings[0].top) */
    topId: string;
}
export interface Ctx {
    g: number;
    ground: number;
    layout: Layout;
    /** 运动物体表(dsl.init 顺序 = objects Map 插入序 = 确定性枚举序) */
    mobiles: MobileCtx[];
    fields: Field[];
    board: BoardCtx | null;
    /** 碰撞对(无碰撞场景为空数组) */
    collisions: CollisionCtx[];
    /** 弹簧表(无弹簧场景为空数组) */
    springs: SpringCtx[];
    /** 轻绳表(无绳场景为空数组) */
    ropes: RopeCtx[];
    /** 摆表(无摆场景为空数组) */
    pendulums: PendulumCtx[];
    /** 万有引力(无引力节为 null) */
    gravity: GravityCtx | null;
    /** 变轨冲量表(无冲量场景为空数组) */
    kicks: KickCtx[];
    /** 导轨电路表(无 rails 段场景为空数组) */
    circuits: CircuitCtx[];
}
/** 物体的摩擦方向体制变量(σ)键名 */
export declare function sigmaKeyOf(objId: string): string;
/** 板块体制的摩擦方向体制变量键(stack 单例,沿用旧键名) */
export declare const KEY_STACK_SIGMA = "regime:stackSigma";
//# sourceMappingURL=ctx.d.ts.map