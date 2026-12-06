/**
 * 编译层(设计文档 §3 编译层):DSL → 内核 Scene。
 *
 * 职责:
 *   1. 每物体端点邻接建链(chain.ts),获得各自的全局弧长坐标 q;
 *   2. 按场景生成动态状态向量布局(layout.ts),rhs 按各物体当前体制分派(rhs.ts);
 *   3. 生成全部事件探测器(每轮检测从当前状态重新生成 = 局部重编译,probes.ts);
 *   4. 注册能量账条目与考点记录(rec:*,energy.ts)。
 *
 * 状态向量布局:见 layout.ts。旧场景(1 滑块 + 可选 1 木板)产出与旧固定 15 维
 * 布局逐位一致的向量;多物体场景按物体表顺序扩张。
 *
 * 体制(每物体 mode):
 *   slide 链上滑动 / stick 链上静止 / comoving 与带共速 /
 *   stack 板上滑动 / stackStick 板共速整体 / boardOnly 滑块已离场、木板独停 /
 *   flight 抛体(含场中运动:场力编进本体制 rhs) / done 终止。
 *
 * 摩擦方向是体制变量(σ),存放在 state.extra 的 'regime:sigma:<id>' / 'regime:stackSigma',
 * 由事件跃迁设定与翻转,rhs 内恒定——这是事件能被步尾观测到的前提(见 forces.ts)。
 *
 * 注意:Component.forces 在本架构中不被使用——编译层直接把各元件的合力
 * 编进广义坐标 rhs(设计文档 §2.2),能量与考点经 energyTerms/checkpoints 上报。
 */
import { Chain } from '../chain';
import { classifyCircuits } from '../circuit';
import { classifyCollisions, HEAT_COLLISION } from '../collision';
import { validateDSL, type FieldRegionDSL, type SceneDSL } from '../dsl';
import { DEFAULT_H, type Scene } from '../engine';
import { makeField, type Field } from '../fields';
import { classifyGravity, classifyKicks, WORK_KICK } from '../gravity';
import { classifyPendulums } from '../pendulum';
import { classifyRopes, HEAT_ROPE_SNAP } from '../rope';
import { classifySprings } from '../spring';
import type { Segment } from '../segments';
import { makeArc, makeConveyor, makeLine, makeRails } from '../segments';
import { BasicSimState, type VectorAdapter, type Vec2 } from '../types';
import { type BoardInfo, type Ctx, type MobileCtx } from './ctx';
import { derive } from './derive';
import { makeWorld } from './energy';
import { assembleInitial, prepareBoard, prepareMobiles, type MobileInit } from './init';
import { buildLayout } from './layout';
import { makeProbes } from './probes';
import { makeRhs } from './rhs';

export { rec, type BoardInfo, type Ctx, type MobileCtx } from './ctx';
export { buildLayout, AUX_BASE_KEYS, type Layout, type ObjectSlots } from './layout';

export interface SegmentGraphics {
  id: string;
  kind: Segment['kind'];
  mu: number;
  belt: number;
  arcMode: Segment['arcMode'];
  /** 采样折线(圆弧已展开),供 UI 直接绘制 */
  points: Vec2[];
  onChain: boolean;
}

export interface FieldGraphics {
  id: string;
  kind: 'E' | 'B';
  region: FieldRegionDSL;
  E: Vec2;
  B: number;
}

export interface SceneGraphics {
  g: number;
  ground: number;
  segments: SegmentGraphics[];
  fields: FieldGraphics[];
  board: BoardInfo | null;
  sliderM: number;
}

export interface CompileResult {
  scene: Scene<BasicSimState>;
  /** 编译期共享上下文(碰撞对/弹簧/绳等元件表;主要供调试与测试) */
  ctx: Ctx;
  /** 首个运动物体(init[0])的链;纯自由场景为空链 */
  chain: Chain;
  /** 各运动物体的链(按 init 顺序) */
  chains: Map<string, Chain>;
  board: BoardInfo | null;
  graphics: SceneGraphics;
  /** 首个运动物体 id(= dsl.init[0].obj,向后兼容) */
  sliderId: string;
  boardId: string | null;
  /** 全部运动物体 id(init 顺序) */
  mobileIds: string[];
}

/** 采样一段为折线(直线 2 点,圆弧按 64 段) */
function sampleSegment(seg: Segment): Vec2[] {
  if (seg.kind === 'arc') {
    const n = 64;
    const pts: Vec2[] = [];
    for (let i = 0; i <= n; i++) pts.push(seg.nativeKin((seg.length * i) / n).pos);
    return pts;
  }
  return [seg.endpoints[0], seg.endpoints[1]];
}

export function compileScene(raw: unknown): CompileResult {
  const dsl: SceneDSL = validateDSL(raw);
  const g = dsl.env?.g ?? 9.8;
  const ground = dsl.env?.ground ?? 0;

  // ---- 结构 → 段 ----
  const segments: Segment[] = dsl.structures.map((st) => {
    if (st.type === 'arc') {
      return makeArc(st.id, st.center, st.r, st.a0 ?? Math.PI, st.a1 ?? 0, st.mu ?? 0, st.mode ?? 'pipe');
    }
    if (st.type === 'conveyor') {
      return makeConveyor(st.id, st.from, st.to, st.mu ?? 0, st.belt);
    }
    if (st.type === 'rails') {
      return makeRails(st.id, st.from, st.to, st.mu ?? 0, st.B, st.L, st.circuit.R ?? 0, st.circuit.C ?? 0);
    }
    return makeLine(st.id, st.from, st.to, st.mu ?? 0);
  });

  // ---- 场区域 ----
  const fields: Field[] = (dsl.fields ?? []).map(makeField);

  // ---- 每物体初始化(建链 + 体制判定)与板块耦合 ----
  const inits: MobileInit[] = prepareMobiles(dsl, segments, g);
  const board = prepareBoard(dsl, inits, g, ground);
  const mobiles: MobileCtx[] = inits.map((i) => i.mc);
  const mobileIds = mobiles.map((m) => m.id);

  // ---- 碰撞对(显式声明 + 同链自动配对) ----
  const collisions = classifyCollisions(dsl, inits);

  // ---- 弹簧表 ----
  const springs = classifySprings(dsl, inits);

  // ---- 轻绳表 ----
  const ropes = classifyRopes(dsl, inits);

  // ---- 摆表(改写相应 MobileInit 的 mode/q0/u0) ----
  const pendulums = classifyPendulums(dsl, inits, g, ground);

  // ---- 万有引力与变轨冲量 ----
  const gravity = classifyGravity(dsl, inits);
  const kicks = classifyKicks(dsl, inits);

  // ---- 导轨电路表 ----
  const circuits = classifyCircuits(dsl, inits);

  // ---- 布局与上下文 ----
  const extraAux: string[] = [];
  if (collisions.length > 0) extraAux.push(HEAT_COLLISION);
  if (ropes.length > 0 || pendulums.length > 0) extraAux.push(HEAT_ROPE_SNAP);
  if (kicks.length > 0) extraAux.push(WORK_KICK);
  for (const rc of circuits) {
    extraAux.push(rc.qpassKey, rc.jouleKey);
    if (rc.C > 0) extraAux.push(rc.qKey);
  }
  const layout = buildLayout(mobileIds, board?.info.id ?? null, extraAux);
  const ctx: Ctx = { g, ground, layout, mobiles, fields, board, collisions, springs, ropes, pendulums, gravity, kicks, circuits };

  // ---- 初始状态 ----
  const initial = assembleInitial(ctx, inits);

  // ---- 向量适配器(布局表驱动) ----
  const vector: VectorAdapter<BasicSimState> = {
    size: layout.size,
    nPos: layout.nPos,
    pack: (s) => {
      const y = new Array<number>(layout.size);
      for (const o of layout.objects) {
        const b = s.objects.get(o.id)!;
        if (o.role === 'mobile') {
          y[o.pos[0]] = b.s!;
          y[o.pos[1]] = b.pos[0];
          y[o.pos[2]] = b.pos[1];
          y[o.vel[0]] = b.v!;
          y[o.vel[1]] = b.vel[0];
          y[o.vel[2]] = b.vel[1];
        } else {
          y[o.pos[0]] = b.s!;
          y[o.vel[0]] = b.v!;
        }
      }
      for (const key of layout.auxKeys) y[layout.auxIndex.get(key)!] = s.extra.get(key)![0];
      return y;
    },
    unpack: (y, s) => {
      for (const o of layout.objects) {
        const b = s.objects.get(o.id)!;
        if (o.role === 'mobile') {
          b.s = y[o.pos[0]];
          b.pos = [y[o.pos[1]], y[o.pos[2]]];
          b.v = y[o.vel[0]];
          b.vel = [y[o.vel[1]], y[o.vel[2]]];
        } else {
          b.s = y[o.pos[0]];
          b.v = y[o.vel[0]];
        }
      }
      for (const key of layout.auxKeys) s.extra.set(key, [y[layout.auxIndex.get(key)!]]);
      derive(ctx, s);
    },
    rhs: makeRhs(ctx),
  };

  // ---- 图形信息(供 UI 绘制) ----
  const onChain = new Set<string>();
  for (const i of inits) for (const o of i.mc.chain.segs) onChain.add(o.seg.id);
  const primary = mobiles[0]; // 纯光学场景可为空(无运动物体)
  const graphics: SceneGraphics = {
    g,
    ground,
    segments: segments.map((seg) => ({
      id: seg.id,
      kind: seg.kind,
      mu: seg.mu,
      belt: seg.belt,
      arcMode: seg.arcMode,
      points: sampleSegment(seg),
      onChain: onChain.has(seg.id),
    })),
    fields: fields.map((f) => ({ id: f.id, kind: f.kind, region: f.region, E: f.E, B: f.B })),
    board: board?.info ?? null,
    sliderM: primary?.m ?? 0,
  };

  // ---- 自适应步长:简谐/圆周运动 ωH ≤ 1e-3
  // (RK4 每步相对能量误差 O((ωH)⁵),教科书量级 ω 下远低于 1e-6 审计标准) ----
  // B 场圆周 ω = |qB|/m;弹簧 ω = √(k/m_attach),m_attach = 所挂物体最小质量(anchor 弹簧取该物体质量);
  // 摆 ω = √(g/L)(小角频率;大振幅/高速过顶的实际角速度更高,量级相同,余量充足);
  // 引力圆轨道 ω = √(G·M/r³),r 取初始最近距离(见 gravity.ts omegaRef)
  const maxOmegaQOverM = Math.max(0, ...mobiles.map((m) => Math.abs(m.q) / m.m));
  const maxB = Math.max(0, ...fields.filter((f) => f.kind === 'B').map((f) => Math.abs(f.B)));
  const omegaB = maxOmegaQOverM * maxB;
  const massOf = (id: string): number => mobiles.find((m) => m.id === id)!.m;
  const omegaSpring = Math.max(
    0,
    ...springs.map((sp) => Math.sqrt(sp.k / (sp.bId === null ? massOf(sp.a) : Math.min(massOf(sp.a), massOf(sp.bId))))),
  );
  const omegaPend = Math.max(0, ...pendulums.map((p) => Math.sqrt(g / p.L)));
  const omegaGrav = gravity?.omegaRef ?? 0;
  const omegaMax = Math.max(omegaB, omegaSpring, omegaPend, omegaGrav);
  const H = omegaMax * DEFAULT_H > 1e-3 ? 1e-3 / omegaMax : undefined;

  return {
    scene: {
      components: [makeWorld(ctx)],
      probes: makeProbes(ctx),
      vector,
      initial,
      integrator: 'rk4',
      ...(H !== undefined ? { H } : {}),
    },
    ctx,
    chain: primary?.chain ?? new Chain([]),
    chains: new Map(mobiles.map((m) => [m.id, m.chain])),
    board: board?.info ?? null,
    graphics,
    sliderId: primary?.id ?? '',
    boardId: board?.info.id ?? null,
    mobileIds,
  };
}
