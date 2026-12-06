/**
 * 光线追踪器(调研报告 §3.5 P1):折射定律 / 全反射 / 光程 / 光路可逆。
 *
 * 算法(每条光线独立,纯函数、确定性):
 *   当前点 p、单位方向 d̂、当前介质 n₁(点所在介质 = 列表中最后一个包含该点的区域,
 *   区域外为空气 n = 1;题目场景通常不重叠)。循环(≤ maxDepth):
 *   1. 求 p 沿 d̂ 与全部介质区边界的最近正向交点(rect 四边 slab 求交 / circle 二次方程;
 *      排除 t ≤ 1e-12 的自交);
 *   2. 无交点:沿 d̂ 延长 maxLength(默认 20 m)终止;
 *   3. 有交点:法向取向指向入射侧(n̂·d̂ < 0);n₂ = 交点另一侧(沿 d̂ 推进 ε 后求值)。
 *      Snell:n₁sinθ₁ = n₂sinθ₂;sinθ₂ > 1(容差 1e-12)→ 全反射(镜面反射公式),
 *      否则折射 d̂' = η·d̂ + (η·cosθ₁ − cosθ₂)·n̂(η = n₁/n₂)。记录界面事件。
 *      交点处沿新方向推进 ε = 1e-9 防自交重复。
 *   全反射在圆/封闭介质内的多次反射由 maxDepth 截断。
 */
import type { FieldRegionDSL } from '../engine/dsl';
import type { Vec2 } from '../engine/types';
import type { InterfaceEvent, Medium, RayResult, RaySpec } from './types';

/** 真空光速 (m/s) */
export const C0 = 299792458;

/** 射线求交容差(排除起点自交) */
const EPS_T = 1e-12;
/** 交点处沿新方向的推进量(防同点重复相交) */
const ADVANCE = 1e-9;

export interface TraceOptions {
  /** 无交点后的延长长度 (m),默认 20 */
  maxLength?: number;
}

/** 点所在介质折射率:列表中最后一个包含该点的区域;都不含为空气 1 */
function indexAt(media: Medium[], p: Vec2): number {
  let n = 1;
  for (const m of media) {
    if (contains(m.region, p)) n = m.n;
  }
  return n;
}

function contains(region: FieldRegionDSL, p: Vec2): boolean {
  if (region.shape === 'rect') {
    const x0 = Math.min(region.x0, region.x1);
    const x1 = Math.max(region.x0, region.x1);
    const y0 = Math.min(region.y0, region.y1);
    const y1 = Math.max(region.y0, region.y1);
    return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
  }
  return Math.hypot(p[0] - region.center[0], p[1] - region.center[1]) <= region.r;
}

interface Hit {
  t: number;
  /** 区域外法向(单位) */
  normal: Vec2;
}

/** 射线 vs 矩形(slab 法):最近正向边界穿越;法向为区域外法向 */
function rayRect(p: Vec2, d: Vec2, r: { x0: number; y0: number; x1: number; y1: number }): Hit | null {
  const x0 = Math.min(r.x0, r.x1);
  const x1 = Math.max(r.x0, r.x1);
  const y0 = Math.min(r.y0, r.y1);
  const y1 = Math.max(r.y0, r.y1);
  let tEnter = -Infinity;
  let nEnter: Vec2 = [0, 0];
  let tExit = Infinity;
  let nExit: Vec2 = [0, 0];
  const axes: Array<[number, number, number, number, Vec2, Vec2]> = [
    // 起点分量, 方向分量, lo, hi, lo 面外法向, hi 面外法向
    [p[0], d[0], x0, x1, [-1, 0], [1, 0]],
    [p[1], d[1], y0, y1, [0, -1], [0, 1]],
  ];
  for (const [pa, da, lo, hi, nLo, nHi] of axes) {
    if (Math.abs(da) < 1e-300) {
      if (pa < lo || pa > hi) return null; // 平行且在 slab 外:永不相交
      continue;
    }
    let t1 = (lo - pa) / da;
    let n1 = nLo;
    let t2 = (hi - pa) / da;
    let n2 = nHi;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      [n1, n2] = [n2, n1];
    }
    if (t1 > tEnter) {
      tEnter = t1;
      nEnter = n1;
    }
    if (t2 < tExit) {
      tExit = t2;
      nExit = n2;
    }
  }
  if (tEnter > tExit) return null;
  if (tEnter > EPS_T) return { t: tEnter, normal: nEnter };
  if (tExit > EPS_T) return { t: tExit, normal: nExit };
  return null;
}

/** 射线 vs 圆:最近正向边界穿越;法向 = 径向外法向 */
function rayCircle(p: Vec2, d: Vec2, c: { center: Vec2; r: number }): Hit | null {
  const ox = p[0] - c.center[0];
  const oy = p[1] - c.center[1];
  const b = d[0] * ox + d[1] * oy;
  const q = ox * ox + oy * oy - c.r * c.r;
  const disc = b * b - q;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [-b - sq, -b + sq]) {
    if (t > EPS_T) {
      return { t, normal: [(ox + d[0] * t) / c.r, (oy + d[1] * t) / c.r] };
    }
  }
  return null;
}

/** 追踪单条光线 */
export function traceRay(media: Medium[], ray: RaySpec, maxLength: number): RayResult {
  const points: Vec2[] = [[ray.from[0], ray.from[1]]];
  const events: InterfaceEvent[] = [];
  let p: Vec2 = [ray.from[0], ray.from[1]];
  let d: Vec2 = [Math.cos(ray.angle), Math.sin(ray.angle)];
  let n1 = indexAt(media, p);
  let opticalPath = 0;
  const maxDepth = ray.maxDepth ?? 20;
  /** 最后一个记录点(折线顶点);末端延长从该点起算恰好 maxLength */
  let lastPt: Vec2 = p;

  for (let depth = 0; depth < maxDepth; depth++) {
    // 1. 全部介质边界的最近正向交点
    let best: (Hit & { medium: Medium }) | null = null;
    for (const m of media) {
      const hit = m.region.shape === 'rect' ? rayRect(p, d, m.region) : rayCircle(p, d, m.region);
      if (hit && (!best || hit.t < best.t)) best = { ...hit, medium: m };
    }
    // 2. 无交点:延长终止
    if (!best) {
      const pEnd: Vec2 = [lastPt[0] + d[0] * maxLength, lastPt[1] + d[1] * maxLength];
      opticalPath += n1 * Math.hypot(pEnd[0] - p[0], pEnd[1] - p[1]);
      points.push(pEnd);
      break;
    }
    // 3. 界面事件
    const q: Vec2 = [p[0] + d[0] * best.t, p[1] + d[1] * best.t];
    opticalPath += n1 * best.t;
    // 法向取向指向入射侧(与 d̂ 成钝角)
    let n: Vec2 = best.normal[0] * d[0] + best.normal[1] * d[1] > 0 ? [-best.normal[0], -best.normal[1]] : [best.normal[0], best.normal[1]];
    const cosI = -(d[0] * n[0] + d[1] * n[1]); // > 0
    const angleIn = Math.acos(Math.min(1, Math.max(-1, cosI)));
    const n2 = indexAt(media, [q[0] + d[0] * ADVANCE, q[1] + d[1] * ADVANCE]);
    const eta = n1 / n2;
    const sinT = eta * Math.sin(angleIn);
    let dNext: Vec2;
    let kind: 'refract' | 'tir';
    let angleOut: number;
    if (sinT > 1 + 1e-12) {
      // 全反射:d̂' = d̂ − 2(d̂·n̂)n̂
      kind = 'tir';
      angleOut = angleIn;
      const dot = d[0] * n[0] + d[1] * n[1];
      dNext = [d[0] - 2 * dot * n[0], d[1] - 2 * dot * n[1]];
    } else {
      // 折射(临界角 sinT = 1 → θ₂ = 90° 掠射,归入折射)
      kind = 'refract';
      const sinTc = Math.min(sinT, 1);
      angleOut = Math.asin(sinTc);
      const cosT = Math.sqrt(1 - sinTc * sinTc);
      const coef = eta * cosI - cosT;
      dNext = [eta * d[0] + coef * n[0], eta * d[1] + coef * n[1]];
    }
    const len = Math.hypot(dNext[0], dNext[1]);
    dNext = [dNext[0] / len, dNext[1] / len];
    events.push({ point: q, normal: n, angleIn, angleOut, kind, n1, n2 });
    points.push(q);
    lastPt = q;
    // 推进 ε 防自交;n₁ 更新为落点所在介质(全反射留在原介质);
    // 推进小段计入光程(下一段的 t 从推进后点起算,自动短 ε)
    p = [q[0] + dNext[0] * ADVANCE, q[1] + dNext[1] * ADVANCE];
    d = dNext;
    n1 = indexAt(media, p);
    opticalPath += n1 * ADVANCE;
  }
  // 达到 maxDepth 仍未自然终止:沿当前方向从最后记录点延长 maxLength 收尾
  if (events.length === maxDepth) {
    const pEnd: Vec2 = [lastPt[0] + d[0] * maxLength, lastPt[1] + d[1] * maxLength];
    opticalPath += n1 * Math.hypot(pEnd[0] - p[0], pEnd[1] - p[1]);
    points.push(pEnd);
  }
  return { points, events, opticalPath, time: opticalPath / C0 };
}

/** 追踪一组光线(纯函数、确定性;输入与 DSL 的 optics 节同形) */
export function traceOptics(
  input: { media?: Medium[]; rays?: RaySpec[] },
  opts: TraceOptions = {},
): RayResult[] {
  const media = input.media ?? [];
  const rays = input.rays ?? [];
  const maxLength = opts.maxLength ?? 20;
  return rays.map((r) => traceRay(media, r, maxLength));
}
