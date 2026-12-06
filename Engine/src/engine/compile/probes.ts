/**
 * 事件探测器工厂(每轮按当前体制重新生成 = 局部重编译)。
 * 与旧 compile.ts 单滑块版逐行同构,参数化到物体表:
 *   - 探针 id 加物体前缀保证跨物体唯一(探针 id 不进入状态,仅影响同时事件排序);
 *   - rec:* 记录键保持旧名不变(单物体场景记录逐位一致;多物体场景按事件时序交错追加)。
 */
import { collisionProbes, lockPairOf } from '../collision';
import { railProbes } from '../circuit';
import { fieldBoundaryProbe, fieldTimeProbes } from '../fields';
import { kickProbes } from '../gravity';
import { pendulumProbes } from '../pendulum';
import { ropeProbes } from '../rope';
import { springProbes } from '../spring';
import { arcNormalForce, canHoldStatic, contactForce, gravityDrive, lineNormalForce } from '../forces';
import { shouldLandImmediately } from '../projectile';
import { canStickStack } from '../stack';
import type { Segment } from '../segments';
import { BasicSimState, type EventProbe } from '../types';
import { KEY_STACK_SIGMA, rec, type Ctx, type MobileCtx } from './ctx';
import { derive } from './derive';

export function makeProbes(ctx: Ctx): (s: BasicSimState) => EventProbe<BasicSimState>[] {
  const { g, ground, board } = ctx;

  /** 落地结算:动能全部转为耗热(完全非弹性碰撞),随后终止 */
  function landNow(s: BasicSimState, objId: string): void {
    const b = s.objects.get(objId)!;
    const ke = 0.5 * b.m * (b.vel[0] * b.vel[0] + b.vel[1] * b.vel[1]);
    s.extra.set('heat:land', [s.extra.get('heat:land')![0] + ke]);
    b.pos = [b.pos[0], ground];
    b.vel = [0, 0];
    b.v = 0;
    b.mode = 'done';
    rec(s, 'rec:land', s.t, b.pos[0], ground);
  }

  /** 进入抛体(或贴地直接终止) */
  function enterFlight(s: BasicSimState, objId: string, recKey: string, recVals: number[]): void {
    const b = s.objects.get(objId)!;
    rec(s, recKey, ...recVals);
    if (shouldLandImmediately(b.pos[1], b.vel[1], ground)) {
      landNow(s, objId);
      return;
    }
    b.mode = 'flight';
  }

  /** 到达链端(board.topId 且右端 → 板块体制;其余 → 抛体/落地) */
  function chainEndApply(mc: MobileCtx, end: -1 | 1) {
    return (s: BasicSimState) => {
      const b = s.objects.get(mc.id)!;
      // 碰撞粘连(lockSlide)物体到链端:先解锁(搭档回到 slide),再按单物体处理
      if (b.mode === 'lockSlide') {
        const c = lockPairOf(ctx, mc.id);
        if (c) {
          const partnerId = c.behind === mc.id ? c.ahead : c.behind;
          const pb = s.objects.get(partnerId)!;
          if (pb.mode === 'lockSlide') {
            const pmc = ctx.mobiles.find((m) => m.id === partnerId)!;
            pb.mode = 'slide';
            s.extra.set(pmc.sigmaKey, [Math.sign(pb.v!) || 1]);
          }
        }
        b.mode = 'slide';
        s.extra.set(mc.sigmaKey, [Math.sign(b.v!) || 1]);
      }
      if (b.mode !== 'slide' && b.mode !== 'comoving') return;
      if (board && mc.id === board.topId && end === 1) {
        // 进入板块体制:q 语义切换为绝对 x
        const uEntry = b.vel[0]; // 水平速度(链端切向已校验水平)
        rec(s, 'rec:exit', s.t, b.s!, b.v!);
        if (uEntry <= 0) {
          landNow(s, mc.id);
          return;
        }
        b.mode = 'stack';
        b.s = board.info.x0;
        b.v = uEntry;
        s.extra.set(KEY_STACK_SIGMA, [1]);
        const bb = s.objects.get(board.info.id)!;
        bb.mode = 'active';
        bb.s = board.info.x0;
        bb.v = 0;
        derive(ctx, s);
        rec(s, 'rec:stackEnter', s.t, uEntry);
        return;
      }
      rec(s, 'rec:exit', s.t, b.s!, b.v!);
      enterFlight(s, mc.id, 'rec:exitFlight', [s.t, b.pos[0], b.pos[1], b.vel[0], b.vel[1]]);
    };
  }

  /** 单物体探针组(按该物体当前体制) */
  function probesOf(mc: MobileCtx, s: BasicSimState): EventProbe<BasicSimState>[] {
    const id = mc.id;
    const b = s.objects.get(id)!;
    const mode = b.mode!;
    const list: EventProbe<BasicSimState>[] = [];

    if (mode === 'slide' || mode === 'comoving') {
      const joints = mc.chain.joints();
      // 内部接缝:精确切分积分 + 体制/σ 刷新(传送带共速吸附)+ 记录
      joints.forEach((jq, i) => {
        list.push({
          id: `${id}/joint:${i}`,
          priority: 10,
          g: (st) => st.objects.get(id)!.s! - jq,
          apply: (st) => {
            const bb = st.objects.get(id)!;
            if (bb.mode !== 'slide' && bb.mode !== 'comoving') return;
            rec(st, 'rec:joint', st.t, jq, bb.v!);
            // 吸附到接缝的运动方向侧:二分定位可能把状态落在界前 ε 处,
            // 不吸附则剩余积分跨折点混积(RK4 把两段加速度加权平均 → 能量泄漏),
            // 且同一物理穿越会被二次触发(双重记录)。吸附误差 1e-12 m,可忽略。
            bb.s = jq + Math.sign(bb.v!) * 1e-12;
            // 越过接缝后按新段刷新体制(运动方向侧)
            const k = mc.chain.kinematics(jq + Math.sign(bb.v!) * 1e-9);
            const seg = mc.chain.segs[k.index].seg;
            const drive = mc.m * gravityDrive(g, k.tangent);
            if (seg.kind === 'conveyor') {
              const n = lineNormalForce(mc.m, g, k.normal);
              const vRel = bb.v! - seg.belt;
              if (Math.abs(vRel) <= 1e-9 && canHoldStatic(seg.mu, n, drive)) {
                bb.mode = 'comoving';
                bb.v = seg.belt;
                rec(st, 'rec:comoving', st.t, seg.belt);
                return;
              }
              st.extra.set(mc.sigmaKey, [vRel !== 0 ? Math.sign(vRel) : Math.sign(drive) || 1]);
            } else {
              st.extra.set(mc.sigmaKey, [bb.v! !== 0 ? Math.sign(bb.v!) : Math.sign(drive) || 1]);
            }
            bb.mode = 'slide';
          },
        });
      });
      // 链端
      list.push({
        id: `${id}/chainEnd:right`,
        priority: 20,
        direction: 1,
        g: (st) => st.objects.get(id)!.s! - mc.chain.length,
        apply: chainEndApply(mc, 1),
      });
      list.push({
        id: `${id}/chainEnd:left`,
        priority: 20,
        direction: -1,
        g: (st) => st.objects.get(id)!.s!,
        apply: chainEndApply(mc, -1),
      });
    }

    if (mode === 'slide') {
      const k = mc.chain.kinematics(b.s!);
      const seg = mc.chain.segs[k.index].seg;
      // 速度归零(摩擦停点)。传送带上 u=0 无物理意义(摩擦由 vRel 决定),不生成。
      if (seg.kind !== 'conveyor' && seg.mu > 0) {
        list.push({
          id: `${id}/stop`,
          g: (st) => st.objects.get(id)!.v!,
          apply: (st) => {
            const bb = st.objects.get(id)!;
            if (bb.mode !== 'slide') return;
            const kk = mc.chain.kinematics(bb.s!);
            const cur = mc.chain.segs[kk.index].seg;
            if (cur.kind === 'conveyor') return;
            const n =
              cur.kind === 'arc'
                ? Math.abs(arcNormalForce(mc.m, g, 0, cur.radius, kk.normal))
                : lineNormalForce(mc.m, g, kk.normal);
            const drive = mc.m * gravityDrive(g, kk.tangent);
            bb.v = 0;
            if (canHoldStatic(cur.mu, n, drive)) {
              bb.mode = 'stick';
              rec(st, 'rec:stop', st.t, bb.s!, bb.pos[0], bb.pos[1]);
            } else {
              // 粘不住:反向启动,摩擦方向随新运动方向翻转
              st.extra.set(mc.sigmaKey, [Math.sign(drive) || 1]);
            }
          },
        });
      }
      // 传送带共速
      if (seg.kind === 'conveyor') {
        list.push({
          id: `${id}/comoving`,
          g: (st) => st.objects.get(id)!.v! - seg.belt,
          apply: (st) => {
            const bb = st.objects.get(id)!;
            if (bb.mode !== 'slide') return;
            const kk = mc.chain.kinematics(bb.s!);
            const n = lineNormalForce(mc.m, g, kk.normal);
            const drive = mc.m * gravityDrive(g, kk.tangent);
            bb.v = seg.belt;
            if (canHoldStatic(seg.mu, n, drive)) {
              bb.mode = 'comoving';
              rec(st, 'rec:comoving', st.t, seg.belt);
            } else {
              // 粘不住(斜带):相对运动换向,σ 翻转
              st.extra.set(mc.sigmaKey, [Math.sign(drive) || 1]);
            }
          },
        });
      }
      // 圆弧脱离(力判据)与圆弧顶点考点
      if (seg.kind === 'arc') {
        if (seg.arcMode !== 'pipe') {
          list.push({
            id: `${id}/detach:${seg.id}`,
            direction: -1,
            g: (st) => {
              const bb = st.objects.get(id)!;
              if (bb.mode !== 'slide') return 1; // 已不在链上,不再触发
              const kk = mc.chain.kinematics(bb.s!);
              const cur = mc.chain.segs[kk.index].seg;
              if (cur.id !== seg.id) return 1;
              const nC = arcNormalForce(mc.m, g, bb.v!, cur.radius, kk.normal);
              return contactForce(cur.arcMode, nC);
            },
            apply: (st) => {
              const bb = st.objects.get(id)!;
              if (bb.mode !== 'slide') return;
              rec(st, `rec:detach:${seg.id}`, st.t, bb.pos[0], bb.pos[1], bb.vel[0], bb.vel[1]);
              enterFlight(st, id, `rec:detachFlight:${seg.id}`, [
                st.t,
                bb.pos[0],
                bb.pos[1],
                bb.vel[0],
                bb.vel[1],
              ]);
            },
          });
        }
        // 顶点考点(θ = π/2 在弧内部时)
        const topLocal = topLocalS(seg);
        if (topLocal !== null) {
          const oriented = mc.chain.segs.find((o) => o.seg.id === seg.id)!;
          const qTop = oriented.flip
            ? oriented.offset + seg.length - topLocal
            : oriented.offset + topLocal;
          list.push({
            id: `${id}/arcTop:${seg.id}`,
            priority: -10,
            g: (st) => st.objects.get(id)!.s! - qTop,
            apply: (st) => {
              const bb = st.objects.get(id)!;
              if (bb.mode !== 'slide' && bb.mode !== 'comoving') return;
              const kk = mc.chain.kinematics(qTop);
              const n = arcNormalForce(mc.m, g, bb.v!, seg.radius, kk.normal);
              rec(st, `rec:arcTop:${seg.id}`, st.t, bb.v!, n);
              // 同接缝:吸附防重触/防混积
              bb.s = qTop + Math.sign(bb.v!) * 1e-12;
            },
          });
        }
      }
    }

    if (mode === 'stack' && board && id === board.topId) {
      const p = board.params;
      const bid = board.info.id;
      // 共速(滑块减速、木板加速,v_rel 由正转负)
      list.push({
        id: `${id}/stack:comoving`,
        direction: -1,
        g: (st) => st.objects.get(id)!.v! - st.objects.get(bid)!.v!,
        apply: (st) => {
          const bb = st.objects.get(id)!;
          if (bb.mode !== 'stack') return;
          const bd = st.objects.get(bid)!;
          if (Math.abs(bb.v!) <= 1e-12 && Math.abs(bd.v!) <= 1e-12) {
            // 滑块停在静止木板上(地面静摩擦始终压住的情形)
            bb.mode = 'done';
            bd.mode = 'done';
            rec(st, 'rec:boardDone', st.t, bd.s!, bd.s! - board.info.x0);
            return;
          }
          if (canStickStack(p)) {
            const v = bd.v!;
            bb.mode = 'stackStick';
            bb.v = v; // 锁定共速
            rec(st, 'rec:stackComoving', st.t, v);
          } else {
            // 粘不住(μ₁<μ₂ 的退化情形):相对运动换向,σ 翻转
            const cur = st.extra.get(KEY_STACK_SIGMA)![0];
            st.extra.set(KEY_STACK_SIGMA, [-cur]);
          }
        },
      });
      // 滑出板右端
      list.push({
        id: `${id}/stack:slideOff`,
        direction: 1,
        g: (st) => st.objects.get(id)!.s! - st.objects.get(bid)!.s! - board.info.length,
        apply: (st) => {
          const bb = st.objects.get(id)!;
          if (bb.mode !== 'stack') return;
          const bd = st.objects.get(bid)!;
          rec(st, 'rec:slideOff', st.t, bb.s!, bb.v!);
          landNow(st, id);
          if (Math.abs(bd.v!) > 1e-12) {
            bb.mode = 'boardOnly'; // 木板还在动,进入木板独停体制
          } else {
            bd.mode = 'done';
            rec(st, 'rec:boardDone', st.t, bd.s!, bd.s! - board.info.x0);
          }
        },
      });
    }

    if (mode === 'stackStick' && board && id === board.topId) {
      const bid = board.info.id;
      list.push({
        id: `${id}/stack:stickStop`,
        direction: -1,
        g: (st) => st.objects.get(bid)!.v!,
        apply: (st) => {
          const bb = st.objects.get(id)!;
          if (bb.mode !== 'stackStick') return;
          const bd = st.objects.get(bid)!;
          bb.v = 0;
          bd.v = 0;
          bb.mode = 'done';
          bd.mode = 'done';
          rec(st, 'rec:boardDone', st.t, bd.s!, bd.s! - board.info.x0);
        },
      });
    }

    if (mode === 'boardOnly' && board && id === board.topId) {
      const bid = board.info.id;
      list.push({
        id: `${id}/stack:boardStop`,
        direction: -1,
        g: (st) => st.objects.get(bid)!.v!,
        apply: (st) => {
          const bb = st.objects.get(id)!;
          if (bb.mode !== 'boardOnly') return;
          const bd = st.objects.get(bid)!;
          bd.v = 0;
          bb.mode = 'done';
          bd.mode = 'done';
          rec(st, 'rec:boardDone', st.t, bd.s!, bd.s! - board.info.x0);
        },
      });
    }

    if (mode === 'flight' || mode === 'lockFlight') {
      // 场区边界穿越(精确切步;apply 只记录 + 吸附,不改体制)
      if (mode === 'flight') for (const f of ctx.fields) list.push(fieldBoundaryProbe(id, f));
      list.push({
        id: `${id}/land`,
        direction: -1,
        g: (st) => st.objects.get(id)!.pos[1] - ground,
        apply: (st) => {
          const bb = st.objects.get(id)!;
          if (bb.mode !== 'flight' && bb.mode !== 'lockFlight') return;
          // 粘连组合体落地:搭档一并结算
          if (bb.mode === 'lockFlight') {
            const c = lockPairOf(ctx, id);
            if (c) {
              const partnerId = c.behind === id ? c.ahead : c.behind;
              const pb = st.objects.get(partnerId)!;
              if (pb.mode === 'lockFlight') landNow(st, partnerId);
            }
          }
          landNow(st, id);
        },
      });
    }

    return list;
  }

  return (s) => {
    const list: EventProbe<BasicSimState>[] = [];
    for (const mc of ctx.mobiles) list.push(...probesOf(mc, s));
    // 碰撞对探针(跨物体,与体制无关:g 始终可求值,apply 内按体制守卫)
    list.push(...collisionProbes(ctx));
    // 弹簧探针(oneWay 折点切步 + 极值考点;同样与体制无关、apply 内守卫)
    list.push(...springProbes(ctx));
    // 轻绳探针(紧→松张力判据 / 松→紧绷紧冲量)
    list.push(...ropeProbes(ctx));
    // 摆探针(顶/底点考点;绳摆另有松弛与绷紧)
    list.push(...pendulumProbes(ctx));
    // 变轨冲量探针(时间探针,单调防重触)
    list.push(...kickProbes(ctx));
    // 导轨稳态探针(|dI/dt| 下穿阈值记录一次)
    list.push(...railProbes(ctx));
    // 方波场翻转切步探针(场级时间事件)
    list.push(...fieldTimeProbes(ctx.fields));
    return list;
  };
}

/** 圆弧顶点(θ=π/2)的局部弧长;顶点不在弧内部(单调弧)返回 null */
function topLocalS(seg: Segment): number | null {
  if (seg.kind !== 'arc') return null;
  const top = Math.PI / 2;
  const lo = Math.min(seg.a0, seg.a1);
  const hi = Math.max(seg.a0, seg.a1);
  if (top <= lo || top >= hi) return null;
  return Math.abs(top - seg.a0) * seg.radius;
}
