/**
 * 单摆与竖直圆周绳/杆模型(调研报告 §3.1 / 设计文档 §5「摆」)。
 *
 * 模型:摆物体占用其 (q, u) 槽:q = φ(从竖直向下方向起算,逆时针为正,φ=0 最低点),
 * u = ω。位形派生(derive):
 *   pos = pivot + L·(sinφ, −cosφ);t̂ = (cosφ, sinφ);vel = ωL·t̂;structure = pendulum:<id>。
 * 径向方程(e_r = (sinφ, −cosφ) 外法向):T = m·g·cosφ + m·ω²L
 *   (T ≥ 0 绳保持绷紧;kind='rod' 杆可为负 = 推,永不松弛)。
 * rhs:q̇ = ω;ü = −(g/L)·sinφ + a_t/L,a_t = 附加切向加速度(弹簧/场力沿 t̂ 投影,照 flight 模式)。
 * 张力是约束力,净功为零,不进能量账。
 *
 * 事件(体制守卫防重触——apply 改变 mode 或吸附 φ,对侧探针 g 恒为非零常数):
 *   松弛(仅 rope):g = T(st) 纯状态函数,direction −1;apply 转 flight
 *     (pos/vel 已是派生好的当前值,flight 下即槽位本身),rec:pendSlack:<id> = [t, x, y, vx, vy]。
 *   绷紧(仅 rope,flight 中):g = |pos−pivot| − L,direction +1;apply 径向速度湮灭
 *     (完全非弹性):vel = (v·t̂)·t̂,½m·v_r² 入 heat:ropeSnap(复用绳模块槽位),
 *     mode='pendulum',φ/ω 重写进 s/v 槽,rec:pendCatch:<id> = [t, v_r, v_t]。
 *     direction +1 已保证径向外离,apply 不再附加 v·e_r > 0 条件(掠射角下该条件会
 *     阻止跃迁但 g 已穿越 → 续积轮次反复重触直至齐诺报错)。
 *   顶点/底点考点:g = sinφ,双向;cosφ > 0 → rec:pendBottom:<id> = [t, |ωL|, T],
 *     否则 rec:pendTop:<id>。吸附 φ ← nπ + sign(ω)·1e-12(同 arcTop:不吸附则
 *     落点在穿越前侧,续积轮次会反复触发同一穿越 → 齐诺;「光滑穿越无需吸附」不成立)。
 *
 * 初始化(classifyPendulums 在 prepareMobiles 之后跑,改写 MobileInit):
 *   |at−pivot| 在 L±1e-6 内且 |v·e_r| ≤ 1e-6 → 初始 pendulum(φ₀/ω₀ 位形分解);
 *   |at−pivot| < L−1e-6 → 初始 flight(绳松弛,后续可绷紧);
 *   |at−pivot| > L+1e-6 → 报错「初始位置在摆长之外」;
 *   |at−pivot| ≈ L 且 v·e_r > 1e-6(初始即外离)→ 编译期施加绷紧冲量
 *   (½m·v_r² 由 pendulumInitFlush 在 t=0 入 heat:ropeSnap 并记录),否则事件引擎
 *   对 t=0 的既有穿越不敏感(步首 g=0 不候选 + 后续无符号变化,绳会永久失效);
 *   v·e_r < −1e-6(向圆内):rope → flight;rod → 刚性约束双向,同样施加冲量。
 *
 * 已知限制:摆圆最低点低于地面时编译报错「摆圆穿透地面」;摆物体不与轨道链/板块耦合。
 */
import { rec, type Ctx } from './compile/ctx';
import { derive } from './compile/derive';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { HEAT_ROPE_SNAP } from './rope';
import { springAccel } from './spring';
import { BasicSimState, type EventProbe, type Vec2 } from './types';

export interface PendulumCtx {
  id: string;
  objId: string;
  pivot: Vec2;
  L: number;
  /** rope 绳(只拉,可松弛)/ rod 杆(拉压双向,永不松弛) */
  kind: 'rope' | 'rod';
  /** 初始绷紧冲量记录(outward-at-L 初始化;0 = 无) */
  snapHeat0: number;
  snapVr0: number;
  snapVt0: number;
}

/** 查找物体所属的摆(无则 null) */
export function pendulumOf(ctx: Ctx, id: string): PendulumCtx | null {
  for (const p of ctx.pendulums) {
    if (p.objId === id) return p;
  }
  return null;
}

/** 编译期摆分类与校验 + 初始体制判定(改写 MobileInit 的 mode/q0/u0) */
export function classifyPendulums(dsl: SceneDSL, inits: MobileInit[], g: number, ground: number): PendulumCtx[] {
  const byId = new Map(inits.map((i) => [i.mc.id, i]));
  const out: PendulumCtx[] = [];
  for (const pd of dsl.pendulums ?? []) {
    const init = byId.get(pd.obj);
    if (!init) {
      throw new Error(`场景校验失败:pendulums 中摆「${pd.id}」的 obj「${pd.obj}」是木板,摆物体须为非木板运动物体`);
    }
    if (!init.free) {
      throw new Error(`场景校验失败:摆「${pd.id}」的物体「${pd.obj}」须用自由初始化(at/vel),摆物体不走轨道链`);
    }
    if (pd.pivot[1] - pd.L < ground) {
      throw new Error(`场景校验失败:摆「${pd.id}」的摆圆穿透地面(pivot[1] − L < ground)`);
    }
    const dx = init.freePos![0] - pd.pivot[0];
    const dy = init.freePos![1] - pd.pivot[1];
    const dist = Math.hypot(dx, dy);
    if (dist > pd.L + 1e-6) {
      throw new Error(`场景校验失败:摆「${pd.id}」初始位置在摆长之外(|at−pivot| = ${dist} > L = ${pd.L})`);
    }
    const kind = pd.kind ?? 'rope';
    const p: PendulumCtx = {
      id: pd.id,
      objId: pd.obj,
      pivot: [pd.pivot[0], pd.pivot[1]],
      L: pd.L,
      kind,
      snapHeat0: 0,
      snapVr0: 0,
      snapVt0: 0,
    };
    if (Math.abs(dist - pd.L) <= 1e-6) {
      const phi = Math.atan2(dx, -dy);
      const tx = Math.cos(phi);
      const ty = Math.sin(phi);
      const vr = (init.freeVel![0] * dx + init.freeVel![1] * dy) / dist;
      const vt = init.freeVel![0] * tx + init.freeVel![1] * ty;
      const snapped = vr > 1e-6 || (kind === 'rod' && vr < -1e-6);
      if (snapped) {
        // 初始即在摆长上且径向约束被违反:编译期绷紧冲量(径向速度湮灭,½m·v_r² 入账)
        p.snapHeat0 = 0.5 * init.mc.m * vr * vr;
        p.snapVr0 = vr;
        p.snapVt0 = vt;
        init.freeVel = [vt * tx, vt * ty];
      }
      // 绳向圆内运动(v_r < 0)= 松弛启动;冲量后(或未违反时)仍需 T(0) ≥ 0 才能绷紧——
      // 绳在上抛半场静止释放等位形下 T(0) = m·g·cosφ₀ < 0,按松弛(flight)启动,由绷紧探针接管
      const omega0 = vt / pd.L;
      const T0 = init.mc.m * (g * Math.cos(phi) + omega0 * omega0 * pd.L);
      const inwardSlack = !snapped && kind === 'rope' && vr < -1e-6;
      if (!inwardSlack && (kind === 'rod' || T0 >= 0)) {
        init.mode = 'pendulum';
        init.q0 = phi;
        init.u0 = omega0;
      }
      // 否则保持 flight(绳松弛;若施加过冲量,vel 已是切向投影)
    }
    out.push(p);
  }
  return out;
}

/** 编译期初始绷紧冲量入账与记录(t = 0;在 assembleInitial 的 extra 置零之后调用) */
export function pendulumInitFlush(ctx: Ctx, st: BasicSimState): void {
  for (const p of ctx.pendulums) {
    if (p.snapHeat0 > 0) {
      st.extra.set(HEAT_ROPE_SNAP, [st.extra.get(HEAT_ROPE_SNAP)![0] + p.snapHeat0]);
      rec(st, `rec:pendCatch:${p.id}`, 0, p.snapVr0, p.snapVt0);
    }
  }
}

/** 绳/杆张力(纯状态函数):T = m·g·cosφ + m·ω²L(≥0 绳绷紧;<0 绳需推 = 应松弛) */
export function pendTension(ctx: Ctx, p: PendulumCtx, st: BasicSimState): number {
  const b = st.objects.get(p.objId)!;
  const omega = b.v!;
  return b.m * (ctx.g * Math.cos(b.s!) + omega * omega * p.L);
}

/** pendulum 体制 rhs(由 compile/rhs.ts 分派):q̇ = ω;ü = −(g/L)sinφ + a_t/L */
export function pendulumRhs(ctx: Ctx, p: PendulumCtx, st: BasicSimState, out: number[]): void {
  const slots = ctx.layout.byId.get(p.objId)!;
  const b = st.objects.get(p.objId)!;
  const phi = b.s!;
  const omega = b.v!;
  const tx = Math.cos(phi);
  const ty = Math.sin(phi);
  const mc = ctx.mobiles.find((m) => m.id === p.objId)!;
  // 附加切向加速度:弹簧 + 各场区沿 t̂ 投影(照 flight 模式;E 场功率积分进 WF 槽位)
  let at = 0;
  const sa = springAccel(ctx, p.objId, st);
  at += sa[0] * tx + sa[1] * ty;
  let wf = 0;
  for (const f of ctx.fields) {
    const a = f.accel(b.pos, b.vel, mc.q, mc.m, st);
    at += a[0] * tx + a[1] * ty;
    wf += f.power(b.pos, b.vel, mc.q, st);
  }
  out[slots.pos[0]] += omega;
  out[slots.vel[0]] += -(ctx.g / p.L) * Math.sin(phi) + at / p.L;
  out[ctx.layout.auxIndex.get('work:field')!] += wf;
}

/** 摆事件探针(顶/底点考点;rope 另有松弛与绷紧) */
export function pendulumProbes(ctx: Ctx): EventProbe<BasicSimState>[] {
  const out: EventProbe<BasicSimState>[] = [];
  for (const p of ctx.pendulums) {
    out.push(apexProbe(ctx, p));
    if (p.kind === 'rope') out.push(slackProbe(ctx, p), catchProbe(ctx, p));
  }
  return out;
}

/** 顶点/底点考点:g = sinφ 双向;吸附 φ 到 nπ 的运动方向侧(防续积重触,同 arcTop) */
function apexProbe(ctx: Ctx, p: PendulumCtx): EventProbe<BasicSimState> {
  return {
    id: `pendApex:${p.id}`,
    g: (st) => {
      const b = st.objects.get(p.objId)!;
      return b.mode === 'pendulum' ? Math.sin(b.s!) : 1;
    },
    apply: (st) => {
      const b = st.objects.get(p.objId)!;
      if (b.mode !== 'pendulum') return;
      const phi = b.s!;
      const v = Math.abs(b.v! * p.L);
      const T = pendTension(ctx, p, st);
      const top = Math.cos(phi) <= 0;
      // 吸附:二分定位落点在穿越前侧(φ = nπ − ω·δ),不吸附则同一穿越在续积轮次重触
      const n = Math.round(phi / Math.PI);
      b.s = n * Math.PI + (Math.sign(b.v!) || 1) * 1e-12;
      derive(ctx, st);
      rec(st, top ? `rec:pendTop:${p.id}` : `rec:pendBottom:${p.id}`, st.t, v, T);
    },
  };
}

/** 绳松弛:g = T(st),由正穿负(direction −1);apply 转 flight(无冲量,能量连续) */
function slackProbe(ctx: Ctx, p: PendulumCtx): EventProbe<BasicSimState> {
  return {
    id: `pendSlack:${p.id}`,
    direction: -1,
    g: (st) => {
      const b = st.objects.get(p.objId)!;
      return b.mode === 'pendulum' ? pendTension(ctx, p, st) : 1;
    },
    apply: (st) => {
      const b = st.objects.get(p.objId)!;
      if (b.mode !== 'pendulum') return;
      rec(st, `rec:pendSlack:${p.id}`, st.t, b.pos[0], b.pos[1], b.vel[0], b.vel[1]);
      b.mode = 'flight'; // pos/vel 已是派生好的当前值,flight 下即向量槽位本身
    },
  };
}

/** 绷紧:flight 中 |pos−pivot| 增大穿越 L(direction +1);径向速度湮灭,耗热入 heat:ropeSnap */
function catchProbe(ctx: Ctx, p: PendulumCtx): EventProbe<BasicSimState> {
  return {
    id: `pendCatch:${p.id}`,
    direction: 1,
    g: (st) => {
      const b = st.objects.get(p.objId)!;
      if (b.mode !== 'flight') return -1;
      return Math.hypot(b.pos[0] - p.pivot[0], b.pos[1] - p.pivot[1]) - p.L;
    },
    apply: (st) => {
      const b = st.objects.get(p.objId)!;
      if (b.mode !== 'flight') return;
      const dx = b.pos[0] - p.pivot[0];
      const dy = b.pos[1] - p.pivot[1];
      const phi = Math.atan2(dx, -dy);
      const tx = Math.cos(phi);
      const ty = Math.sin(phi);
      const dist = Math.hypot(dx, dy);
      const vr = (b.vel[0] * dx + b.vel[1] * dy) / dist;
      const vt = b.vel[0] * tx + b.vel[1] * ty;
      const heat = 0.5 * b.m * vr * vr;
      st.extra.set(HEAT_ROPE_SNAP, [st.extra.get(HEAT_ROPE_SNAP)![0] + heat]);
      b.vel = [vt * tx, vt * ty];
      rec(st, `rec:pendCatch:${p.id}`, st.t, vr, vt);
      // 绷紧后若需负张力(低速掠过上部),绳立即再松弛:保持 flight(冲量已施加)
      if (b.m * (ctx.g * Math.cos(phi) + (vt * vt) / p.L) < 0) return;
      b.mode = 'pendulum';
      b.s = phi;
      b.v = vt / p.L;
      derive(ctx, st); // pos 投影回摆圆(径向残差 ≤ |v_r|·1e-9 m,能量扰动同量级)
    },
  };
}
