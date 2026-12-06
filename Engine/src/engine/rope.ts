/**
 * 轻绳 + 滑轮(调研报告 §3.2 / 设计文档 §5「轻绳+滑轮」、§7.4 统一线性求解)。
 *
 * 物理模型(理想轻绳,只拉不推):
 *   绳两端各挂一个链上物体(自由悬挂用竖直 mu=0 轨道表达;free 物体编译期拒绝)。
 *   绳两侧为直线段,各指向本侧滑轮点;端点物体所在链的每段必须与滑轮共线
 *   (编译期校验),因此速率系数恒为 ±1:
 *     c_i = ê_i·t̂_i,ê_i = (pulley_i − pos_i)/ℓ_i(由物体指向滑轮的单位矢量)
 *     c_i = +1 ⟺ +s 方向指向滑轮 ⟺ 侧绳长 ℓ_i 随 s_i 增大而减小:dℓ_i/ds_i = −c_i。
 *   (简报公式 c = −(pulley−pos)·t̂/ℓ 的负号与其自身语义 dℓ/ds = −c 矛盾,
 *    按语义取 c = +(pulley−pos)·t̂/ℓ。)
 *
 * 绷紧约束:ℓ_a + ℓ_b = L ⇒ c_a·v_a + c_b·v_b = 0 ⇒ c_a·a_a + c_b·a_b = 0。
 * 张力 T ≥ 0 拉物体向滑轮:物体 i 切向受力 += c_i·T。每步线性组(未知量 [a_a, a_b, T]):
 *   m_a·a_a − c_a·T = F_a_ext
 *   m_b·a_b − c_b·T = F_b_ext
 *   c_a·a_a + c_b·a_b = 0
 * F_ext = 除张力外的切向力(m·gravityDrive + 弹簧切向力;链段 mu 必须全 0 → 无摩擦项)。
 * 张力是约束力:净功率 T·(c_a·v_a + c_b·v_b) = 0,不进能量账。
 *
 * 体制(不加新 mode,用体制变量 regime:ropeSlack:<id> ∈ {0 绷紧, 1 松弛}):
 *   紧→松:T 由正穿负(绳需推才行 = 不可能)→ 置松弛,rec:ropeSlack:<id>。
 *   松→紧:ℓ_a+ℓ_b 增大穿越 L → 绷紧冲量(完全非弹性):J = −(c_a·v_a+c_b·v_b)/(c_a²/m_a+c_b²/m_b),
 *   v_i' = v_i + c_i·J/m_i(满足约束);动能损失入 aux 槽 heat:ropeSnap,
 *   rec:ropeSnap:<id> = [t, v_a, v_b, v_a', v_b', heat, J]。
 *   两探针在 apply 后均由「对侧体制守卫返回非零常数」防重触,无需吸附。
 *
 * 已知限制:绳端物体脱链(链端飞出)后绳不再作用(探针/rhs 均按双方 slide 守卫);
 * 圆弧/传送带段、mu>0 段编译期拒绝;comoving/stick 与绳绷紧不同时出现(mu=0 不会进入)。
 */
import { rec, type Ctx } from './compile/ctx';
import { derive } from './compile/derive';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { gravityDrive } from './forces';
import { solveLinear } from './solver';
import { springTangentForce } from './spring';
import { BasicSimState, type EventProbe, type Vec2 } from './types';

/** 绷紧冲量耗热 aux 槽键(能量账以 heatRopeSnap 条目入账) */
export const HEAT_ROPE_SNAP = 'heat:ropeSnap';

export interface RopeCtx {
  id: string;
  a: string;
  b: string;
  pulleyA: Vec2;
  pulleyB: Vec2;
  L: number;
  /** 速率系数 c_a / c_b = ±1(+s 指向滑轮为正;dℓ_i/ds_i = −c_i) */
  ca: number;
  cb: number;
  /** 体制变量键:regime:ropeSlack:<id> ∈ {0 绷紧, 1 松弛} */
  slackKey: string;
}

/** 查找物体所属的绳(无则 null) */
export function ropeOf(ctx: Ctx, id: string): RopeCtx | null {
  for (const r of ctx.ropes) {
    if (r.a === id || r.b === id) return r;
  }
  return null;
}

/** 编译期绳分类与校验(端点非木板、链上、全链光滑直线段且与滑轮共线、初始绳长/速度约束) */
export function classifyRopes(dsl: SceneDSL, inits: MobileInit[]): RopeCtx[] {
  const byId = new Map(inits.map((i) => [i.mc.id, i]));
  const out: RopeCtx[] = [];
  for (const rp of dsl.ropes ?? []) {
    const side = (endId: string, pulley: Vec2, field: string): { init: MobileInit; c: number; l0: number } => {
      const init = byId.get(endId);
      if (!init) {
        throw new Error(`场景校验失败:ropes 中绳「${rp.id}」的 ${field}「${endId}」是木板,轻绳只能连接非木板运动物体`);
      }
      if (init.free) {
        throw new Error(
          `场景校验失败:绳「${rp.id}」端点「${endId}」是自由初始化(at/vel),轻绳端点须为链上物体(自由悬挂请用竖直光滑轨道表达)`,
        );
      }
      for (const o of init.mc.chain.segs) {
        const seg = o.seg;
        if (seg.kind !== 'track') {
          throw new Error(`场景校验失败:绳「${rp.id}」端点「${endId}」所在链段「${seg.id}」不是直线轨,轻绳暂只支持直线段`);
        }
        if (seg.mu !== 0) {
          throw new Error(`场景校验失败:绳「${rp.id}」端点「${endId}」所在链段「${seg.id}」mu ≠ 0,绳连接暂只支持光滑轨道`);
        }
        // 滑轮须落在该段所在直线上(叉积判据;保证物体在全链范围内 c_i = ±1 不变)
        const [p0, p1] = seg.endpoints;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const cross = dx * (pulley[1] - p0[1]) - dy * (pulley[0] - p0[0]);
        const ref = Math.hypot(dx, dy) * Math.hypot(pulley[0] - p0[0], pulley[1] - p0[1]);
        if (Math.abs(cross) > 1e-6 * ref) {
          throw new Error(`场景校验失败:绳「${rp.id}」端点「${endId}」的链段「${seg.id}」与滑轮点不共线`);
        }
      }
      // 初始位置:速率系数 c = ê·t̂ 必须 ≈ ±1(共线),符号 = +s 是否指向滑轮
      const k0 = init.mc.chain.kinematics(init.q0);
      const d: Vec2 = [pulley[0] - k0.pos[0], pulley[1] - k0.pos[1]];
      const l0 = Math.hypot(d[0], d[1]);
      if (l0 < 1e-12) {
        throw new Error(`场景校验失败:绳「${rp.id}」端点「${endId}」初始位于滑轮点上,侧绳长为 0`);
      }
      const cRaw = (d[0] * k0.tangent[0] + d[1] * k0.tangent[1]) / l0;
      if (Math.abs(Math.abs(cRaw) - 1) >= 1e-6) {
        throw new Error(`场景校验失败:绳「${rp.id}」端点「${endId}」速率系数 |c| − 1 = ${Math.abs(Math.abs(cRaw) - 1).toExponential(2)} ≥ 1e-6,绳侧与轨道不共线`);
      }
      return { init, c: Math.sign(cRaw), l0 };
    };

    const sa = side(rp.a, rp.pulleyA, 'a');
    const sb = side(rp.b, rp.pulleyB, 'b');
    const lSum0 = sa.l0 + sb.l0;
    if (lSum0 > rp.L + 1e-9) {
      throw new Error(
        `场景校验失败:绳「${rp.id}」绳长不足:初始 ℓ_a+ℓ_b = ${lSum0} 超过绳长 L = ${rp.L}`,
      );
    }
    if (Math.abs(lSum0 - rp.L) <= 1e-9) {
      // 初始绷紧:初速度须满足约束 c_a·u_a + c_b·u_b = 0
      const w = sa.c * sa.init.u0 + sb.c * sb.init.u0;
      if (Math.abs(w) > 1e-6) {
        throw new Error(
          `场景校验失败:绳「${rp.id}」初始速度不满足绳约束:c_a·u_a + c_b·u_b = ${w}(应 ≤ 1e-6)`,
        );
      }
    }
    out.push({
      id: rp.id,
      a: rp.a,
      b: rp.b,
      pulleyA: [rp.pulleyA[0], rp.pulleyA[1]],
      pulleyB: [rp.pulleyB[0], rp.pulleyB[1]],
      L: rp.L,
      ca: sa.c,
      cb: sb.c,
      slackKey: `regime:ropeSlack:${rp.id}`,
    });
  }
  return out;
}

/** 端点侧绳长 |pulley − pos|(pos 由 derive 维护,体制无感) */
function sideLen(pulley: Vec2, st: BasicSimState, id: string): number {
  const p = st.objects.get(id)!.pos;
  return Math.hypot(pulley[0] - p[0], pulley[1] - p[1]);
}

/** 除张力外的切向力(mu=0 → 重力驱动 + 弹簧切向力) */
function ropeExtForce(ctx: Ctx, id: string, st: BasicSimState): number {
  const mc = ctx.mobiles.find((m) => m.id === id)!;
  const b = st.objects.get(id)!;
  const k = mc.chain.kinematics(b.s!);
  return mc.m * gravityDrive(ctx.g, k.tangent) + springTangentForce(ctx, id, st);
}

/**
 * 绷紧绳的每步线性组(未知量 [a_a, a_b, T]),供 rhs 与测试共用:
 *   m_a·a_a − c_a·T = F_a_ext
 *   m_b·a_b − c_b·T = F_b_ext
 *   c_a·a_a + c_b·a_b = 0
 */
export function ropeSystem(ctx: Ctx, r: RopeCtx, st: BasicSimState): { A: number[][]; b: number[] } {
  const ma = ctx.mobiles.find((m) => m.id === r.a)!.m;
  const mb = ctx.mobiles.find((m) => m.id === r.b)!.m;
  return {
    A: [
      [ma, 0, -r.ca],
      [0, mb, -r.cb],
      [r.ca, r.cb, 0],
    ],
    b: [ropeExtForce(ctx, r.a, st), ropeExtForce(ctx, r.b, st), 0],
  };
}

/** 求解绷紧绳:加速度与张力 */
export function solveRope(ctx: Ctx, r: RopeCtx, st: BasicSimState): { aa: number; ab: number; T: number } {
  const { A, b } = ropeSystem(ctx, r, st);
  const [aa, ab, T] = solveLinear(A, b);
  return { aa, ab, T };
}

/**
 * 绷紧绳 slide 体制的 rhs(由 compile/rhs.ts 分派):约束加速度 + 张力。
 * 只在处理 a 侧物体时写两物体槽位(b 侧分派到时为空操作),模式照 chainLockRhs。
 */
export function ropeSlideRhs(ctx: Ctx, r: RopeCtx, st: BasicSimState, out: number[], callerId: string): void {
  if (callerId !== r.a) return;
  const { aa, ab } = solveRope(ctx, r, st);
  const slotsA = ctx.layout.byId.get(r.a)!;
  const slotsB = ctx.layout.byId.get(r.b)!;
  out[slotsA.pos[0]] += st.objects.get(r.a)!.v!;
  out[slotsA.vel[0]] += aa;
  out[slotsB.pos[0]] += st.objects.get(r.b)!.v!;
  out[slotsB.vel[0]] += ab;
}

/** 初始体制:true = 松弛启动(初始 ℓ 和小于 L,或绷紧位形下 T(0) < 0 无法绷紧) */
export function ropeSlack0(ctx: Ctx, r: RopeCtx, st: BasicSimState): boolean {
  const diff = sideLen(r.pulleyA, st, r.a) + sideLen(r.pulleyB, st, r.b) - r.L;
  if (diff < -1e-9) return true;
  if (diff > 1e-9) return true; // classifyRopes 已报错,防御
  return solveRope(ctx, r, st).T < 0;
}

/** 绳事件探针(紧→松 / 松→紧绷紧冲量;追加在弹簧探针之后) */
export function ropeProbes(ctx: Ctx): EventProbe<BasicSimState>[] {
  const out: EventProbe<BasicSimState>[] = [];
  for (const r of ctx.ropes) {
    out.push(tensionProbe(ctx, r), snapProbe(ctx, r));
  }
  return out;
}

/** 双方均在 slide 且处于指定松弛状态时才求值,否则 g 返回非零常数(不触发) */
function ropeActive(st: BasicSimState, r: RopeCtx, slack: 0 | 1): boolean {
  if (st.extra.get(r.slackKey)![0] !== slack) return false;
  return st.objects.get(r.a)!.mode === 'slide' && st.objects.get(r.b)!.mode === 'slide';
}

/** 紧→松:g = T(由同一线性组按当前状态解出,纯状态函数),T 由正穿负(direction −1) */
function tensionProbe(ctx: Ctx, r: RopeCtx): EventProbe<BasicSimState> {
  return {
    id: `ropeSlack:${r.id}`,
    direction: -1,
    g: (st) => (ropeActive(st, r, 0) ? solveRope(ctx, r, st).T : 1),
    apply: (st) => {
      if (!ropeActive(st, r, 0)) return;
      st.extra.set(r.slackKey, [1]);
      rec(st, `rec:ropeSlack:${r.id}`, st.t);
      // 无需吸附:apply 后探针守卫(slack=1)使 g 恒为常数 1,不可能重触
    },
  };
}

/** 松→紧(绷紧冲量):g = (ℓ_a+ℓ_b) − L,增大穿越(direction +1);仅接近时才施加冲量 */
function snapProbe(ctx: Ctx, r: RopeCtx): EventProbe<BasicSimState> {
  return {
    id: `ropeSnap:${r.id}`,
    direction: 1,
    g: (st) => (ropeActive(st, r, 1) ? sideLen(r.pulleyA, st, r.a) + sideLen(r.pulleyB, st, r.b) - r.L : -1),
    apply: (st) => {
      if (!ropeActive(st, r, 1)) return;
      const ba = st.objects.get(r.a)!;
      const bb = st.objects.get(r.b)!;
      const va = ba.v!;
      const vb = bb.v!;
      // dℓsum/dt = −(c_a·v_a + c_b·v_b);w < 0 ⟺ 间距在拉大(正在绷紧)
      const w = r.ca * va + r.cb * vb;
      if (w >= 0) return; // 防御:direction=+1 已保证接近;不接近则不动,步首 g=0 规则防重触
      // 绷紧冲量(完全非弹性):J ≥ 0,冲后满足约束 c_a·v_a' + c_b·v_b' = 0
      const J = -w / (r.ca * r.ca / ba.m + r.cb * r.cb / bb.m);
      const v1a = va + (r.ca * J) / ba.m;
      const v1b = vb + (r.cb * J) / bb.m;
      const heat = 0.5 * ba.m * (va * va - v1a * v1a) + 0.5 * bb.m * (vb * vb - v1b * v1b);
      ba.v = v1a;
      bb.v = v1b;
      st.extra.set(HEAT_ROPE_SNAP, [st.extra.get(HEAT_ROPE_SNAP)![0] + heat]);
      st.extra.set(r.slackKey, [0]);
      // 切向速度被冲量改写:刷新 σ(μ=0 不参与力,仅保持体制变量一致)与派生速度
      const mcA = ctx.mobiles.find((m) => m.id === r.a)!;
      const mcB = ctx.mobiles.find((m) => m.id === r.b)!;
      st.extra.set(mcA.sigmaKey, [Math.sign(v1a) || 1]);
      st.extra.set(mcB.sigmaKey, [Math.sign(v1b) || 1]);
      derive(ctx, st);
      rec(st, `rec:ropeSnap:${r.id}`, st.t, va, vb, v1a, v1b, heat, J);
      // 无需吸附:位置不动,冲后 dℓsum/dt = 0,g 停在 0;且守卫(slack=0)使 g 恒为常数 −1
    },
  };
}
