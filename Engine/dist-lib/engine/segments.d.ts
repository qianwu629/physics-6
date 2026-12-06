/**
 * 线段/圆弧段运动学(设计文档 §2.2 广义坐标框架)。
 * 每段提供自己的运动学框架:局部弧长 s → 位置/切向/法向。
 *
 * 法向约定:
 *   圆弧 — 指向圆心(向心方向 n̂_c);
 *   直线 — 骑行侧法向(t̂ 左旋 90°,即「物体骑在哪一侧」)。
 * 法向是几何属性,不随遍历方向翻转;切向随遍历方向翻转(见 chain.ts 的 flip)。
 */
import type { Vec2 } from './types';
export interface Kinem {
    pos: Vec2;
    /** 单位切向(沿局部坐标增大方向) */
    tangent: Vec2;
    /** 单位法向(圆弧指向圆心;直线指向骑行侧) */
    normal: Vec2;
}
export type ArcMode = 'pipe' | 'inner' | 'outer';
export interface Segment {
    readonly id: string;
    readonly kind: 'track' | 'conveyor' | 'arc' | 'rails';
    /** 弧长 (m) */
    readonly length: number;
    /** 摩擦系数(高中题静/动统一 μ) */
    readonly mu: number;
    /** 传送带带速(沿 +t̂ 方向,带符号);非传送带为 0 */
    readonly belt: number;
    /** 圆弧约束模式(仅 kind='arc' 有意义) */
    readonly arcMode: ArcMode;
    /** 圆弧半径(仅 kind='arc' 有意义) */
    readonly radius: number;
    /** 圆弧起止角(弧度,仅 kind='arc' 有意义) */
    readonly a0: number;
    readonly a1: number;
    /** 导轨匀强磁场(垂直纸面,仅 kind='rails' 有意义) */
    readonly B: number;
    /** 导轨间距 = 杆切割长度 (m,仅 kind='rails') */
    readonly L: number;
    /** 回路电阻 (Ω,仅 kind='rails';0 = 纯电容代数环) */
    readonly R: number;
    /** 回路电容 (F,仅 kind='rails';0 = 无电容) */
    readonly C: number;
    /** 原生参数化下的运动学,s ∈ [0, length] */
    nativeKin(s: number): Kinem;
    /** 原生方向的两个端点 [起点, 终点] */
    readonly endpoints: readonly [Vec2, Vec2];
}
/** 直轨/斜面/传送带段 */
export declare function makeLine(id: string, from: Vec2, to: Vec2, mu: number, belt?: number): Segment;
/** 传送带段(带速可正可负;0 等同普通直轨) */
export declare function makeConveyor(id: string, from: Vec2, to: Vec2, mu: number, belt: number): Segment;
/** 电磁导轨段(直轨 + 垂直纸面匀强磁场 B;杆切割磁感线,单回路 KVL 见 circuit.ts) */
export declare function makeRails(id: string, from: Vec2, to: Vec2, mu: number, B: number, L: number, R: number, C: number): Segment;
/**
 * 圆弧段:圆心 center、半径 r,从角 a0 到角 a1(弧度,沿圆周三棱方向可正可负)。
 * 遍历方向 = a0 → a1;ds = r·|dθ|。
 */
export declare function makeArc(id: string, center: Vec2, r: number, a0: number, a1: number, mu: number, mode: ArcMode): Segment;
//# sourceMappingURL=segments.d.ts.map