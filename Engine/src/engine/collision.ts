/**
 * 一维碰撞(调研报告 §3.3 P0 / 设计文档 §5「碰撞」):解析冲量公式,不用数值积分。
 *
 * 碰撞对(kind):
 *   chain  — 同一轨道链上的两滑块(slide/stick 体制);g = q_前 − q_后;
 *   flight — 两自由粒子,沿初始连线方向 d̂ 的一维正碰;g = (p_前 − p_后)·d̂。
 *   垂直于 d̂ 的速度分量不受影响(弹性/一般 e);e=0 完全非弹性时粘连为组合体
 *   (lockSlide / lockFlight 体制,共同加速度 = ΣF/Σm,垂直分量耗散进 heat:collision)。
 *
 * 解析公式(恢复系数 e):v₁' = (m₁u₁ + m₂u₂ + m₂e(u₂−u₁)) / (m₁+m₂),v₂' 同理;
 * e=1 退化为弹性碰撞经典公式。动能损失进 aux 槽 heat:collision(能量账闭合)。
 *
 * 自动配对:同一条链上未显式声明的滑块对自动建碰撞探针(e=1);
 * 自由粒子碰撞须显式声明(collision 线由初始连线决定)。
 *
 * 已知限制:混合体制(一方已脱链/脱轨)不响应碰撞;comoving 体制内不响应;
 * lockSlide 在圆弧段上的正压力按当前位置逐段计算(直线段精确)。
 */
import type { SceneDSL } from './dsl';
import { arcNormalForce, canHoldStatic, gravityDrive, kineticFriction, lineNormalForce } from './forces';
import { springAccel, springTangentForce } from './spring';
import { rec, type Ctx } from './compile/ctx';
import type { MobileInit } from './compile/init';
import { BasicSimState, type EventProbe, type Vec2 } from './types';

/** 碰撞耗热 aux 槽键(能量账以 heatCollision 条目入账) */
export const HEAT_COLLISION = 'heat:collision';

export interface CollisionCtx {
  /** 位置在后者 id */
  behind: string;
  /** 位置在前者 id */
  ahead: string;
  /** 恢复系数 ∈ [0,1] */
  e: number;
  kind: 'chain' | 'flight';
  /** flight:碰撞线单位方向(behind → ahead) */
  dir: Vec2;
  /** 排序后的配对键(记录/体制变量命名用) */
  key: string;
}

/** 一维碰撞解析冲量:v₁' = (m₁u₁ + m₂u₂ + m₂e(u₂−u₁))/(m₁+m₂) */
export function impulse1D(m1: number, u1: number, m2: number, u2: number, e: number): [number, number] {
  const v1 = (m1 * u1 + m2 * u2 + m2 * e * (u2 - u1)) / (m1 + m2);
  const v2 = (m1 * u1 + m2 * u2 + m1 * e * (u1 - u2)) / (m1 + m2);
  return [v1, v2];
}

const pairKeyOf = (a: string, b: string): string => [a, b].sort().join('~');

/** 编译期碰撞对分类与校验(+同链未声明对的自动配对,e=1) */
export function classifyCollisions(dsl: SceneDSL, inits: MobileInit[]): CollisionCtx[] {
  const byId = new Map(inits.map((i) => [i.mc.id, i]));
  const out: CollisionCtx[] = [];
  const declared = new Set<string>();

  const sameChain = (x: MobileInit, y: MobileInit): boolean => {
    if (x.free || y.free) return false;
    const a = x.mc.chain.segs.map((o) => o.seg.id);
    const b = y.mc.chain.segs.map((o) => o.seg.id);
    if (a.length === 0 || a.length !== b.length) return false;
    const sa = [...a].sort();
    const sb = [...b].sort();
    return sa.every((v, i) => v === sb[i]);
  };

  const make = (aId: string, bId: string, e: number): CollisionCtx => {
    const A = byId.get(aId)!;
    const B = byId.get(bId)!;
    if (A.free !== B.free) {
      throw new Error(`场景校验失败:碰撞对「${aId}」「${bId}」暂不支持链上/自由混合`);
    }
    if (A.free && B.free) {
      const d: Vec2 = [B.freePos![0] - A.freePos![0], B.freePos![1] - A.freePos![1]];
      const len = Math.hypot(d[0], d[1]);
      if (len < 1e-12) {
        throw new Error(`场景校验失败:碰撞对「${aId}」「${bId}」初始位置重合,无法确定碰撞线`);
      }
      return { behind: aId, ahead: bId, e, kind: 'flight', dir: [d[0] / len, d[1] / len], key: pairKeyOf(aId, bId) };
    }
    if (!sameChain(A, B)) {
      throw new Error(`场景校验失败:碰撞对「${aId}」「${bId}」须在同一条轨道链上`);
    }
    if (Math.abs(A.q0 - B.q0) < 1e-12) {
      throw new Error(`场景校验失败:碰撞对「${aId}」「${bId}」初始位置重合`);
    }
    const [behind, ahead] = A.q0 < B.q0 ? [aId, bId] : [bId, aId];
    return { behind, ahead, e, kind: 'chain', dir: [1, 0], key: pairKeyOf(aId, bId) };
  };

  for (const c of dsl.collisions ?? []) {
    declared.add(pairKeyOf(c.a, c.b));
    out.push(make(c.a, c.b, c.e ?? 1));
  }
  // 自动配对:同链滑块对(未显式声明)
  for (let i = 0; i < inits.length; i++) {
    for (let j = i + 1; j < inits.length; j++) {
      const A = inits[i];
      const B = inits[j];
      if (A.free || B.free) continue;
      if (declared.has(pairKeyOf(A.mc.id, B.mc.id))) continue;
      if (!sameChain(A, B)) continue;
      if (Math.abs(A.q0 - B.q0) < 1e-12) continue;
      out.push(make(A.mc.id, B.mc.id, 1));
    }
  }
  return out;
}

/** 物体当前自由加速度(重力 + 各场区 + 弹簧;flight/lockFlight 释放与共用加速度用) */
function freeAccel(ctx: Ctx, st: BasicSimState, id: string): Vec2 {
  const mc = ctx.mobiles.find((m) => m.id === id)!;
  const b = st.objects.get(id)!;
  let ax = 0;
  let ay = mc.hasGravity ? -ctx.g : 0;
  for (const f of ctx.fields) {
    const a = f.accel(b.pos, b.vel, mc.q, mc.m, st);
    ax += a[0];
    ay += a[1];
  }
  const sa = springAccel(ctx, id, st);
  return [ax + sa[0], ay + sa[1]];
}

/** 碰后单物体速度落位:|v'|≈0 时按当前段做静摩擦保持判定(stop 探针同法) */
function setChainVelocity(ctx: Ctx, st: BasicSimState, id: string, v: number): void {
  const mc = ctx.mobiles.find((m) => m.id === id)!;
  const b = st.objects.get(id)!;
  if (Math.abs(v) <= 1e-12) {
    b.v = 0;
    const k = mc.chain.kinematics(b.s!);
    const seg = mc.chain.segs[k.index].seg;
    const n =
      seg.kind === 'arc'
        ? Math.abs(arcNormalForce(mc.m, ctx.g, 0, seg.radius, k.normal))
        : lineNormalForce(mc.m, ctx.g, k.normal);
    const drive = mc.m * gravityDrive(ctx.g, k.tangent);
    if (canHoldStatic(seg.mu, n, drive)) {
      b.mode = 'stick';
      return;
    }
    b.mode = 'slide';
    st.extra.set(mc.sigmaKey, [Math.sign(drive) || 1]);
    return;
  }
  b.v = v;
  b.mode = 'slide';
  st.extra.set(mc.sigmaKey, [Math.sign(v)]);
}

/** lockSlide 组合体的各物体受力(σ_pair 为公共摩擦方向,体制变量) */
function lockForces(ctx: Ctx, c: CollisionCtx, st: BasicSimState): { f1: number; f2: number; heatDot: number } {
  const sigma = st.extra.get(lockSigmaKey(c))![0];
  const u = st.objects.get(c.behind)!.v!;
  let heatDot = 0;
  const forceOf = (id: string): number => {
    const mc = ctx.mobiles.find((m) => m.id === id)!;
    const b = st.objects.get(id)!;
    const k = mc.chain.kinematics(b.s!);
    const seg = mc.chain.segs[k.index].seg;
    const n =
      seg.kind === 'arc'
        ? arcNormalForce(mc.m, ctx.g, u, seg.radius, k.normal)
        : lineNormalForce(mc.m, ctx.g, k.normal);
    heatDot += seg.mu * Math.abs(n) * Math.abs(u);
    // 挂在该物体上的弹簧切向力一并计入组合体合力
    return mc.m * gravityDrive(ctx.g, k.tangent) + kineticFriction(seg.mu, n, sigma) + springTangentForce(ctx, id, st);
  };
  return { f1: forceOf(c.behind), f2: forceOf(c.ahead), heatDot };
}

export function lockSigmaKey(c: CollisionCtx): string {
  return `regime:lockSigma:${c.key}`;
}

/** 组合体公共加速度由 chainLockRhs 内联计算(f1+f2)/(m1+m2)。 */

/**
 * lockSlide 体制的 rhs(由 compile/rhs.ts 分派):组合体公共加速度。
 * 只在处理 behind 物体时写两物体槽位(ahead 物体分派到时为空操作)。
 */
export function chainLockRhs(ctx: Ctx, c: CollisionCtx, st: BasicSimState, out: number[], callerId: string): void {
  if (callerId !== c.behind) return;
  const m1 = st.objects.get(c.behind)!.m;
  const m2 = st.objects.get(c.ahead)!.m;
  const { f1, f2, heatDot } = lockForces(ctx, c, st);
  const a = (f1 + f2) / (m1 + m2);
  const u = st.objects.get(c.behind)!.v!;
  const QT = ctx.layout.auxIndex.get('heat:track')!;
  for (const id of [c.behind, c.ahead]) {
    const slots = ctx.layout.byId.get(id)!;
    out[slots.pos[0]] += u;
    out[slots.vel[0]] += a;
  }
  out[QT] += heatDot;
}

/** lockFlight 体制的 rhs(逐物体独立计算,组合体公共加速度相同) */
export function flightLockRhs(ctx: Ctx, c: CollisionCtx, st: BasicSimState, out: number[], callerId: string): void {
  const b1 = st.objects.get(c.behind)!;
  const b2 = st.objects.get(c.ahead)!;
  const a1 = freeAccel(ctx, st, c.behind);
  const a2 = freeAccel(ctx, st, c.ahead);
  const a: Vec2 = [(b1.m * a1[0] + b2.m * a2[0]) / (b1.m + b2.m), (b1.m * a1[1] + b2.m * a2[1]) / (b1.m + b2.m)];
  const mc = ctx.mobiles.find((m) => m.id === callerId)!;
  const b = st.objects.get(callerId)!;
  const slots = ctx.layout.byId.get(callerId)!;
  out[slots.pos[1]] += b.vel[0];
  out[slots.pos[2]] += b.vel[1];
  out[slots.vel[1]] += a[0];
  out[slots.vel[2]] += a[1];
  let wf = 0;
  for (const f of ctx.fields) wf += f.power(b.pos, b.vel, mc.q, st);
  out[ctx.layout.auxIndex.get('work:field')!] += wf;
}

/** 查找物体所属的碰撞对(locked 体制处理用) */
export function lockPairOf(ctx: Ctx, id: string): CollisionCtx | null {
  for (const c of ctx.collisions) {
    if (c.behind === id || c.ahead === id) return c;
  }
  return null;
}

/** 碰撞事件探针(追加在逐物体探针之后) */
export function collisionProbes(ctx: Ctx): EventProbe<BasicSimState>[] {
  const out: EventProbe<BasicSimState>[] = [];
  for (const c of ctx.collisions) {
    out.push(c.kind === 'chain' ? chainProbe(ctx, c) : flightProbe(c));
    if (c.e === 0 && c.kind === 'chain') out.push(lockStopProbe(ctx, c));
  }
  return out;
}

function chainProbe(ctx: Ctx, c: CollisionCtx): EventProbe<BasicSimState> {
  return {
    id: `collide:${c.key}`,
    g: (st) => st.objects.get(c.ahead)!.s! - st.objects.get(c.behind)!.s!,
    apply: (st) => {
      const behind = st.objects.get(c.behind)!;
      const ahead = st.objects.get(c.ahead)!;
      const ok = (m?: string) => m === 'slide' || m === 'stick';
      if (!ok(behind.mode) || !ok(ahead.mode)) return;
      const u1 = behind.v!;
      const u2 = ahead.v!;
      if (u1 <= u2) return; // 非接近穿越(防御:正常流程不会出现)
      const [v1, v2] = impulse1D(behind.m, u1, ahead.m, u2, c.e);
      const heat = 0.5 * behind.m * (u1 * u1 - v1 * v1) + 0.5 * ahead.m * (u2 * u2 - v2 * v2);
      st.extra.set(HEAT_COLLISION, [st.extra.get(HEAT_COLLISION)![0] + heat]);
      rec(st, `rec:collision:${c.key}`, st.t, u1, u2, v1, v2, heat);
      if (c.e === 0) {
        lockChain(ctx, c, st, v1);
        return;
      }
      setChainVelocity(ctx, st, c.behind, v1);
      setChainVelocity(ctx, st, c.ahead, v2);
    },
  };
}

function flightProbe(c: CollisionCtx): EventProbe<BasicSimState> {
  return {
    id: `collide:${c.key}`,
    g: (st) => {
      const pa = st.objects.get(c.ahead)!.pos;
      const pb = st.objects.get(c.behind)!.pos;
      return (pa[0] - pb[0]) * c.dir[0] + (pa[1] - pb[1]) * c.dir[1];
    },
    apply: (st) => {
      const behind = st.objects.get(c.behind)!;
      const ahead = st.objects.get(c.ahead)!;
      if (behind.mode !== 'flight' || ahead.mode !== 'flight') return;
      const u1 = behind.vel[0] * c.dir[0] + behind.vel[1] * c.dir[1];
      const u2 = ahead.vel[0] * c.dir[0] + ahead.vel[1] * c.dir[1];
      if (u1 <= u2) return;
      const [v1, v2] = impulse1D(behind.m, u1, ahead.m, u2, c.e);
      if (c.e === 0) {
        // 粘连:垂直分量耗散,两物体速度统一为公共沿线速度
        const heat =
          0.5 * behind.m * (behind.vel[0] ** 2 + behind.vel[1] ** 2 - v1 * v1) +
          0.5 * ahead.m * (ahead.vel[0] ** 2 + ahead.vel[1] ** 2 - v2 * v2);
        st.extra.set(HEAT_COLLISION, [st.extra.get(HEAT_COLLISION)![0] + heat]);
        rec(st, `rec:collision:${c.key}`, st.t, u1, u2, v1, v2, heat);
        for (const [id, v] of [
          [c.behind, v1],
          [c.ahead, v2],
        ] as const) {
          const b = st.objects.get(id)!;
          b.vel = [v * c.dir[0], v * c.dir[1]];
          b.mode = 'lockFlight';
        }
        return;
      }
      const heat =
        0.5 * behind.m * (u1 * u1 - v1 * v1) + 0.5 * ahead.m * (u2 * u2 - v2 * v2);
      st.extra.set(HEAT_COLLISION, [st.extra.get(HEAT_COLLISION)![0] + heat]);
      rec(st, `rec:collision:${c.key}`, st.t, u1, u2, v1, v2, heat);
      behind.vel = [behind.vel[0] + (v1 - u1) * c.dir[0], behind.vel[1] + (v1 - u1) * c.dir[1]];
      ahead.vel = [ahead.vel[0] + (v2 - u2) * c.dir[0], ahead.vel[1] + (v2 - u2) * c.dir[1]];
    },
  };
}

/** e=0 粘连:共同速度 v';|v'|≈0 时组合体静摩擦保持判定 */
function lockChain(ctx: Ctx, c: CollisionCtx, st: BasicSimState, v: number): void {
  const behind = st.objects.get(c.behind)!;
  const ahead = st.objects.get(c.ahead)!;
  // 接触吸附:二分定位落点在穿越前侧(g≈0⁺,差 ~v_rel·1e-9 m),粘连体位置归一,
  // 同时保证下一步 g=0 不重触(步首 g=0 不候选规则)
  ahead.s = behind.s;
  if (Math.abs(v) <= 1e-12) {
    behind.v = 0;
    ahead.v = 0;
    // 组合体静止保持:Σ|重力驱动| ≤ ΣμN(与 lockForces 同公式,u=0)
    const hold = combinedCanHold(ctx, c, st);
    if (hold) {
      behind.mode = 'stick';
      ahead.mode = 'stick';
      return;
    }
    behind.mode = 'lockSlide';
    ahead.mode = 'lockSlide';
    const drive = combinedDrive(ctx, c, st);
    st.extra.set(lockSigmaKey(c), [Math.sign(drive) || 1]);
    return;
  }
  behind.v = v;
  ahead.v = v;
  behind.mode = 'lockSlide';
  ahead.mode = 'lockSlide';
  st.extra.set(lockSigmaKey(c), [Math.sign(v)]);
}

function combinedDrive(ctx: Ctx, c: CollisionCtx, st: BasicSimState): number {
  let drive = 0;
  for (const id of [c.behind, c.ahead]) {
    const mc = ctx.mobiles.find((m) => m.id === id)!;
    const b = st.objects.get(id)!;
    const k = mc.chain.kinematics(b.s!);
    drive += mc.m * gravityDrive(ctx.g, k.tangent);
  }
  return drive;
}

function combinedCanHold(ctx: Ctx, c: CollisionCtx, st: BasicSimState): boolean {
  let drive = 0;
  let maxStatic = 0;
  for (const id of [c.behind, c.ahead]) {
    const mc = ctx.mobiles.find((m) => m.id === id)!;
    const b = st.objects.get(id)!;
    const k = mc.chain.kinematics(b.s!);
    const seg = mc.chain.segs[k.index].seg;
    const n =
      seg.kind === 'arc'
        ? Math.abs(arcNormalForce(mc.m, ctx.g, 0, seg.radius, k.normal))
        : lineNormalForce(mc.m, ctx.g, k.normal);
    drive += mc.m * gravityDrive(ctx.g, k.tangent);
    maxStatic += seg.mu * n;
  }
  return Math.abs(drive) <= maxStatic;
}

/** lockSlide 组合体停止探针(公共速度归零 → 粘滞或反向启动) */
function lockStopProbe(ctx: Ctx, c: CollisionCtx): EventProbe<BasicSimState> {
  return {
    id: `lockStop:${c.key}`,
    g: (st) => st.objects.get(c.behind)!.v!,
    apply: (st) => {
      const behind = st.objects.get(c.behind)!;
      const ahead = st.objects.get(c.ahead)!;
      if (behind.mode !== 'lockSlide' || ahead.mode !== 'lockSlide') return;
      behind.v = 0;
      ahead.v = 0;
      if (combinedCanHold(ctx, c, st)) {
        behind.mode = 'stick';
        ahead.mode = 'stick';
        rec(st, 'rec:stop', st.t, behind.s!, behind.pos[0], behind.pos[1]);
        return;
      }
      const drive = combinedDrive(ctx, c, st);
      st.extra.set(lockSigmaKey(c), [Math.sign(drive) || 1]);
    },
  };
}
