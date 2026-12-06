/**
 * 初始化(每物体独立):建链、初始体制与摩擦方向 σ 判定、初始状态装配。
 * 逻辑与旧 compile.ts 单滑块版逐行同构,参数化到物体表。
 */
import { buildChain, Chain } from '../chain';
import type { SceneDSL } from '../dsl';
import { arcNormalForce, canHoldStatic, gravityDrive, lineNormalForce } from '../forces';
import { pendulumInitFlush } from '../pendulum';
import { ropeSlack0 } from '../rope';
import type { Segment } from '../segments';
import { BasicSimState, type Vec2 } from '../types';
import { KEY_STACK_SIGMA, sigmaKeyOf, type BoardCtx, type Ctx, type MobileCtx } from './ctx';
import { derive } from './derive';

export interface MobileInit {
  mc: MobileCtx;
  /** 初始广义坐标/速度(自由初始化为 0) */
  q0: number;
  u0: number;
  mode: string;
  sigma: number;
  /** 自由初始化:初始位形直接给定 */
  free: boolean;
  freePos?: Vec2;
  freeVel?: Vec2;
}

/** 逐物体建链 + 初始体制判定(dsl.init 顺序) */
export function prepareMobiles(dsl: SceneDSL, segments: Segment[], g: number): MobileInit[] {
  const boardId = dsl.couplings?.[0]?.bottom ?? null;
  const objMeta = new Map(dsl.objects.map((o) => [o.id, o]));

  // init 覆盖性校验:每个非木板物体恰好一条初始条件
  const seen = new Set<string>();
  for (const i of dsl.init) {
    if (i.obj === boardId) throw new Error(`场景校验失败:木板「${i.obj}」不需要初始条件(由板块耦合管理)`);
    if (seen.has(i.obj)) throw new Error(`场景校验失败:物体「${i.obj}」有重复的初始条件`);
    seen.add(i.obj);
  }
  for (const o of dsl.objects) {
    if (o.id !== boardId && !seen.has(o.id)) {
      throw new Error(`场景校验失败:物体「${o.id}」缺少初始条件(init 须覆盖每个非木板物体)`);
    }
  }

  return dsl.init.map((init) => {
    const meta = objMeta.get(init.obj)!;
    const mc: MobileCtx = {
      id: meta.id,
      m: meta.m,
      q: meta.q ?? 0,
      hasGravity: meta.gravity !== false,
      chain: new Chain([]),
      sigmaKey: sigmaKeyOf(meta.id),
    };

    if ('at' in init) {
      // 自由初始化:直接进入 flight(场中运动场景;不与链/板块耦合)
      return { mc, q0: 0, u0: 0, mode: 'flight', sigma: 1, free: true, freePos: init.at, freeVel: init.vel };
    }

    const built = buildChain(segments, init.on);
    mc.chain = built.chain;
    const initSeg = segments.find((s) => s.id === init.on)!;
    if (init.s < 0 || init.s > initSeg.length) {
      throw new Error(
        `场景校验失败:init 中 s=${init.s} 超出结构「${init.on}」长度 [0, ${initSeg.length}]`,
      );
    }
    const initOriented = built.chain.segs.find((o) => o.seg.id === init.on)!;
    const q0 = initOriented.flip ? initOriented.offset + initSeg.length - init.s : initOriented.offset + init.s;
    let u0 = initOriented.flip ? -init.v : init.v;

    // 初始体制与 σ(与旧版判定逐行一致)
    let mode: string;
    let sigma: number;
    const k = built.chain.kinematics(q0);
    const seg = built.chain.segs[k.index].seg;
    const drive = mc.m * gravityDrive(g, k.tangent);
    if (seg.kind === 'conveyor') {
      const vRel = u0 - seg.belt;
      const n = lineNormalForce(mc.m, g, k.normal);
      if (Math.abs(vRel) <= 1e-9 && canHoldStatic(seg.mu, n, drive)) {
        mode = 'comoving';
        sigma = 1;
        u0 = seg.belt; // 共速体制速率锁定为带速
      } else {
        mode = 'slide';
        sigma = vRel !== 0 ? Math.sign(vRel) : Math.sign(drive) || 1;
      }
    } else if (u0 !== 0) {
      mode = 'slide';
      sigma = Math.sign(u0);
    } else {
      const n =
        seg.kind === 'arc'
          ? Math.abs(arcNormalForce(mc.m, g, 0, seg.radius, k.normal))
          : lineNormalForce(mc.m, g, k.normal);
      if (seg.mu > 0 && canHoldStatic(seg.mu, n, drive)) {
        mode = 'stick';
        sigma = 1;
      } else {
        mode = 'slide';
        sigma = Math.sign(drive) || 1;
      }
    }
    return { mc, q0, u0, mode, sigma, free: false };
  });
}

/** 板块耦合:板位必须贴 top 滑块链的终点端、该端切向水平、板面与地面同高 */
export function prepareBoard(
  dsl: SceneDSL,
  inits: MobileInit[],
  g: number,
  ground: number,
): BoardCtx | null {
  const stack = dsl.couplings?.[0] ?? null;
  if (!stack) return null;
  const topInit = inits.find((i) => i.mc.id === stack.top);
  if (!topInit) throw new Error(`场景校验失败:couplings[0].top 必须是带初始条件的滑块「${stack.top}」`);
  if (topInit.free) throw new Error('场景校验失败:自由初始化(at/vel)暂不支持板块耦合');

  const chain = topInit.mc.chain;
  const [pStart, pEnd] = chain.ends();
  const at = stack.boardAt;
  if (Math.hypot(pEnd[0] - at[0], pEnd[1] - at[1]) > 1e-3) {
    throw new Error(
      `场景校验失败:boardAt (${at[0]}, ${at[1]}) 必须位于链的终点端附近(链端:(${pStart[0].toFixed(3)}, ${pStart[1].toFixed(3)}) 与 (${pEnd[0].toFixed(3)}, ${pEnd[1].toFixed(3)});v1 暂只支持终点端)`,
    );
  }
  if (Math.abs(chain.kinematics(chain.length).tangent[1]) > 1e-6) {
    throw new Error('场景校验失败:板块耦合仅支持水平轨道的链端(链接端切向不水平)');
  }
  if (Math.abs(at[1] - ground) > 1e-9) {
    throw new Error('场景校验失败:v1 要求木板面与地面同高(boardAt[1] 须等于 env.ground)');
  }
  const boardM = dsl.objects.find((o) => o.id === stack.bottom)!.m;
  return {
    info: {
      id: stack.bottom,
      m: boardM,
      x0: at[0],
      y: at[1],
      length: stack.boardLength,
      muTop: stack.mu,
      muGround: stack.ground.mu,
    },
    params: { m: topInit.mc.m, boardM, muTop: stack.mu, muGround: stack.ground.mu, g },
    topId: stack.top,
  };
}

/** 装配初始状态(objects Map 插入序 = init 顺序,木板殿后;extra 置零 + σ 键) */
export function assembleInitial(ctx: Ctx, inits: MobileInit[]): BasicSimState {
  const initial = new BasicSimState();
  for (const i of inits) {
    initial.objects.set(
      i.mc.id,
      i.free
        ? { m: i.mc.m, pos: [i.freePos![0], i.freePos![1]], vel: [i.freeVel![0], i.freeVel![1]], structure: undefined, s: i.q0, v: i.u0, mode: i.mode }
        : { m: i.mc.m, pos: [0, 0], vel: [0, 0], structure: undefined, s: i.q0, v: i.u0, mode: i.mode },
    );
  }
  if (ctx.board) {
    const b = ctx.board.info;
    initial.objects.set(b.id, { m: b.m, pos: [b.x0, b.y], vel: [0, 0], s: b.x0, v: 0, mode: 'idle' });
  }
  for (const key of ctx.layout.auxKeys) initial.extra.set(key, [0]);
  for (const i of inits) initial.extra.set(i.mc.sigmaKey, [i.sigma]);
  initial.extra.set(KEY_STACK_SIGMA, [1]);
  // 方波调制场的首次翻转调度(>t=0 的最近翻转时刻)
  for (const f of ctx.fields) {
    if (f.flipSchedule) initial.extra.set(f.flipSchedule.key, [f.flipSchedule.next(0)]);
  }
  derive(ctx, initial);
  // 轻绳体制变量(0 绷紧 / 1 松弛)须在 derive 之后判定:位置与弹簧力依赖派生位形
  for (const r of ctx.ropes) initial.extra.set(r.slackKey, [ropeSlack0(ctx, r, initial) ? 1 : 0]);
  // 摆初始绷紧冲量(outward-at-L 初始化)入账与记录(t = 0)
  pendulumInitFlush(ctx, initial);
  return initial;
}
