/**
 * 电磁导轨(调研报告 P2 / 设计文档 §6/§7 电路-力学联合仿真):单回路 KVL 分析。
 * (为后续全 MNA 预留扩展点,本期只做单回路。)
 *
 * 模型:直轨段(kind='rails')+ 垂直纸面匀强磁场 B,杆 = 链上滑块切割磁感线。
 * 绕向符号 w_i:杆按初始位置沿导轨方向排序,第 1 根 +1,之后交替(单杆 w=+1);
 * 双杆 w = (+1,−1) 时 F₁ = −BLI、F₂ = +BLI,动量守恒 F₁+F₂ = 0(楞次内建)。
 *
 * 回路方程(ε_net = Σ_活跃杆 w_i·B·L·u_i,活跃 = 当前段为该导轨且 slide):
 *   电阻型(R > 0):I = (ε_net − q_C/C)/R 为纯状态函数;杆受力 F_i = −w_i·B·L·I;
 *     q̇_C = I(有 C 时),q̇_pass = I,Q̇_joule = I²R。
 *   纯电容(R = 0,代数环,设计文档 §7.4):KVL q_C/C = ε_net ⇒ I = C·B·L·Σ w_i·a_i,
 *     与杆牛顿方程 m_i·a_i + w_i·B·L·I = F_ext_i 联立,未知量 [a_1..a_n, I],
 *     每步 solveLinear(n+1 阶)(统一求解器,与绳张力同炉);R = 0 无焦耳热。
 *
 * aux 槽(每导轨条件装配):circuit:q:<id>(C>0)、circuit:qpass:<id>(∫I dt,
 * 与 q = BLΔx/R 互校)、heat:joule:<id>(∫I²R dt)。能量条目:jouleHeat:<id>、
 * capacitor:<id> = q_C²/(2C);qPassed 是纯记录量,不进能量账。
 *
 * 稳态探针:g = |dI/dt| − 1e-9,direction −1,一次(fired 体制标志防重复)。
 * 注意判据是电流变化率而非 |I|:恒力收尾的稳态 I → 常数 ≠ 0(简报 |I|<1e-9
 * 只覆盖自由减速场景)。纯 C(R=0)无稳态记录(恒力下 I 恒定,g 恒为 −1)。
 *
 * 杆出段(链端 → flight)回路断开:activeRods 按当前段过滤,出力自然归零;
 * chainEnd 事件已精确切步,无不连续泄漏。comoving/stick/圆弧段不加(导轨是直段);
 * lockSlide 组合体不进 activeRods(混合锁定 + 导轨为未建模角,见限制)。
 */
import { rec, type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import type { SceneDSL } from './dsl';
import { gravityDrive, kineticFriction, lineNormalForce } from './forces';
import { solveLinear } from './solver';
import { springTangentForce } from './spring';
import { BasicSimState, type EventProbe } from './types';

/** 导轨电路编译期信息 */
export interface CircuitCtx {
  /** 导轨段 id */
  id: string;
  B: number;
  L: number;
  R: number;
  C: number;
  mu: number;
  /** 杆名单(按初始位置沿导轨方向排序),w = 绕向符号 ±1(第 1 根 +1,交替) */
  rods: { id: string; w: number }[];
  qKey: string;
  qpassKey: string;
  jouleKey: string;
  steadyKey: string;
}

/** 编译期导轨电路表(杆名单 + 绕向) */
export function classifyCircuits(dsl: SceneDSL, inits: MobileInit[]): CircuitCtx[] {
  const out: CircuitCtx[] = [];
  for (const st of dsl.structures) {
    if (st.type !== 'rails') continue;
    const dx = st.to[0] - st.from[0];
    const dy = st.to[1] - st.from[1];
    const len = Math.hypot(dx, dy);
    const dir: [number, number] = [dx / len, dy / len];
    const rods = inits
      .filter((i) => !i.free && i.mc.chain.segs.some((o) => o.seg.id === st.id))
      .map((i) => {
        const pos = i.mc.chain.kinematics(i.q0).pos;
        return { id: i.mc.id, proj: (pos[0] - st.from[0]) * dir[0] + (pos[1] - st.from[1]) * dir[1] };
      })
      .sort((a, b) => a.proj - b.proj)
      .map((r, idx) => ({ id: r.id, w: idx % 2 === 0 ? 1 : -1 }));
    if (rods.length === 0) {
      throw new Error(`场景校验失败:导轨「${st.id}」无杆(无物体初始位于该段所在链)`);
    }
    out.push({
      id: st.id,
      B: st.B,
      L: st.L,
      R: st.circuit.R ?? 0,
      C: st.circuit.C ?? 0,
      mu: st.mu ?? 0,
      rods,
      qKey: `circuit:q:${st.id}`,
      qpassKey: `circuit:qpass:${st.id}`,
      jouleKey: `heat:joule:${st.id}`,
      steadyKey: `regime:railSteady:${st.id}`,
    });
  }
  return out;
}

/** 物体当前是否活跃杆(在导轨段上且 slide;每 rhs 按当前段过滤,出段即回路断开) */
export function activeRods(ctx: Ctx, rc: CircuitCtx, st: BasicSimState): { id: string; w: number }[] {
  return rc.rods.filter((r) => {
    const b = st.objects.get(r.id)!;
    if (b.mode !== 'slide') return false;
    const mc = ctx.mobiles.find((m) => m.id === r.id)!;
    const k = mc.chain.kinematics(b.s!);
    return mc.chain.segs[k.index].seg.id === rc.id;
  });
}

/** 按段 id 查导轨电路(无则 null) */
export function circuitOf(ctx: Ctx, segId: string): CircuitCtx | null {
  for (const rc of ctx.circuits) {
    if (rc.id === segId) return rc;
  }
  return null;
}

/** 杆的摩擦耗热速率(mu·|N|·|u|,入 heat:track;导轨与普通直轨同账) */
function railFrictionHeat(ctx: Ctx, rc: CircuitCtx, st: BasicSimState, id: string): number {
  if (rc.mu === 0) return 0;
  const mc = ctx.mobiles.find((m) => m.id === id)!;
  const b = st.objects.get(id)!;
  const k = mc.chain.kinematics(b.s!);
  return rc.mu * Math.abs(lineNormalForce(mc.m, ctx.g, k.normal)) * Math.abs(b.v!);
}

/** 杆除电磁力外的切向力(重力驱动 + 动摩擦 + 弹簧切向力,照 slide 分支) */
function rodExtForce(ctx: Ctx, rc: CircuitCtx, st: BasicSimState, id: string): number {
  const mc = ctx.mobiles.find((m) => m.id === id)!;
  const b = st.objects.get(id)!;
  const k = mc.chain.kinematics(b.s!);
  const n = lineNormalForce(mc.m, ctx.g, k.normal);
  const f = kineticFriction(rc.mu, n, st.extra.get(mc.sigmaKey)![0]);
  return mc.m * gravityDrive(ctx.g, k.tangent) + f + springTangentForce(ctx, id, st);
}

/** 电阻型电流(纯状态函数):I = (ε_net − q_C/C)/R */
function currentResistive(rc: CircuitCtx, st: BasicSimState, active: { id: string; w: number }[]): number {
  let eps = 0;
  for (const r of active) eps += r.w * rc.B * rc.L * st.objects.get(r.id)!.v!;
  const qc = rc.C > 0 ? st.extra.get(rc.qKey)![0] / rc.C : 0;
  return (eps - qc) / rc.R;
}

/** 纯 C 代数环联立解:未知量 [a_1..a_n, I](KVL q_C/C = ε_net 微分 + 杆牛顿方程) */
function solveCapacitive(
  ctx: Ctx,
  rc: CircuitCtx,
  st: BasicSimState,
  active: { id: string; w: number }[],
): { a: number[]; I: number } {
  const n = active.length;
  const A: number[][] = [];
  const bv: number[] = [];
  for (let i = 0; i < n; i++) {
    const mc = ctx.mobiles.find((m) => m.id === active[i].id)!;
    const row = new Array<number>(n + 1).fill(0);
    row[i] = mc.m;
    row[n] = active[i].w * rc.B * rc.L;
    A.push(row);
    bv.push(rodExtForce(ctx, rc, st, active[i].id));
  }
  const last = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) last[i] = -rc.C * rc.B * rc.L * active[i].w;
  last[n] = 1;
  A.push(last);
  bv.push(0);
  const x = solveLinear(A, bv);
  return { a: x.slice(0, n), I: x[n] };
}

/** 回路电流(纯状态函数;探针与测试共用):无活跃杆 = 回路断开,I = 0 */
export function circuitCurrent(ctx: Ctx, rc: CircuitCtx, st: BasicSimState): number {
  const active = activeRods(ctx, rc, st);
  if (active.length === 0) return 0;
  if (rc.R > 0) return currentResistive(rc, st, active);
  return solveCapacitive(ctx, rc, st, active).I;
}

/** 电流变化率(纯状态函数,稳态探针用;仅电阻型有定义,纯 C 返回 0) */
export function circuitCurrentRate(ctx: Ctx, rc: CircuitCtx, st: BasicSimState): number {
  const active = activeRods(ctx, rc, st);
  if (active.length === 0 || rc.R === 0) return 0;
  const I = currentResistive(rc, st, active);
  let sum = 0;
  for (const r of active) {
    const mc = ctx.mobiles.find((m) => m.id === r.id)!;
    const a = (rodExtForce(ctx, rc, st, r.id) - r.w * rc.B * rc.L * I) / mc.m;
    sum += r.w * rc.B * rc.L * a;
  }
  const dq = rc.C > 0 ? I / rc.C : 0; // d(q_C/C)/dt = I/C
  return (sum - dq) / rc.R;
}

/**
 * 导轨上 slide 杆的 rhs(由 compile/rhs.ts 分派):
 * 电阻型各杆自写(电流为纯状态函数),aux 速率由第一根活跃杆写;
 * 纯 C 由第一根活跃杆装配代数环、写全部活跃杆槽位(照 ropeSlideRhs 模式)。
 */
export function circuitSlideRhs(ctx: Ctx, rc: CircuitCtx, st: BasicSimState, out: number[], callerId: string): void {
  const active = activeRods(ctx, rc, st);
  if (active.length === 0) return; // 防御:调用杆在轨上必活跃
  const layout = ctx.layout;
  if (rc.R > 0) {
    const I = currentResistive(rc, st, active);
    if (callerId === active[0].id) {
      out[layout.auxIndex.get(rc.qpassKey)!] += I;
      out[layout.auxIndex.get(rc.jouleKey)!] += I * I * rc.R;
      if (rc.C > 0) out[layout.auxIndex.get(rc.qKey)!] += I;
    }
    const caller = active.find((r) => r.id === callerId);
    if (!caller) return;
    const mc = ctx.mobiles.find((m) => m.id === callerId)!;
    const b = st.objects.get(callerId)!;
    const slots = layout.byId.get(callerId)!;
    out[slots.pos[0]] += b.v!;
    out[slots.vel[0]] += (rodExtForce(ctx, rc, st, callerId) - caller.w * rc.B * rc.L * I) / mc.m;
    out[layout.auxIndex.get('heat:track')!] += railFrictionHeat(ctx, rc, st, callerId);
    return;
  }
  // 纯电容代数环(R = 0):第一根活跃杆求解并写全部
  if (callerId !== active[0].id) return;
  const { a, I } = solveCapacitive(ctx, rc, st, active);
  for (let i = 0; i < active.length; i++) {
    const b = st.objects.get(active[i].id)!;
    const slots = layout.byId.get(active[i].id)!;
    out[slots.pos[0]] += b.v!;
    out[slots.vel[0]] += a[i];
    out[layout.auxIndex.get('heat:track')!] += railFrictionHeat(ctx, rc, st, active[i].id);
  }
  out[layout.auxIndex.get(rc.qpassKey)!] += I;
  out[layout.auxIndex.get(rc.qKey)!] += I;
  // R = 0:无焦耳热
}

/** 导轨事件探针:稳态记录(|dI/dt| 下穿 1e-9 一次,fired 标志防重复) */
export function railProbes(ctx: Ctx): EventProbe<BasicSimState>[] {
  const out: EventProbe<BasicSimState>[] = [];
  for (const rc of ctx.circuits) {
    out.push({
      id: `railSteady:${rc.id}`,
      direction: -1,
      g: (st) => {
        if (st.extra.has(rc.steadyKey)) return -1;
        if (rc.R === 0) return -1; // 纯 C:恒力下 I 恒定,无稳态穿越
        if (activeRods(ctx, rc, st).length === 0) return -1;
        return Math.abs(circuitCurrentRate(ctx, rc, st)) - 1e-9;
      },
      apply: (st) => {
        if (st.extra.has(rc.steadyKey)) return;
        st.extra.set(rc.steadyKey, [1]);
        const act = activeRods(ctx, rc, st);
        rec(st, `rec:steady:${rc.id}`, st.t, ...act.map((r) => st.objects.get(r.id)!.v!));
      },
    });
  }
  return out;
}
