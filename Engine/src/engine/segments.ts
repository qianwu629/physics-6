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
export function makeLine(id: string, from: Vec2, to: Vec2, mu: number, belt = 0): Segment {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) throw new Error(`结构 ${id}:起点与终点重合`);
  const t: Vec2 = [dx / length, dy / length];
  const n: Vec2 = [-t[1], t[0]]; // 左旋 90° = 骑行侧
  return {
    id,
    kind: 'track',
    length,
    mu,
    belt,
    arcMode: 'pipe',
    radius: 0,
    a0: 0,
    a1: 0,
    B: 0,
    L: 0,
    R: 0,
    C: 0,
    nativeKin: (s) => ({
      pos: [from[0] + t[0] * s, from[1] + t[1] * s],
      tangent: [t[0], t[1]],
      normal: [n[0], n[1]],
    }),
    endpoints: [from, to],
  };
}

/** 传送带段(带速可正可负;0 等同普通直轨) */
export function makeConveyor(id: string, from: Vec2, to: Vec2, mu: number, belt: number): Segment {
  const seg = makeLine(id, from, to, mu, belt);
  return { ...seg, kind: 'conveyor' };
}

/** 电磁导轨段(直轨 + 垂直纸面匀强磁场 B;杆切割磁感线,单回路 KVL 见 circuit.ts) */
export function makeRails(
  id: string,
  from: Vec2,
  to: Vec2,
  mu: number,
  B: number,
  L: number,
  R: number,
  C: number,
): Segment {
  const seg = makeLine(id, from, to, mu, 0);
  return { ...seg, kind: 'rails', B, L, R, C };
}

/**
 * 圆弧段:圆心 center、半径 r,从角 a0 到角 a1(弧度,沿圆周三棱方向可正可负)。
 * 遍历方向 = a0 → a1;ds = r·|dθ|。
 */
export function makeArc(
  id: string,
  center: Vec2,
  r: number,
  a0: number,
  a1: number,
  mu: number,
  mode: ArcMode,
): Segment {
  if (!(r > 0)) throw new Error(`结构 ${id}:圆弧半径必须为正`);
  const sweep = a1 - a0;
  if (sweep === 0) throw new Error(`结构 ${id}:圆弧起止角相同`);
  const dir = Math.sign(sweep); // 遍历方向(+1 逆时针 / -1 顺时针)
  const length = r * Math.abs(sweep);
  const pt = (theta: number): Vec2 => [center[0] + r * Math.cos(theta), center[1] + r * Math.sin(theta)];
  return {
    id,
    kind: 'arc',
    length,
    mu,
    belt: 0,
    arcMode: mode,
    radius: r,
    a0,
    a1,
    B: 0,
    L: 0,
    R: 0,
    C: 0,
    nativeKin: (s) => {
      const theta = a0 + (dir * s) / r;
      const c = Math.cos(theta);
      const si = Math.sin(theta);
      return {
        pos: [center[0] + r * c, center[1] + r * si],
        tangent: [-dir * si, dir * c],
        normal: [-c, -si], // 指向圆心
      };
    },
    endpoints: [pt(a0), pt(a1)],
  };
}
