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
import { rec, type Ctx } from './compile/ctx';
import { derive } from './compile/derive';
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
export function classifySprings(dsl: SceneDSL, inits: MobileInit[]): SpringCtx[] {
  const byId = new Map(inits.map((i) => [i.mc.id, i]));
  const out: SpringCtx[] = [];
  for (const sp of dsl.springs ?? []) {
    for (const [field, id] of [
      ['a', sp.a],
      ['b', sp.b],
    ] as const) {
      if (id !== undefined && !byId.has(id)) {
        throw new Error(`场景校验失败:springs 中弹簧「${sp.id}」的 ${field}「${id}」是木板,弹簧只能连接非木板运动物体`);
      }
    }
    out.push({
      id: sp.id,
      a: sp.a,
      bId: sp.b ?? null,
      anchor: sp.anchor ? [sp.anchor[0], sp.anchor[1]] : null,
      k: sp.k,
      L0: sp.L0,
      oneWay: sp.oneWay,
    });
  }
  return out;
}

/** 弹簧瞬时几何:Δx = p_a − p_b(或 anchor),stretch = len − L0,effStretch 为 oneWay 截断后的有效伸长 */
interface SpringGeom {
  dx: Vec2;
  len: number;
  stretch: number;
  effStretch: number;
}

function geomOf(sp: SpringCtx, st: BasicSimState): SpringGeom {
  const pa = st.objects.get(sp.a)!.pos;
  const pb = sp.bId !== null ? st.objects.get(sp.bId)!.pos : sp.anchor!;
  const dx: Vec2 = [pa[0] - pb[0], pa[1] - pb[1]];
  const len = Math.hypot(dx[0], dx[1]);
  const stretch = len - sp.L0;
  const effStretch =
    sp.oneWay === 'pullOnly' ? Math.max(stretch, 0) : sp.oneWay === 'pushOnly' ? Math.min(stretch, 0) : stretch;
  return { dx, len, stretch, effStretch };
}

/** 弹簧对 objId 的合力(不参与则为 [0,0]);len = 0 退化(方向未定义)时为零力 */
export function springForceOn(ctx: Ctx, objId: string, st: BasicSimState): Vec2 {
  let fx = 0;
  let fy = 0;
  for (const sp of ctx.springs) {
    const side = sp.a === objId ? 1 : sp.bId === objId ? -1 : 0;
    if (side === 0) continue;
    const g = geomOf(sp, st);
    if (g.len < 1e-300 || g.effStretch === 0) continue;
    // F_a = −k·eff·Δx̂;a 侧 side = 1,b 侧取反
    const f = (-side * sp.k * g.effStretch) / g.len;
    fx += f * g.dx[0];
    fy += f * g.dx[1];
  }
  return [fx, fy];
}

/** 自由体制(flight/lockFlight)的弹簧加速度:F/m 逐分量 */
export function springAccel(ctx: Ctx, objId: string, st: BasicSimState): Vec2 {
  const f = springForceOn(ctx, objId, st);
  if (f[0] === 0 && f[1] === 0) return f;
  const m = st.objects.get(objId)!.m;
  return [f[0] / m, f[1] / m];
}

/** 链上体制(slide/lockSlide)的弹簧切向力:F·t̂(t̂ 取物体当前流形位置切向) */
export function springTangentForce(ctx: Ctx, objId: string, st: BasicSimState): number {
  const f = springForceOn(ctx, objId, st);
  if (f[0] === 0 && f[1] === 0) return 0;
  const mc = ctx.mobiles.find((m) => m.id === objId)!;
  const b = st.objects.get(objId)!;
  const k = mc.chain.kinematics(b.s!);
  return f[0] * k.tangent[0] + f[1] * k.tangent[1];
}

/** 单弹簧弹性势能 ½k·effStretch²(oneWay 无力区为 0,与实际力状态一致) */
export function springPotential(sp: SpringCtx, st: BasicSimState): number {
  const g = geomOf(sp, st);
  return 0.5 * sp.k * g.effStretch * g.effStretch;
}

/** 间距变化率 v_rel = (v_a − v_b)·Δx̂(>0 = 间距在拉大;锚点侧速度为 0) */
function springVRel(sp: SpringCtx, st: BasicSimState): number {
  const g = geomOf(sp, st);
  if (g.len < 1e-300) return 0;
  const va = st.objects.get(sp.a)!.vel;
  const vb = sp.bId !== null ? st.objects.get(sp.bId)!.vel : ([0, 0] as Vec2);
  return ((va[0] - vb[0]) * g.dx[0] + (va[1] - vb[1]) * g.dx[1]) / g.len;
}

/**
 * 未归一化间距变化率 (v_a − v_b)·Δx = v_rel·len:极值探针的事件函数。
 * 与 v_rel 同零点(len > 0 时),且处处连续——len = 0(L0 = 0 穿过锚点)处
 * Δx̂ 跳变使 v_rel 出现 O(v) 跳变,而本函数自动归零保持光滑;
 * 同时保证落点处取值恒为 ~1e-9 小量,偏置防重触机制不会被跳变污染。
 */
function springSepRate(sp: SpringCtx, st: BasicSimState): number {
  const g = geomOf(sp, st);
  const va = st.objects.get(sp.a)!.vel;
  const vb = sp.bId !== null ? st.objects.get(sp.bId)!.vel : ([0, 0] as Vec2);
  return (va[0] - vb[0]) * g.dx[0] + (va[1] - vb[1]) * g.dx[1];
}

/**
 * oneWay 折点落点吸附:把 len 推到折点新侧 η 处,盖过二分定位残差(|v_rel|·1e-9),
 * 否则同一穿越在续积轮次中反复触发(齐诺)。成功返回 true。
 * 优先自由端(直接改 pos,无切向投影放大);链上端沿切向改 s(|Δs| ≤ 1e-7 防退化夹角跳变),
 * 折点力为 0,位移扰动对能量账为二阶小量。
 */
function adsorbKink(ctx: Ctx, st: BasicSimState, sp: SpringCtx, vRel: number): boolean {
  const g = geomOf(sp, st);
  if (g.len < 1e-300) return false;
  const eta = Math.sign(vRel || 1) * (Math.abs(vRel) * 2e-9 + 1e-12);
  const delta = eta - g.stretch; // 期望的 len 增量
  const ux = g.dx[0] / g.len;
  const uy = g.dx[1] / g.len;

  // a 沿 +Δx̂ 移动增大 len;b 沿 −Δx̂ 移动增大 len
  const tryFlight = (id: string, sign: 1 | -1): boolean => {
    const b = st.objects.get(id)!;
    if (b.mode !== 'flight' && b.mode !== 'lockFlight') return false;
    b.pos = [b.pos[0] + sign * delta * ux, b.pos[1] + sign * delta * uy];
    return true;
  };
  const tryChain = (id: string, sign: 1 | -1): boolean => {
    const b = st.objects.get(id)!;
    const m = b.mode!;
    if (m !== 'slide' && m !== 'stick' && m !== 'comoving' && m !== 'lockSlide') return false;
    const mc = ctx.mobiles.find((x) => x.id === id)!;
    const k = mc.chain.kinematics(b.s!);
    const cos = ux * k.tangent[0] + uy * k.tangent[1];
    if (Math.abs(cos) < 1e-9) return false;
    const ds = (sign * delta) / cos;
    if (Math.abs(ds) > 1e-7) return false;
    b.s! += ds;
    derive(ctx, st);
    return true;
  };

  if (tryFlight(sp.a, 1)) return true;
  if (sp.bId !== null && tryFlight(sp.bId, -1)) return true;
  if (tryChain(sp.a, 1)) return true;
  if (sp.bId !== null && tryChain(sp.bId, -1)) return true;
  return false;
}

/**
 * oneWay 弹簧力折点(len = L0)切步探针:力连续但导数跳变,事件切步保证 RK4 不跨折点混积。
 * apply 不改体制、不记录——只做落点吸附(见 adsorbKink);端点均不可吸附时改用偏置兜底
 * (g = stretch − offset,offset 存 state.extra,随 clone 传播),两种机制都保证步首不候选。
 */
function kinkProbe(ctx: Ctx, sp: SpringCtx): EventProbe<BasicSimState> {
  const offKey = `regime:springKink:${sp.id}`;
  return {
    id: `springKink:${sp.id}`,
    g: (st) => geomOf(sp, st).stretch - (st.extra.get(offKey)?.[0] ?? 0),
    apply: (st) => {
      if (adsorbKink(ctx, st, sp, springVRel(sp, st))) {
        st.extra.set(offKey, [0]);
      } else {
        st.extra.set(offKey, [geomOf(sp, st).stretch]);
      }
    },
  };
}

/**
 * 极值考点探针:v_rel 过零 = 最大压缩/伸长(类碰撞「最短时共速」考点),双向。
 * 事件函数取未归一化的 sepRate = (v_a − v_b)·Δx(零点相同,且在 len = 0 穿锚点
 * 尖点处保持光滑,见 springSepRate);len → 0 的极小点也会被记录(L0 = 0 场景的合法考点)。
 * 记录 rec:springExtremum:<id> = [t, stretch, v_rel](v_rel 为归一化值)。
 * 防重触用偏置(速度空间量无法位置吸附;速度扰动是一阶能量误差,不可接受):
 * apply 把落点 sepRate 存为 offset,步首 g ≡ 0 跳过;偏置量级 |a_rel|·len·1e-9,可忽略。
 * 两端均不在运动体制(stick/done 等)时 g 返回非零常数,不再触发(参照 detach 探针)。
 */
function extremumProbe(sp: SpringCtx): EventProbe<BasicSimState> {
  const offKey = `regime:springExt:${sp.id}`;
  const ACTIVE = new Set(['slide', 'comoving', 'flight', 'lockSlide', 'lockFlight']);
  return {
    id: `springExtremum:${sp.id}`,
    g: (st) => {
      const ma = st.objects.get(sp.a)!.mode!;
      const mb = sp.bId !== null ? st.objects.get(sp.bId)!.mode! : 'anchor';
      if (!ACTIVE.has(ma) && !ACTIVE.has(mb)) return 1;
      return springSepRate(sp, st) - (st.extra.get(offKey)?.[0] ?? 0);
    },
    apply: (st) => {
      rec(st, `rec:springExtremum:${sp.id}`, st.t, geomOf(sp, st).stretch, springVRel(sp, st));
      st.extra.set(offKey, [springSepRate(sp, st)]);
    },
  };
}

/** 弹簧事件探针(oneWay 折点切步 + 极值考点;追加在碰撞探针之后) */
export function springProbes(ctx: Ctx): EventProbe<BasicSimState>[] {
  const out: EventProbe<BasicSimState>[] = [];
  for (const sp of ctx.springs) {
    if (sp.oneWay !== undefined) out.push(kinkProbe(ctx, sp));
    out.push(extremumProbe(sp));
  }
  return out;
}

