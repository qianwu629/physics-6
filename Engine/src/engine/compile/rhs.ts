/**
 * 右端函数:按各物体当前体制分派(体制内光滑)。
 * 与旧 compile.ts 单滑块版逐行同构,扩展为按物体表遍历;
 * 耗热/功 aux 槽为全场景共享累加器(各物体速率相加,单物体场景与旧值一致)。
 */
import { chainLockRhs, flightLockRhs, lockPairOf } from '../collision';
import { circuitOf, circuitSlideRhs } from '../circuit';
import { gravityAccel } from '../gravity';
import { pendulumOf, pendulumRhs } from '../pendulum';
import { ropeOf, ropeSlideRhs } from '../rope';
import { springAccel, springTangentForce } from '../spring';
import { stackSlipAccel, stackStickAccel } from '../stack';
import { arcNormalForce, gravityDrive, kineticFriction, lineNormalForce } from '../forces';
import type { BasicSimState } from '../types';
import { KEY_STACK_SIGMA, type Ctx, type MobileCtx } from './ctx';

export function makeRhs(ctx: Ctx): (s: BasicSimState) => number[] {
  const { layout, g, fields, board } = ctx;
  const QT = layout.auxIndex.get('heat:track')!;
  const QB = layout.auxIndex.get('heat:belt')!;
  const QS = layout.auxIndex.get('heat:stack')!;
  const QG = layout.auxIndex.get('heat:ground')!;
  const WM = layout.auxIndex.get('work:motor')!;
  const WF = layout.auxIndex.get('work:field')!;

  function rhsMobile(s: BasicSimState, mc: MobileCtx, out: number[]): void {
    const slots = ctx.layout.byId.get(mc.id)!;
    const [Q, FX, FY] = slots.pos;
    const [U, FVX, FVY] = slots.vel;
    const b = s.objects.get(mc.id)!;
    const mode = b.mode!;
    const q = b.s!;
    const u = b.v!;

    if (mode === 'slide' || mode === 'comoving') {
      const k = mc.chain.kinematics(q);
      const seg = mc.chain.segs[k.index].seg;
      const drive = gravityDrive(g, k.tangent); // 加速度量纲
      if (mode === 'comoving') {
        // 与带共速:u 锁定为带速,静摩擦维持;电机功 = 静摩擦 × 带速
        out[Q] += u;
        out[WM] += -mc.m * drive * seg.belt;
        return;
      }
      // slide
      // 绷紧轻绳:约束加速度 + 张力由线性组解出,写两物体槽位(b 侧分派空操作);
      // 绳松弛或端点脱链时不作用,落回普通 slide
      const rope = ropeOf(ctx, mc.id);
      if (rope && s.extra.get(rope.slackKey)![0] === 0) {
        const ba = s.objects.get(rope.a)!;
        const bb = s.objects.get(rope.b)!;
        if (ba.mode === 'slide' && bb.mode === 'slide') {
          ropeSlideRhs(ctx, rope, s, out, mc.id);
          return;
        }
      }
      // 电磁导轨:回路电流/代数环由 circuit.ts 计算(杆出段回路断开,出力自然归零)
      if (seg.kind === 'rails') {
        const rc = circuitOf(ctx, seg.id);
        if (rc) {
          circuitSlideRhs(ctx, rc, s, out, mc.id);
          return;
        }
      }
      const sigma = s.extra.get(mc.sigmaKey)![0];
      const n =
        seg.kind === 'arc'
          ? arcNormalForce(mc.m, g, u, seg.radius, k.normal)
          : lineNormalForce(mc.m, g, k.normal);
      const f = kineticFriction(seg.mu, n, sigma);
      out[Q] += u;
      // 弹簧力投影到当前切向叠加(comoving 速率锁定带速,不加)
      out[U] += drive + f / mc.m + springTangentForce(ctx, mc.id, s) / mc.m;
      if (seg.kind === 'conveyor') {
        out[QB] += seg.mu * Math.abs(n) * Math.abs(u - seg.belt);
        out[WM] += f * seg.belt;
      } else {
        out[QT] += seg.mu * Math.abs(n) * Math.abs(u);
      }
      return;
    }

    if (mode === 'stack' || mode === 'stackStick' || mode === 'boardOnly') {
      const p = board!.params;
      const bSlots = ctx.layout.byId.get(board!.info.id)!;
      const [XB] = bSlots.pos;
      const [VB] = bSlots.vel;
      const bb = s.objects.get(board!.info.id)!;
      const vB = bb.v!;
      if (mode === 'stack') {
        const a = stackSlipAccel(p, u, vB, s.extra.get(KEY_STACK_SIGMA)![0]);
        out[Q] += u;
        out[U] += a.aU;
        out[XB] += vB;
        out[VB] += a.aVB;
        out[QS] += a.qStackDot;
        out[QG] += a.qGroundDot;
      } else if (mode === 'stackStick') {
        const a = stackStickAccel(p, vB);
        out[Q] += u;
        out[U] += a;
        out[XB] += vB;
        out[VB] += a;
        out[QG] += p.muGround * (p.m + p.boardM) * p.g * Math.abs(vB);
      } else {
        // boardOnly:滑块已离场,木板在地面摩擦下独停。vB > 0 恒成立(进入时保证),
        // 减速度取体制常量 −μ₂g,归零由 stack:boardStop 事件切换。
        // 注意地面正压力只剩木板自重(滑块已离开):Q̇ = μ₂·M·g·vB
        out[XB] += vB;
        out[VB] += vB === 0 ? 0 : -p.muGround * p.g;
        out[QG] += p.muGround * p.boardM * p.g * Math.abs(vB);
      }
      return;
    }

    if (mode === 'lockSlide' || mode === 'lockFlight') {
      // 碰撞粘连组合体(e=0):公共加速度,见 collision.ts
      const c = lockPairOf(ctx, mc.id);
      if (c) {
        if (mode === 'lockSlide') chainLockRhs(ctx, c, s, out, mc.id);
        else flightLockRhs(ctx, c, s, out, mc.id);
      }
      return;
    }

    if (mode === 'pendulum') {
      // 摆体制:q = φ,u = ω;约束加速度见 pendulum.ts
      const p = pendulumOf(ctx, mc.id);
      if (p) pendulumRhs(ctx, p, s, out);
      return;
    }

    if (mode === 'flight') {
      out[FX] += b.vel[0];
      out[FY] += b.vel[1];
      // 重力(可关)+ 各场区加速度 + 弹簧加速度 + 万有引力叠加;E 场功率积分进 WF 槽位(−WF 入账)
      let ax = 0;
      let ay = mc.hasGravity ? -g : 0;
      let wf = 0;
      for (const f of fields) {
        const a = f.accel(b.pos, b.vel, mc.q, mc.m, s);
        ax += a[0];
        ay += a[1];
        wf += f.power(b.pos, b.vel, mc.q, s);
      }
      const sa = springAccel(ctx, mc.id, s);
      const ga = gravityAccel(ctx, mc.id, s);
      out[FVX] += ax + sa[0] + ga[0];
      out[FVY] += ay + sa[1] + ga[1];
      out[WF] += wf;
      return;
    }
    // stick / done:全部冻结
  }

  return (s) => {
    const out = new Array<number>(layout.size).fill(0);
    for (const mc of ctx.mobiles) rhsMobile(s, mc, out);
    return out;
  };
}
