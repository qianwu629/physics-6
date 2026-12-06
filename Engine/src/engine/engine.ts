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

import { EnergyAuditor, type EnergyAudit } from './audit';
import { stepWithEvents } from './events';
import { rk4Step, semiImplicitEulerStep, type DerivativeFn } from './integrator';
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
export const DEFAULT_H = 2e-4;

export class Engine<S extends SimState = SimState> {
  /** 定步长 (s) */
  readonly H: number;
  /** 当前状态(每步整体替换,请勿在外部持有引用) */
  state: S;
  /** 倍速(0.25–5×,由呈现层控制) */
  speed = 1;
  /** 运行/暂停 */
  running = true;
  /** 最近一次能量审计(每步刷新) */
  energy: EnergyAudit;

  private acc = 0;
  private readonly kind: IntegratorKind;
  private readonly auditor: EnergyAuditor<S>;

  constructor(readonly scene: Scene<S>) {
    this.H = scene.H ?? DEFAULT_H;
    this.kind = scene.integrator ?? 'rk4';
    this.state = scene.initial.clone();
    this.auditor = new EnergyAuditor(scene.components);
    this.energy = this.auditor.measure(this.state);
  }

  /** 模拟时间 (s) */
  get simTime(): number {
    return this.state.t;
  }

  /** 真实时间入口:按倍速注入时间池,取整推进若干个定步长;暂停时不推进 */
  advance(dtReal: number): void {
    if (!this.running || !(dtReal > 0)) return;
    this.acc += dtReal * this.speed;
    while (this.acc >= this.H) {
      this.step(this.H);
      this.acc -= this.H;
    }
  }

  /** 推进一个定步长(含事件处理与步末能量审计);暂停时也可手动调用 */
  step(h: number): void {
    this.state = stepWithEvents(this.state, h, {
      probes: (s) => this.scene.probes(s),
      integrate: (from, dt) => this.integrateFrom(from, dt),
    });
    this.energy = this.auditor.measure(this.state);
  }

  /** 回到初始状态并清空时间池与能量基准;不改变 running/speed */
  reset(): void {
    this.state = this.scene.initial.clone();
    this.acc = 0;
    this.auditor.reset();
    this.energy = this.auditor.measure(this.state);
  }

  pause(): void {
    this.running = false;
  }

  resume(): void {
    this.running = true;
  }

  /** 从 from 纯函数积分 dt:pack → 定步长积分 → unpack 到新克隆,from 不被修改 */
  private integrateFrom(from: S, dt: number): S {
    const vector = this.scene.vector;
    const y0 = vector.pack(from);
    const scratch = from.clone();
    const f: DerivativeFn = (t, y) => {
      scratch.t = t;
      vector.unpack(y, scratch);
      return vector.rhs(scratch);
    };
    const y1 =
      this.kind === 'semiImplicitEuler'
        ? semiImplicitEulerStep(f, from.t, y0, dt, vector.nPos)
        : rk4Step(f, from.t, y0, dt);
    const next = from.clone();
    next.t = from.t + dt;
    vector.unpack(y1, next);
    return next;
  }
}
