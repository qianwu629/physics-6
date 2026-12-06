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
/**
 * 推进一个定步长:积分 + 事件检测/定位/跃迁/续积。
 * @returns 步末新状态(入参 state 不被修改)
 */
export declare function stepWithEvents<S extends SimState>(state: S, h: number, ctx: EventContext<S>): S;
//# sourceMappingURL=events.d.ts.map