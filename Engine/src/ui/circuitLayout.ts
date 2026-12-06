/**
 * 电路节点坐标布局(UI 侧):支路的 from/to 是字符串节点名,坐标存场景 JSON 顶层
 * `uiLayout` 键——validateDSL 只读取已知键、未知顶层键静默忽略(不报错),
 * 因此 uiLayout 随场景 JSON 持久化/导入导出,力学编译不受影响。
 * 无布局信息的节点按名字序自动网格排布(2 m 间距)。
 */
import type { SceneDSL } from '../engine/dsl';
import type { Vec2 } from '../engine/types';

export interface UiLayout {
  circuitNodes?: Record<string, Vec2>;
}

/** 带 UI 布局的场景 DSL(validateDSL 忽略 uiLayout,不做校验) */
export type DslWithLayout = SceneDSL & { uiLayout?: UiLayout };

export function getLayout(dsl: SceneDSL): UiLayout {
  return (dsl as DslWithLayout).uiLayout ?? {};
}

export function setCircuitNode(dsl: SceneDSL, name: string, pos: Vec2): void {
  const d = dsl as DslWithLayout;
  d.uiLayout = d.uiLayout ?? {};
  d.uiLayout.circuitNodes = d.uiLayout.circuitNodes ?? {};
  d.uiLayout.circuitNodes[name] = pos;
}

/** 电路全部节点名(gnd 在前,其余按名字序;确定性) */
export function circuitNodeNames(dsl: SceneDSL): string[] {
  const set = new Set<string>();
  for (const b of dsl.circuit?.branches ?? []) {
    set.add(b.from);
    set.add(b.to);
  }
  const rest = [...set].filter((n) => n !== 'gnd').sort();
  return set.has('gnd') ? ['gnd', ...rest] : rest;
}

/** 节点坐标:布局表优先;缺省自动网格(gnd 起,4 列 × 2 m) */
export function circuitNodePos(dsl: SceneDSL, name: string): Vec2 {
  const laid = getLayout(dsl).circuitNodes?.[name];
  if (laid) return laid;
  const names = circuitNodeNames(dsl);
  const i = Math.max(0, names.indexOf(name));
  return [(i % 4) * 2, -Math.floor(i / 4) * 2];
}

/** 下一个自由节点名(n0、n1…跳过 gnd 与既有名) */
export function nextNodeName(dsl: SceneDSL): string {
  const used = new Set(circuitNodeNames(dsl));
  for (let k = 0; ; k++) {
    const name = `n${k}`;
    if (!used.has(name)) return name;
  }
}
