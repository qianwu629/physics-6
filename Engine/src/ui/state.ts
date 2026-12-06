/**
 * 编辑器中央状态:可编辑 DSL、选择、工具、编译产物与 Engine 实例。
 * 所有修改经 mutate() 进入:立即重编译、重建 Engine(暂停在 t=0)、持久化、广播。
 * 独立子系统(光学/热学/电路/变压器)为代数求解:rebuild 时各求解一次并缓存结果。
 */
import { solveCircuit, type CircuitSolution } from '../dcircuit/index';
import { compileScene, type CompileResult } from '../engine/compile';
import { validateDSL, type SceneDSL } from '../engine/dsl';
import { Engine } from '../engine/engine';
import type { BasicSimState, Vec2 } from '../engine/types';
import type { RayResult } from '../optics/index';
import { traceOptics } from '../optics/index';
import type { ThermalResult } from '../thermal/index';
import { evalThermal } from '../thermal/index';
import type { TransformerResult, TransmissionResult } from '../transformer/index';
import { evalTransformer, evalTransmission } from '../transformer/index';
import { PRESET_HUZHOU } from './presets';

export type Tool =
  | 'select'
  | 'track'
  | 'arc'
  | 'conveyor'
  | 'board'
  | 'slider'
  | 'fieldE'
  | 'fieldB'
  | 'spring'
  | 'rope'
  | 'pendulum'
  | 'gravity'
  | 'rails'
  | 'medium'
  | 'light'
  | 'resistor'
  | 'source'
  | 'ammeter'
  | 'voltmeter'
  | 'switch';

export type Selection =
  | { kind: 'structure'; id: string }
  | { kind: 'board'; id: string }
  | { kind: 'slider'; id: string }
  | { kind: 'field'; id: string }
  | { kind: 'spring'; id: string }
  | { kind: 'rope'; id: string }
  | { kind: 'pendulum'; id: string }
  | { kind: 'gravity'; id: string }
  | { kind: 'medium'; id: string }
  | { kind: 'ray'; index: number }
  | { kind: 'branch'; id: string }
  | null;

/** 子系统求解缓存(随 DSL 变更重算;错误独立展示) */
export interface SubResults {
  optics: { result: RayResult[] } | { error: string } | null;
  thermal: { result: ThermalResult } | { error: string } | null;
  circuit: { result: CircuitSolution } | { error: string } | null;
  transformer: { result: TransformerResult } | { error: string } | null;
  transmission: { result: TransmissionResult } | { error: string } | null;
}

/** 物体显示调色板(循环;首个保持既有滑块蓝) */
export const OBJECT_PALETTE = ['#5ec1ff', '#ffd75e', '#7de08a', '#c79bff', '#ff8a5e', '#6cc7ff', '#f47fb8', '#9aa4b8'];

/** 物体 id → 调色板颜色(按 dsl.objects 顺序,木板不占位) */
export function objectColor(dsl: SceneDSL, objId: string, boardId: string | null): string {
  const ids = dsl.objects.filter((o) => o.id !== boardId).map((o) => o.id);
  const i = ids.indexOf(objId);
  return OBJECT_PALETTE[(i < 0 ? 0 : i) % OBJECT_PALETTE.length];
}

export interface AppState {
  dsl: SceneDSL;
  tool: Tool;
  selection: Selection;
  compiled: CompileResult | null;
  engine: Engine<BasicSimState> | null;
  compileError: string | null;
  /** 子系统求解结果(rebuild 时刷新) */
  sub: SubResults;
  running: boolean;
  speed: number;
  showVelocity: boolean;
  showTrail: boolean;
  /** 各物体轨迹(世界坐标),模拟推进时追加,重置/改场景时清空 */
  trails: Map<string, Vec2[]>;
  /** JSON 抽屉可见性 */
  jsonVisible: boolean;
}

const STORAGE_KEY = 'physis-engine-scene-v1';

function deepCopy<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

/** 归一化:纯子系统场景的 JSON 可省 objects/structures/init,UI 层一律补空数组兜底 */
function normalizeScene(dsl: SceneDSL): SceneDSL {
  dsl.objects = dsl.objects ?? [];
  dsl.structures = dsl.structures ?? [];
  dsl.init = dsl.init ?? [];
  return dsl;
}

export class App {
  state: AppState;
  private listeners = new Set<() => void>();

  constructor() {
    const dsl = this.load() ?? deepCopy(PRESET_HUZHOU);
    this.state = {
      dsl,
      tool: 'select',
      selection: null,
      compiled: null,
      engine: null,
      compileError: null,
      sub: { optics: null, thermal: null, circuit: null, transformer: null, transmission: null },
      running: false,
      speed: 1,
      showVelocity: true,
      showTrail: true,
      trails: new Map(),
      jsonVisible: false,
    };
    this.rebuild();
  }

  /** 订阅状态变化 */
  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** 修改 DSL 并重编译(重编译成功 → 新 Engine 待命;失败 → 保留错误信息) */
  mutate(fn: (dsl: SceneDSL) => void): void {
    fn(this.state.dsl);
    this.rebuild();
  }

  /** 整体替换场景(预设/JSON 导入) */
  replace(dsl: SceneDSL): void {
    this.state.dsl = normalizeScene(deepCopy(dsl));
    this.state.selection = null;
    this.rebuild();
  }

  rebuild(): void {
    const st = this.state;
    try {
      st.compiled = compileScene(st.dsl);
      st.engine = new Engine(st.compiled.scene);
      st.engine.pause();
      st.compileError = null;
    } catch (e) {
      st.compiled = null;
      st.engine = null;
      st.compileError = e instanceof Error ? e.message : String(e);
    }
    this.solveSubsystems();
    st.running = false;
    st.trails = new Map();
    this.save();
    this.emit();
  }

  /** 子系统代数求解(各自独立 try:力学编译失败不拖垮光学/热学等) */
  private solveSubsystems(): void {
    const st = this.state;
    const sub: SubResults = { optics: null, thermal: null, circuit: null, transformer: null, transmission: null };
    let validated: SceneDSL | null = null;
    try {
      validated = validateDSL(st.dsl);
    } catch {
      // DSL 校验失败:compileError 已展示,子系统一并留空
    }
    if (validated) {
      if (validated.optics) {
        try {
          sub.optics = { result: traceOptics(validated.optics) };
        } catch (e) {
          sub.optics = { error: e instanceof Error ? e.message : String(e) };
        }
      }
      if (validated.thermal) {
        try {
          sub.thermal = { result: evalThermal(validated.thermal) };
        } catch (e) {
          sub.thermal = { error: e instanceof Error ? e.message : String(e) };
        }
      }
      if (validated.circuit) {
        try {
          sub.circuit = { result: solveCircuit(validated.circuit) };
        } catch (e) {
          sub.circuit = { error: e instanceof Error ? e.message : String(e) };
        }
      }
      if (validated.transformer) {
        try {
          sub.transformer = { result: evalTransformer(validated.transformer) };
        } catch (e) {
          sub.transformer = { error: e instanceof Error ? e.message : String(e) };
        }
      }
      if (validated.transmission) {
        try {
          sub.transmission = { result: evalTransmission(validated.transmission) };
        } catch (e) {
          sub.transmission = { error: e instanceof Error ? e.message : String(e) };
        }
      }
    }
    st.sub = sub;
  }

  /** 全部错误(力学编译 + 子系统求解),横幅展示 */
  errors(): string[] {
    const out: string[] = [];
    if (this.state.compileError) out.push(this.state.compileError);
    for (const r of Object.values(this.state.sub)) {
      if (r && 'error' in r) out.push(r.error);
    }
    return out;
  }

  /** 全部物体是否已到达终态(done/stick/idle;与 main.ts isTerminal / simulate.ts isTerminal 同语义)。
   *  物体全终态后引擎不再产生位移,此时点播放只会被主循环的自动暂停立即打回——表现为"点击播放没反应"。 */
  private allTerminal(): boolean {
    const st = this.state;
    if (!st.engine) return false;
    for (const [, b] of st.engine.state.objects) {
      const m = b.mode;
      if (m !== 'done' && m !== 'stick' && m !== 'idle') return false;
    }
    return true;
  }

  /** 播放/暂停 */
  setRunning(running: boolean): void {
    const st = this.state;
    if (!st.engine) return;
    // 全部物体已在终态:自动重置到初始状态再播放,保证"播放"始终有可见动画
    if (running && this.allTerminal()) {
      st.engine.reset();
      st.trails = new Map();
    }
    st.running = running;
    if (running) {
      st.engine.speed = st.speed;
      st.engine.resume();
    } else {
      st.engine.pause();
    }
    this.emit();
  }

  resetSim(): void {
    const st = this.state;
    if (!st.engine) return;
    st.engine.reset();
    st.running = false;
    st.trails = new Map();
    this.emit();
  }

  /** 暂停状态下推进 dtSim 秒(单步) */
  stepOnce(dtSim: number): void {
    const st = this.state;
    if (!st.engine) return;
    st.engine.resume();
    st.engine.advance(dtSim);
    st.engine.pause();
    this.emit();
  }

  setTool(tool: Tool): void {
    this.state.tool = tool;
    this.emit();
  }

  setSelection(sel: Selection): void {
    this.state.selection = sel;
    this.emit();
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state.dsl));
    } catch {
      /* 配额满等忽略 */
    }
  }

  private load(): SceneDSL | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as unknown;
      // 粗校验:是对象即可,严格校验交给 validateDSL/compileScene(纯子系统场景可无 structures)
      if (typeof parsed === 'object' && parsed !== null) {
        return normalizeScene(parsed as SceneDSL);
      }
      return null;
    } catch {
      return null;
    }
  }
}
