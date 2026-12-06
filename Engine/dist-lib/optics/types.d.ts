/**
 * 几何光学子系统公共类型(调研报告 §3.5 P1)。
 * 独立于力学引擎:纯几何计算,不进 Engine 混合动力循环。
 */
import type { FieldRegionDSL } from '../engine/dsl';
import type { Vec2 } from '../engine/types';
/** 光学介质区:区域内的折射率(区域外为空气 n = 1) */
export interface Medium {
    id: string;
    region: FieldRegionDSL;
    /** 折射率,≥ 1 */
    n: number;
}
/** 光线规格 */
export interface RaySpec {
    from: Vec2;
    /** 方向角(弧度,0 = +x,逆时针为正) */
    angle: number;
    /** 界面事件数上限(防全反射环路),默认 20 */
    maxDepth?: number;
}
/** 界面事件:折射或全反射 */
export interface InterfaceEvent {
    /** 入射点 */
    point: Vec2;
    /** 界面法向(取向指向入射侧,即与入射方向成钝角) */
    normal: Vec2;
    /** 入射角(与法向夹角,弧度) */
    angleIn: number;
    /** 折射角(tir 时等于 angleIn) */
    angleOut: number;
    kind: 'refract' | 'tir';
    /** 入射侧 / 出射侧折射率 */
    n1: number;
    n2: number;
}
/** 单条光线的追踪结果 */
export interface RayResult {
    /** 折线顶点:起点、各界面点、末端点 */
    points: Vec2[];
    events: InterfaceEvent[];
    /** 光程 Σ nᵢ·lᵢ (m) */
    opticalPath: number;
    /** 传播时间 opticalPath / c (s) */
    time: number;
}
//# sourceMappingURL=types.d.ts.map