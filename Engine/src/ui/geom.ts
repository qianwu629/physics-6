/**
 * 编辑态几何工具:点到结构的投影、端点收集与吸附、圆弧切向延续。
 * 只依赖 DSL 结构定义(与引擎段运动学同公式),不依赖编译产物。
 */
import type { FieldDSL, SceneDSL, StructureDSL } from '../engine/dsl';
import type { Vec2 } from '../engine/types';

export interface NearestHit {
  structId: string;
  /** 结构原生方向的局部弧长 */
  s: number;
  /** 距离 (m) */
  d: number;
  point: Vec2;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 点到线段的最近点 */
function nearestOnLine(p: Vec2, from: Vec2, to: Vec2): NearestHit {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy);
  const t = clamp(((p[0] - from[0]) * dx + (p[1] - from[1]) * dy) / (len * len), 0, 1);
  const point: Vec2 = [from[0] + dx * t, from[1] + dy * t];
  return { structId: '', s: t * len, d: Math.hypot(p[0] - point[0], p[1] - point[1]), point };
}

/** 点到圆弧的最近点(角度夹取到扫掠区间) */
function nearestOnArc(p: Vec2, center: Vec2, r: number, a0: number, a1: number): NearestHit {
  const sweep = a1 - a0;
  const dir = Math.sign(sweep);
  let theta = Math.atan2(p[1] - center[1], p[0] - center[0]);
  // 把 theta 规约到以 a0 起、沿 dir 的区间内(或夹到端点)
  const twoPi = Math.PI * 2;
  let rel = (theta - a0) % twoPi;
  if (rel < 0) rel += twoPi;
  if (dir < 0) rel -= twoPi; // rel 与 sweep 同号区间
  const relClamped = clamp(rel, Math.min(0, sweep), Math.max(0, sweep));
  const thetaC = a0 + relClamped;
  const point: Vec2 = [center[0] + r * Math.cos(thetaC), center[1] + r * Math.sin(thetaC)];
  return {
    structId: '',
    s: Math.abs(relClamped) * r,
    d: Math.hypot(p[0] - point[0], p[1] - point[1]),
    point,
  };
}

export function nearestOnStructure(st: StructureDSL, p: Vec2): NearestHit {
  if (st.type === 'arc') {
    const hit = nearestOnArc(p, st.center, st.r, st.a0 ?? Math.PI, st.a1 ?? 0);
    hit.structId = st.id;
    return hit;
  }
  const hit = nearestOnLine(p, st.from, st.to);
  hit.structId = st.id;
  return hit;
}

/** 全场景中离 p 最近的结构点 */
export function nearestStructure(dsl: SceneDSL, p: Vec2): NearestHit | null {
  let best: NearestHit | null = null;
  for (const st of dsl.structures) {
    const hit = nearestOnStructure(st, p);
    if (!best || hit.d < best.d) best = hit;
  }
  return best;
}

export interface EndpointInfo {
  structId: string;
  /** 0 = 原生起点,1 = 原生终点 */
  end: 0 | 1;
  pos: Vec2;
  /** 从该端点「离开结构继续向前」的单位切向 */
  outward: Vec2;
}

/** 收集全部结构端点及其外延切向(吸附与圆弧延续用) */
export function collectEndpoints(dsl: SceneDSL): EndpointInfo[] {
  const out: EndpointInfo[] = [];
  for (const st of dsl.structures) {
    if (st.type === 'arc') {
      const a0 = st.a0 ?? Math.PI;
      const a1 = st.a1 ?? 0;
      const dir = Math.sign(a1 - a0);
      const p0: Vec2 = [st.center[0] + st.r * Math.cos(a0), st.center[1] + st.r * Math.sin(a0)];
      const p1: Vec2 = [st.center[0] + st.r * Math.cos(a1), st.center[1] + st.r * Math.sin(a1)];
      // 弧 nativeKin: t̂ = dir·(−sinθ, cosθ)
      const t0: Vec2 = [-dir * Math.sin(a0), dir * Math.cos(a0)];
      const t1: Vec2 = [-dir * Math.sin(a1), dir * Math.cos(a1)];
      out.push({ structId: st.id, end: 0, pos: p0, outward: [-t0[0], -t0[1]] });
      out.push({ structId: st.id, end: 1, pos: p1, outward: t1 });
    } else {
      const dx = st.to[0] - st.from[0];
      const dy = st.to[1] - st.from[1];
      const len = Math.hypot(dx, dy);
      const t: Vec2 = [dx / len, dy / len];
      out.push({ structId: st.id, end: 0, pos: st.from, outward: [-t[0], -t[1]] });
      out.push({ structId: st.id, end: 1, pos: st.to, outward: t });
    }
  }
  return out;
}

/** 在端点集合中找吸附点(距离 < tol,单位米) */
export function snapEndpoint(endpoints: EndpointInfo[], p: Vec2, tol: number): EndpointInfo | null {
  let best: EndpointInfo | null = null;
  let bestD = tol;
  for (const ep of endpoints) {
    const d = Math.hypot(ep.pos[0] - p[0], ep.pos[1] - p[1]);
    if (d <= bestD) {
      best = ep;
      bestD = d;
    }
  }
  return best;
}

/**
 * 从端点沿切向延续构造半圆弧 DSL 字段。
 * 圆心在切向左侧(左转);返回 center/r/a0/a1,起点与所接端点重合。
 */
export function arcContinuation(attach: EndpointInfo, r: number, extent: number): { center: Vec2; a0: number; a1: number } {
  const t = attach.outward;
  // 左侧法向
  const n: Vec2 = [-t[1], t[0]];
  const center: Vec2 = [attach.pos[0] + r * n[0], attach.pos[1] + r * n[1]];
  const a0 = Math.atan2(attach.pos[1] - center[1], attach.pos[0] - center[0]);
  return { center, a0, a1: a0 + extent };
}

/** 点是否在场区内(点在区内即命中,供 select 工具选中场区) */
export function pointInField(f: FieldDSL, p: Vec2): boolean {
  const r = f.region;
  if (r.shape === 'rect') {
    const [x0, x1] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
    const [y0, y1] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)];
    return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
  }
  return Math.hypot(p[0] - r.center[0], p[1] - r.center[1]) <= r.r;
}

/** 全场景中含 p 的场区(后画的优先,便于重叠区取上层) */
export function fieldAt(dsl: SceneDSL, p: Vec2): FieldDSL | null {
  const fields = dsl.fields ?? [];
  for (let i = fields.length - 1; i >= 0; i--) {
    if (pointInField(fields[i], p)) return fields[i];
  }
  return null;
}

/** 结构原生运动学(与引擎段同公式):原生弧长 s → 位置/切向;编辑态(编译失败时)展示用 */
export function structureKinematics(st: StructureDSL, s: number): { pos: Vec2; tangent: Vec2 } {
  if (st.type === 'arc') {
    const a0 = st.a0 ?? Math.PI;
    const a1 = st.a1 ?? 0;
    const dir = Math.sign(a1 - a0);
    const theta = a0 + (dir * s) / st.r;
    return {
      pos: [st.center[0] + st.r * Math.cos(theta), st.center[1] + st.r * Math.sin(theta)],
      tangent: [-dir * Math.sin(theta), dir * Math.cos(theta)],
    };
  }
  const dx = st.to[0] - st.from[0];
  const dy = st.to[1] - st.from[1];
  const len = Math.hypot(dx, dy);
  return { pos: [st.from[0] + (dx / len) * s, st.from[1] + (dy / len) * s], tangent: [dx / len, dy / len] };
}

/** 物体在编辑态(无引擎)下的近似位置:自由粒子取 at;链上取 'on' 结构原生弧长处 */
export function objectEditPos(dsl: SceneDSL, objId: string): Vec2 | null {
  const init = dsl.init.find((i) => i.obj === objId);
  if (!init) return null;
  if ('at' in init) return init.at;
  const st = dsl.structures.find((x) => x.id === init.on);
  if (!st) return null;
  return structureKinematics(st, init.s).pos;
}

/** 点到线段的距离与最近点(命中测试弹簧/绳/摆杆线段用) */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 < 1e-300 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}
