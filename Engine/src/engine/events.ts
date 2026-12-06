/**
 * 事件引擎(设计文档 §2.3 / §3.2 / §8.2)。
 *
 * 单个定步长的语义:
 *   1. 步首对全部事件函数 g(state) 求值,随后试积整个步长,步尾再求值;
 *   2. 符号变化(支持 direction 方向过滤)即候选;
 *   3. 对每个候选从步首状态二分定位事件时刻 t*(确定性保证可回退重积);
 *   4. 回退到步首、重积到最早的事件时刻,同时事件(落在合并窗口内)按 priority
 *      从大到小、再按 id 字典序依次跃迁;
 *   5. 跃迁后在剩余步长内重新检测并续积(等价于 §3.2 的 recompileIfTopologyChanged:
 *      探测器列表每轮从当前状态重新取得,拓扑变化自然生效)。
 *
 * 与 §3.2 伪代码的一点刻意差异:伪代码把本步所有候选都在最早事件时刻 apply;
 * 这里只 apply 同时事件,其余候选在跃迁后的续积中重新检测——因为跃迁可能改变
 * 动力学,原先按旧动力学定出的穿越时刻已失效。事件孤立或同时发生时两者完全一致。
 *
 * 防误触约定:步首 g = 0 的探测器不成为候选(该事件已在上一轮处理),
 * 避免跃迁后贴面状态立即重触;齐诺情形由单步事件轮数上限兜底。
 */

import type { EventProbe, SimState } from './types';

export interface EventContext<S extends SimState = SimState> {
  /** 当前体制下的事件探测器列表(每轮检测重新求值,即"局部重编译") */
  probes(s: S): EventProbe<S>[];
  /** 纯函数积分:从 from 走 dt,返回新状态;from 不被修改 */
  integrate(from: S, dt: number): S;
  /** 二分定位容差 (s),默认 1e-9(设计文档要求 1e-6 s 量级) */
  bisectTol?: number;
  /** 同时事件合并窗口 (s),默认 max(1e-9, 10×bisectTol) */
  coincidenceTol?: number;
  /** 单步事件轮数上限(齐诺保护),默认 32 */
  maxRoundsPerStep?: number;
}

interface FiredProbe<S extends SimState> {
  probe: EventProbe<S>;
  /** 步内局部时刻:距步首的时长 (s) */
  tStar: number;
}

/** 候选判定:返回穿越方向(1 / -1),非候选返回 0。步首 g0 = 0 不触发(贴面防重触)。 */
function crossingDirection(g0: number, g1: number): 1 | -1 | 0 {
  if (g0 === 0) return 0;
  const s0 = Math.sign(g0);
  const s1 = Math.sign(g1);
  if (s0 === s1) return 0;
  return s1 > s0 ? 1 : -1;
}

/** 二分定位:在 [0, h] 内找 g 的穿越时刻。
 *  返回 lo 而非中点:不变式 sign(g(lo)) = sign(g0) 保证落点严格在穿越**前**侧。
 *  若落在穿越后,回退重积的 RK4 末阶段会越界混入新体制的力(权重 1/6),
 *  在接缝这类折点处造成可见能量泄漏。误差 ≤ tol,远优于要求的 1e-6 s 量级。 */
function locateEvent<S extends SimState>(
  probe: EventProbe<S>,
  xPre: S,
  h: number,
  g0: number,
  integrate: (from: S, dt: number) => S,
  tol: number,
): number {
  const s0 = Math.sign(g0);
  let lo = 0;
  let hi = h;
  while (hi - lo > tol) {
    const mid = (lo + hi) / 2;
    const gm = probe.g(integrate(xPre, mid));
    if (gm !== 0 && Math.sign(gm) === s0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * 推进一个定步长:积分 + 事件检测/定位/跃迁/续积。
 * @returns 步末新状态(入参 state 不被修改)
 */
export function stepWithEvents<S extends SimState>(state: S, h: number, ctx: EventContext<S>): S {
  const tol = ctx.bisectTol ?? 1e-9;
  const coinc = ctx.coincidenceTol ?? Math.max(1e-9, tol * 10);
  const maxRounds = ctx.maxRoundsPerStep ?? 32;

  let current = state;
  let remaining = h;

  for (let round = 1; ; round++) {
    const probes = ctx.probes(current);
    const g0 = probes.map((p) => p.g(current));

    const xPre = current;
    const xPost = ctx.integrate(xPre, remaining);

    // 步尾求值,筛选候选并各自定位
    const fired: FiredProbe<S>[] = [];
    for (let i = 0; i < probes.length; i++) {
      const p = probes[i];
      const dir = crossingDirection(g0[i], p.g(xPost));
      if (dir === 0) continue;
      const want = p.direction ?? 0;
      if (want !== 0 && want !== dir) continue;
      fired.push({ probe: p, tStar: locateEvent(p, xPre, remaining, g0[i], ctx.integrate, tol) });
    }

    if (fired.length === 0) return xPost;
    if (round > maxRounds) {
      throw new Error(`事件引擎:单步内事件轮数超过 ${maxRounds}(疑似齐诺/抖动),已中止`);
    }

    // 最早事件时刻;同时事件合并
    fired.sort((a, b) => a.tStar - b.tStar);
    const t0 = fired[0].tStar;
    const simultaneous = fired.filter((f) => f.tStar <= t0 + coinc);

    // 回退重积到事件时刻
    current = ctx.integrate(xPre, t0);
    remaining -= t0;

    // 依次跃迁:priority 大者先,并列按 id 字典序
    simultaneous.sort(
      (a, b) =>
        (b.probe.priority ?? 0) - (a.probe.priority ?? 0) ||
        (a.probe.id < b.probe.id ? -1 : a.probe.id > b.probe.id ? 1 : 0),
    );
    for (const f of simultaneous) {
      f.probe.apply(current);
    }
    // 循环:在剩余步长内以新体制重新检测并续积
  }
}
