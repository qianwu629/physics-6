/**
 * 主循环编排(设计文档 §3.2):
 *   advance(dtReal):acc += dtReal × speed;while acc ≥ H: step(H); acc -= H
 *   step(h):事件引擎推进一个定步长,步末能量审计。
 *
 * 定步长 H(默认 2e-4 s)+ 时间池 ⇒ 任何帧率/倍速下轨迹逐位一致
 * (可复现 = 可教学 = 可测试,见 §8.1)。
 *
 * Scene 是内核的全部输入,后续由编译层(compile.ts)从 DSL 生成:
 *   components — 元件列表(能量审计条目来源);
 *   probes     — 当前体制下的事件探测器列表(每次检测重新求值 = 局部重编译);
 *   vector     — 平坦向量适配器(ODE 组);
 *   initial    — 初始状态(Engine 持有其深拷贝,Scene 本身不被修改)。
 */
import { type EnergyAudit } from './audit';
import type { Component, EventProbe, IntegratorKind, SimState, VectorAdapter } from './types';
export interface Scene<S extends SimState = SimState> {
    /** 元件列表;能量审计按此数组顺序汇总(数组引用在场景生命周期内保持有效,允许原位修改) */
    components: Component<S>[];
    /** 当前体制下的事件探测器列表 */
    probes(s: S): EventProbe<S>[];
    /** 平坦状态向量 ⇆ 结构化状态 的适配器 */
    vector: VectorAdapter<S>;
    /** 积分器选择,默认 'rk4' */
    integrator?: IntegratorKind;
    /** 定步长 (s),默认 2e-4 */
    H?: number;
    /** 初始状态 */
    initial: S;
}
/** 默认定步长 (s),与设计文档 §8.1 一致 */
export declare const DEFAULT_H = 0.0002;
export declare class Engine<S extends SimState = SimState> {
    readonly scene: Scene<S>;
    /** 定步长 (s) */
    readonly H: number;
    /** 当前状态(每步整体替换,请勿在外部持有引用) */
    state: S;
    /** 倍速(0.25–5×,由呈现层控制) */
    speed: number;
    /** 运行/暂停 */
    running: boolean;
    /** 最近一次能量审计(每步刷新) */
    energy: EnergyAudit;
    private acc;
    private readonly kind;
    private readonly auditor;
    constructor(scene: Scene<S>);
    /** 模拟时间 (s) */
    get simTime(): number;
    /** 真实时间入口:按倍速注入时间池,取整推进若干个定步长;暂停时不推进 */
    advance(dtReal: number): void;
    /** 推进一个定步长(含事件处理与步末能量审计);暂停时也可手动调用 */
    step(h: number): void;
    /** 回到初始状态并清空时间池与能量基准;不改变 running/speed */
    reset(): void;
    pause(): void;
    resume(): void;
    /** 从 from 纯函数积分 dt:pack → 定步长积分 → unpack 到新克隆,from 不被修改 */
    private integrateFrom;
}
//# sourceMappingURL=engine.d.ts.map