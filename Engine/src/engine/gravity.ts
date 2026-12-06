/**
 * 万有引力与航天(调研报告 §3.2 P1):中心力场、双星/多体、变轨冲量。
 *
 * 适用范围(限制):只对 flight 体制的自由物体生效——链上/摆/lockFlight 体制不加引力
 * (摆/链约束未建模引力耦合);与 objects[i].gravity(均匀重力开关)相互独立,
 * 行星运动场景物体通常设 gravity: false。
 *
 *   中心力场:a_i += −G·M·(p_i−c)/|p_i−c|³;势能条目 gravPotential:<centerId> = Σ −G·M·m/r
 *     (只对当前 flight 的物体求和,与力的作用范围一致;落地结算会破坏该账目——
 *     引力场景请把 env.ground 设到轨道永远触及不到的高度)。
 *   双星/多体(pairwise):自由初始化物体两两相吸,a_i += −G·m_j·(p_i−p_j)/r³;
 *     势能条目 gravPotential:pair = Σ_{i<j} −G·m_i·m_j/r_ij(双方均 flight 时计入)。
 *   变轨冲量(kicks):g = t − t_kick(direction +1),apply:vel += dv,
 *     ΔKE 入 aux 槽 work:kick(能量账以 −W 入账,同 work:field 模式),
 *     rec:kick:<obj> = [t, vx, vy, vx', vy']。防重触靠 fired 体制标志(落点在穿越前侧,
 *     「时间单调」挡不住续积轮次重触,见 kickProbes 注释)。
 *
 * 奇点防护:r < 1e-9 时跳过引力项(不处理中心碰撞/穿透,仅防 NaN)。
 * 已知限制:kick 只作用于 flight 体制(其余体制静默跳过);t = 0 的 kick 因
 * 「步首 g=0 不候选」规则永不到达,编译期拒绝(请并入初速度)。
 */
import { rec, type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { BasicSimState, type EventProbe, type Vec2 } from './types';

/** 变轨冲量做功 aux 槽键(能量账以 kickWork = −W 条目入账) */
export const WORK_KICK = 'work:kick';

export interface GravityCenter {
  id: string;
  pos: Vec2;
  M: number;
}

export interface GravityCtx {
  G: number;
  centers: GravityCenter[];
  pairwise: boolean;
  /** 参与 pairwise 的物体 id(自由初始化物体) */
  pairIds: string[];
  /** 自适应步长参考角速度(圆轨道 ω = √(G·M/r³),r 取初始最近距离) */
  omegaRef: number;
}

export interface KickCtx {
  objId: string;
  t: number;
  dv: Vec2;
}

/** 编译期引力表 + 参考角速度 */
export function classifyGravity(dsl: SceneDSL, inits: MobileInit[]): GravityCtx | null {
  const gd = dsl.gravity;
  if (!gd) return null;
  const centers: GravityCenter[] = (gd.centers ?? []).map((c) => ({
    id: c.id!,
    pos: [c.pos[0], c.pos[1]],
    M: c.M,
  }));
  const G = gd.G ?? 1;
  const pairwise = gd.pairwise === true;
  const pairIds = pairwise ? inits.filter((i) => i.free).map((i) => i.mc.id) : [];

  // 参考角速度:中心场取各中心到自由物体的最近初始距离;pairwise 取最近物距
  let omega2 = 0;
  const frees = inits.filter((i) => i.free);
  for (const c of centers) {
    for (const i of frees) {
      const r = Math.hypot(i.freePos![0] - c.pos[0], i.freePos![1] - c.pos[1]);
      if (r > 1e-12) omega2 = Math.max(omega2, (G * c.M) / (r * r * r));
    }
  }
  for (let i = 0; i < pairIds.length; i++) {
    for (let j = i + 1; j < pairIds.length; j++) {
      const a = inits.find((x) => x.mc.id === pairIds[i])!;
      const b = inits.find((x) => x.mc.id === pairIds[j])!;
      const d = Math.hypot(a.freePos![0] - b.freePos![0], a.freePos![1] - b.freePos![1]);
      if (d > 1e-12) omega2 = Math.max(omega2, (G * (a.mc.m + b.mc.m)) / (d * d * d));
    }
  }
  return { G, centers, pairwise, pairIds, omegaRef: Math.sqrt(omega2) };
}

/** 编译期变轨冲量表(按时刻排序,确定性) */
export function classifyKicks(dsl: SceneDSL, inits: MobileInit[]): KickCtx[] {
  const byId = new Map(inits.map((i) => [i.mc.id, i]));
  const out: KickCtx[] = [];
  for (const k of dsl.kicks ?? []) {
    if (!byId.has(k.obj)) {
      throw new Error(`场景校验失败:kicks 中冲量 obj「${k.obj}」是木板,变轨冲量只作用于非木板运动物体`);
    }
    if (k.t < 1e-9) {
      throw new Error(`场景校验失败:kick「${k.obj}」时刻 t = ${k.t} 无效:t = 0 的冲量因事件语义永不到达,请直接并入初速度`);
    }
    out.push({ objId: k.obj, t: k.t, dv: [k.dv[0], k.dv[1]] });
  }
  out.sort((x, y) => x.t - y.t || (x.objId < y.objId ? -1 : x.objId > y.objId ? 1 : 0));
  return out;
}

/** flight 体制附加引力加速度(中心场 + pairwise;r < 1e-9 奇点跳过) */
export function gravityAccel(ctx: Ctx, objId: string, st: BasicSimState): Vec2 {
  const gr = ctx.gravity;
  if (!gr) return [0, 0];
  const b = st.objects.get(objId)!;
  let ax = 0;
  let ay = 0;
  for (const c of gr.centers) {
    const dx = b.pos[0] - c.pos[0];
    const dy = b.pos[1] - c.pos[1];
    const r2 = dx * dx + dy * dy;
    const r = Math.sqrt(r2);
    if (r < 1e-9) continue;
    const s = (-gr.G * c.M) / (r2 * r);
    ax += s * dx;
    ay += s * dy;
  }
  for (const otherId of gr.pairIds) {
    if (otherId === objId) continue;
    const o = st.objects.get(otherId)!;
    const dx = b.pos[0] - o.pos[0];
    const dy = b.pos[1] - o.pos[1];
    const r2 = dx * dx + dy * dy;
    const r = Math.sqrt(r2);
    if (r < 1e-9) continue;
    const s = (-gr.G * o.m) / (r2 * r);
    ax += s * dx;
    ay += s * dy;
  }
  return [ax, ay];
}

/** 引力势能条目(位置函数,直接入账;作用范围与力一致:仅当前 flight 物体) */
export function gravityPotentialTerms(ctx: Ctx, st: BasicSimState): Record<string, number> {
  const out: Record<string, number> = {};
  const gr = ctx.gravity;
  if (!gr) return out;
  for (const c of gr.centers) {
    let sum = 0;
    for (const mc of ctx.mobiles) {
      const b = st.objects.get(mc.id)!;
      if (b.mode !== 'flight') continue;
      const r = Math.hypot(b.pos[0] - c.pos[0], b.pos[1] - c.pos[1]);
      if (r < 1e-9) continue;
      sum += (-gr.G * c.M * mc.m) / r;
    }
    out[`gravPotential:${c.id}`] = sum;
  }
  if (gr.pairwise) {
    let sum = 0;
    for (let i = 0; i < gr.pairIds.length; i++) {
      for (let j = i + 1; j < gr.pairIds.length; j++) {
        const bi = st.objects.get(gr.pairIds[i])!;
        const bj = st.objects.get(gr.pairIds[j])!;
        if (bi.mode !== 'flight' || bj.mode !== 'flight') continue;
        const r = Math.hypot(bi.pos[0] - bj.pos[0], bi.pos[1] - bj.pos[1]);
        if (r < 1e-9) continue;
        sum += (-gr.G * bi.m * bj.m) / r;
      }
    }
    out['gravPotential:pair'] = sum;
  }
  return out;
}

/** 变轨冲量探针:g = t − t_kick(direction +1)。
 *  防重触:二分落点在 t_kick 前侧 ≤1e-9 s,「时间单调」挡不住续积轮次对同一穿越的
 *  重复触发(会重复施加 dv 直至齐诺报错)——apply 消费后置 fired 体制标志,
 *  g 恒为正常数(同绳探针的体制守卫模式);非 flight 体制的 kick 被丢弃但仍消费。 */
export function kickProbes(ctx: Ctx): EventProbe<BasicSimState>[] {
  return ctx.kicks.map((k, i) => {
    const firedKey = `regime:kickFired:${k.objId}:${i}`;
    return {
      id: `kick:${k.objId}:${i}`,
      direction: 1 as const,
      g: (st) => (st.extra.has(firedKey) ? 1 : st.t - k.t),
      apply: (st) => {
        st.extra.set(firedKey, [1]);
        const b = st.objects.get(k.objId)!;
        if (b.mode !== 'flight') return; // 限制:冲量只作用于 flight 体制
        const vx = b.vel[0];
        const vy = b.vel[1];
        b.vel = [vx + k.dv[0], vy + k.dv[1]];
        const dke = 0.5 * b.m * (b.vel[0] * b.vel[0] + b.vel[1] * b.vel[1] - vx * vx - vy * vy);
        st.extra.set(WORK_KICK, [st.extra.get(WORK_KICK)![0] + dke]);
        rec(st, `rec:kick:${k.objId}`, st.t, vx, vy, b.vel[0], b.vel[1]);
      },
    };
  });
}
