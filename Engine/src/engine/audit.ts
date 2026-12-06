/**
 * 能量审计器(设计文档 §9.1)。
 * 每个元件通过 energyTerms 自己申报能量去向(动能/势能/耗散/储能),
 * 审计器只负责汇总:total = Σ 全部条目;守恒残差 = total − initialTotal。
 * 耗散条目(摩擦热、焦耳热)以正值累计,因此理想场景 total 应守恒。
 *
 * 确定性:按 components 数组顺序、各元件条目申报顺序固定求和;
 * 条目键以元件 id 命名空间隔离(`${componentId}:${term}`)。
 */

import type { Component, SimState } from './types';

export interface EnergyAudit {
  /** 最近一次汇总的条目快照(键为 `${componentId}:${term}`) */
  terms: Record<string, number>;
  /** Σ terms(固定求和顺序) */
  total: number;
  /** 首次(或 reset 后首次)汇总时的 total */
  initialTotal: number;
  /** total − initialTotal */
  residual: number;
  /** residual / max(|initialTotal|, ε)。守恒场景应 < 1e-6,超差即报 bug */
  relResidual: number;
}

export class EnergyAuditor<S extends SimState = SimState> {
  private initial: number | null = null;

  constructor(private readonly components: Component<S>[]) {}

  /** 清除基准总账(Engine.reset 时调用,下一次 measure 重新锁定) */
  reset(): void {
    this.initial = null;
  }

  /** 汇总当前状态的能量账 */
  measure(s: S): EnergyAudit {
    const terms: Record<string, number> = {};
    let total = 0;
    for (const c of this.components) {
      const declared = c.energyTerms(s);
      for (const key of Object.keys(declared)) {
        terms[`${c.id}:${key}`] = declared[key];
        total += declared[key];
      }
    }
    if (this.initial === null) this.initial = total;
    const residual = total - this.initial;
    return {
      terms,
      total,
      initialTotal: this.initial,
      residual,
      relResidual: residual / Math.max(Math.abs(this.initial), Number.EPSILON),
    };
  }
}
