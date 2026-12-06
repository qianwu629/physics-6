/**
 * 场景 DSL(设计文档附录 A)的类型定义与手写校验。
 * 校验失败抛出带字段路径的中文 Error;通过则返回收窄后的 SceneDSL。
 *
 * v1 范围:1 个滑块 + 可选 1 个板块耦合;structures 支持 track / conveyor / arc。
 */
import type { ArcMode } from './segments';

export interface EnvDSL {
  /** 重力加速度,默认 9.8 */
  g?: number;
  /** 地面高度(y 坐标),默认 0;抛体落此高度即终止 */
  ground?: number;
}

export interface ObjectDSL {
  id: string;
  /** 质量 (kg),必须为正 */
  m: number;
  /** 电荷量 (C),可正可负;缺省 0(中性)。v1 场力只作用于抛体体制 */
  q?: number;
  /** 是否受重力,默认 true(对应题面「不计粒子重力」) */
  gravity?: boolean;
}

/** 场区域形状:矩形(对角任意序,编译期归一化)或圆形 */
export type FieldRegionDSL =
  | { shape: 'rect'; x0: number; y0: number; x1: number; y1: number }
  | { shape: 'circle'; center: [number, number]; r: number };

/** 场幅值的时间调制(缺省 = 恒定):sine 正弦 / square 方波(翻转由事件精确切步) */
export type FieldTimeDSL =
  | { kind: 'sine'; omega: number; phase?: number }
  | { kind: 'square'; period: number; duty?: number };

/** 匀强场区域(调研报告 §3.4 / §4.2.3):粒子进出边界受力突变,由事件引擎精确切分 */
export interface FieldDSL {
  type: 'field';
  id: string;
  /** E = 匀强电场 / B = 匀强磁场(垂直纸面) */
  kind: 'E' | 'B';
  region: FieldRegionDSL;
  /** kind='E' 必填:场强矢量 [Ex, Ey] (N/C) */
  E?: [number, number];
  /** kind='B' 必填:磁感应强度 (T),正 = 垂直纸面向外(⊙) */
  B?: number;
  /** 幅值时间调制:E(t) = E·f(t) / B(t) = B·f(t);缺省恒定 */
  time?: FieldTimeDSL;
}

export interface TrackDSL {
  type: 'track';
  id: string;
  from: [number, number];
  to: [number, number];
  /** 摩擦系数,默认 0(光滑) */
  mu?: number;
}

export interface ConveyorDSL {
  type: 'conveyor';
  id: string;
  from: [number, number];
  to: [number, number];
  mu?: number;
  /** 带速,沿 from→to 方向为正,可负;0 等同普通轨道 */
  belt: number;
}

export interface ArcDSL {
  type: 'arc';
  id: string;
  center: [number, number];
  /** 半径 (m) */
  r: number;
  /** 约束模式:pipe 管道(双侧)/ inner 内轨 / outer 外轨,默认 pipe */
  mode?: ArcMode;
  /** 起止角(弧度),默认 a0=π、a1=0(上半圆,从左端越过最高点到达右端) */
  a0?: number;
  a1?: number;
  mu?: number;
}

/** 导轨电路参数:R、C 至少其一为正(R = 0 → 纯电容代数环) */
export interface RailCircuitDSL {
  R?: number;
  C?: number;
}

/** 电磁导轨(调研报告 P2 / 设计文档 §6):直轨 + 垂直纸面匀强磁场,杆切割磁感线 */
export interface RailDSL {
  type: 'rails';
  id: string;
  from: [number, number];
  to: [number, number];
  mu?: number;
  /** 匀强磁场 (T),垂直纸面;必须为正 */
  B: number;
  /** 导轨间距 = 杆有效切割长度 (m),必须为正 */
  L: number;
  circuit: RailCircuitDSL;
}

export type StructureDSL = TrackDSL | ConveyorDSL | ArcDSL | RailDSL;

export interface StackDSL {
  type: 'stack';
  /** 滑块 id */
  top: string;
  /** 木板 id(必须也出现在 objects 中) */
  bottom: string;
  /** 滑块—木板间摩擦系数 */
  mu: number;
  /** 木板—地面摩擦系数 */
  ground: { mu: number };
  /** 木板长度 (m) */
  boardLength: number;
  /** 木板左上角(与轨道链端点衔接的位置) */
  boardAt: [number, number];
}

export interface TrackInitDSL {
  obj: string;
  /** 初始所在结构 id */
  on: string;
  /** 结构上的初始弧长坐标(沿该结构原生方向) */
  s: number;
  /** 初速度(沿该结构原生方向,带符号) */
  v: number;
}

/** 自由初始化:粒子从 at 以速度 vel 直接进入抛体体制(场中运动场景;v1 不与轨道链/板块耦合) */
export interface FreeInitDSL {
  obj: string;
  at: [number, number];
  vel: [number, number];
}

export type InitDSL = TrackInitDSL | FreeInitDSL;

/** 一维碰撞对(调研报告 §3.3 P0):两物体沿公共线正碰,恢复系数 e;解析冲量公式 */
export interface CollisionDSL {
  /** 两物体 id(均为非木板物体) */
  a: string;
  b: string;
  /** 恢复系数 ∈ [0,1],默认 1(弹性);0 = 完全非弹性(碰后粘连) */
  e?: number;
}

/**
 * 理想弹簧(调研报告 §3.2 / 设计文档 §5「弹簧与简谐运动」):
 * 两端点为物体 a 与(物体 b 或固定锚点 anchor,恰好二选一);
 * 力大小 F = k·stretch,stretch = 当前长度 − L0(拉为正);力在 stretch = 0 处连续,
 * oneWay 弹簧在该处有力导数折点(kink),由事件切步保证积分精度。
 */
export interface SpringDSL {
  id: string;
  /** 端点 a:物体 id */
  a: string;
  /** 端点 b:另一物体 id(与 anchor 二选一) */
  b?: string;
  /** 固定锚点 [x, y](与 b 二选一) */
  anchor?: [number, number];
  /** 劲度系数 (N/m),必须为正 */
  k: number;
  /** 原长 (m),≥ 0 */
  L0: number;
  /** 单向弹簧:pushOnly 只能推(stretch<0 才有力,类碰撞)/ pullOnly 只能拉(stretch>0 才有力);缺省双向 */
  oneWay?: 'pushOnly' | 'pullOnly';
}

/**
 * 理想轻绳(只拉不推)+ 滑轮(调研报告 §3.2 / 设计文档 §5「轻绳+滑轮」):
 * 两端各挂一个链上物体,绳两侧为直线段、各指向本侧滑轮点(编译期校验共线);
 * 绷紧约束 ℓ_a + ℓ_b = L ⇒ c_a·a_a + c_b·a_b = 0,张力由每步线性求解(见 rope.ts)。
 */
export interface RopeDSL {
  id: string;
  /** 端点 a / b:链上物体 id */
  a: string;
  b: string;
  /** a 侧 / b 侧滑轮点 [x, y](绳侧直线须指向它) */
  pulleyA: [number, number];
  pulleyB: [number, number];
  /** 绳长 (m),必须为正;初始 ℓ_a + ℓ_b ≤ L(小于 = 初始松弛) */
  L: number;
}

/**
 * 单摆 / 竖直圆周绳杆模型(调研报告 §3.1 / 设计文档 §5「摆」):
 * 摆物体用自由初始化 at/vel(不走轨道链);q 槽语义为摆角 φ(竖直向下起算,逆时针为正)。
 */
export interface PendulumDSL {
  id: string;
  /** 摆球物体 id(非木板,必须 at/vel 初始化) */
  obj: string;
  /** 悬点 [x, y] */
  pivot: [number, number];
  /** 摆长 (m),必须为正 */
  L: number;
  /** rope 绳(只拉,可松弛,默认)/ rod 杆(拉压双向,永不松弛) */
  kind?: 'rope' | 'rod';
}

/** 万有引力中心质心(固定) */
export interface GravityCenterDSL {
  /** 缺省给 'c0','c1',… */
  id?: string;
  pos: [number, number];
  /** 中心质量 (kg),必须为正 */
  M: number;
}

/**
 * 万有引力(调研报告 §3.2 P1):只对 flight 体制的自由物体生效。
 * 与 objects[i].gravity(均匀重力开关)是独立概念——行星运动物体通常设 gravity: false。
 */
export interface GravityDSL {
  /** 引力常数,默认 1 */
  G?: number;
  /** 固定质心列表(可叠加) */
  centers?: GravityCenterDSL[];
  /** 双星/多体:自由初始化的运动物体两两相吸 */
  pairwise?: boolean;
}

/** 变轨冲量:flight 物体在时刻 t 获得速度增量 dv(外力做功入 work:kick 槽) */
export interface KickDSL {
  obj: string;
  /** 冲量时刻 (s),≥ 0(>0 才有效,见 gravity.ts 限制) */
  t: number;
  dv: [number, number];
}

/** 光学介质区(调研报告 §3.5 P1):区域内的折射率;重叠时取列表最后一个包含点的区域 */
export interface OpticsMediumDSL {
  id: string;
  region: FieldRegionDSL;
  /** 折射率,≥ 1(介质外为空气 n = 1) */
  n: number;
}

/** 光线规格:出发点 + 方向角(弧度,0 = +x,逆时针为正) */
export interface OpticsRayDSL {
  from: [number, number];
  angle: number;
  /** 界面事件数上限(防全反射环路),1–100,默认 20 */
  maxDepth?: number;
}

/** 几何光学节(独立子系统,不进力学混合动力循环) */
export interface OpticsDSL {
  media?: OpticsMediumDSL[];
  rays?: OpticsRayDSL[];
}

/** 理想气体参数(调研报告 §3.6 P2):n 摩尔数,gamma 比热容比(缺省 5/3 单原子) */
export interface ThermalGasDSL {
  n: number;
  gamma?: number;
}

/** 热学初态:T 由状态方程 PV = nRT 算(R = 8.314 内置) */
export interface ThermalInitialDSL {
  P: number;
  V: number;
}

/**
 * 热力学过程:目标参量按过程类型恰好给其一(均为正):
 *   isothermal 等温:V 或 P;isobaric 等压:V 或 T;
 *   isochoric 等容:P 或 T;adiabatic 绝热:V 或 P。
 */
export interface ThermalProcessDSL {
  kind: 'isothermal' | 'isobaric' | 'isochoric' | 'adiabatic';
  P?: number;
  V?: number;
  T?: number;
}

/** 理想气体热力学过程节(独立子系统,纯状态计算) */
export interface ThermalDSL {
  gas: ThermalGasDSL;
  initial: ThermalInitialDSL;
  processes: ThermalProcessDSL[];
}

/**
 * 直流电路支路(调研报告 §3.7 P2 / 设计文档 §7.3 迷你 MNA):
 *   source 电源:emf = 从 from 到 to 的电动势升(to 为正极),r = 内阻(0 = 理想源);
 *   R 电阻(R > 0);meter 理想电表(ammeter = 0 Ω 串入测电流 / voltmeter = ∞ Ω 只测电压);
 *   switch 电键:closed = true → 0 Ω 支路,false → 支路移除(开路)。
 * 节点 = 字符串名;'gnd' 为参考地(0 V)。
 */
export type CircuitBranchDSL =
  | { id: string; kind: 'source'; from: string; to: string; emf: number; r: number }
  | { id: string; kind: 'R'; from: string; to: string; R: number }
  | { id: string; kind: 'meter'; from: string; to: string; ideal: 'ammeter' | 'voltmeter' }
  | { id: string; kind: 'switch'; from: string; to: string; closed: boolean };

export interface CircuitDSL {
  branches: CircuitBranchDSL[];
}

/** 理想变压器(有效值):U₂ = U₁·n₂/n₁,P 入 = P 出;f 缺省 50 Hz */
export interface TransformerDSL {
  U1: number;
  n1: number;
  n2: number;
  /** 负载电阻 (Ω) */
  load: number;
  f?: number;
}

/** 远距离输电链(有效值):源 U → 升压 nUp → 线损 lineR → 降压 nDown → 负载 load */
export interface TransmissionDSL {
  U: number;
  nUp: [number, number];
  nDown: [number, number];
  /** 输电线总电阻 (Ω),≥ 0 */
  lineR: number;
  /** 用户负载 (Ω) */
  load: number;
  f?: number;
}

export interface SceneDSL {
  env?: EnvDSL;
  objects: ObjectDSL[];
  structures: StructureDSL[];
  fields?: FieldDSL[];
  couplings?: StackDSL[];
  collisions?: CollisionDSL[];
  springs?: SpringDSL[];
  ropes?: RopeDSL[];
  pendulums?: PendulumDSL[];
  gravity?: GravityDSL;
  kicks?: KickDSL[];
  optics?: OpticsDSL;
  thermal?: ThermalDSL;
  circuit?: CircuitDSL;
  transformer?: TransformerDSL;
  transmission?: TransmissionDSL;
  init: InitDSL[];
}

// ---------- 校验辅助 ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const isVec2 = (x: unknown): x is [number, number] =>
  Array.isArray(x) && x.length === 2 && isNum(x[0]) && isNum(x[1]);

function fail(path: string, msg: string): never {
  throw new Error(`场景校验失败:${path} ${msg}`);
}

function reqNum(o: Record<string, unknown>, key: string, path: string): number {
  const v = o[key];
  if (!isNum(v)) fail(`${path}.${key}`, '缺失或不是有效数字');
  return v;
}

function optNum(o: Record<string, unknown>, key: string, path: string, def: number): number {
  const v = o[key];
  if (v === undefined) return def;
  if (!isNum(v)) fail(`${path}.${key}`, '不是有效数字');
  return v;
}

function reqStr(o: Record<string, unknown>, key: string, path: string): string {
  const v = o[key];
  if (!isStr(v)) fail(`${path}.${key}`, '缺失或不是非空字符串');
  return v;
}

function reqVec2(o: Record<string, unknown>, key: string, path: string): [number, number] {
  const v = o[key];
  if (!isVec2(v)) fail(`${path}.${key}`, '缺失或不是 [x, y] 坐标');
  return [v[0], v[1]];
}

function checkNonNeg(v: number, path: string): number {
  if (v < 0) fail(path, '必须 ≥ 0');
  return v;
}

function checkPositive(v: number, path: string): number {
  if (!(v > 0)) fail(path, '必须为正数');
  return v;
}

/** 场/介质区域校验:rect(对角任意序,编译期归一化)或 circle;报错文案与字段路径绑定 */
function reqRegion(raw: unknown, path: string): FieldRegionDSL {
  if (!isObj(raw)) fail(path, '缺失或不是对象');
  if (raw.shape === 'rect') {
    const x0 = reqNum(raw, 'x0', path);
    const y0 = reqNum(raw, 'y0', path);
    const x1 = reqNum(raw, 'x1', path);
    const y1 = reqNum(raw, 'y1', path);
    if (x0 === x1 || y0 === y1) fail(path, '矩形区域退化(宽或高为 0)');
    return { shape: 'rect', x0, y0, x1, y1 };
  }
  if (raw.shape === 'circle') {
    return {
      shape: 'circle',
      center: reqVec2(raw, 'center', path),
      r: checkPositive(reqNum(raw, 'r', path), `${path}.r`),
    };
  }
  fail(`${path}.shape`, `未知区域形状「${String(raw.shape)}」(支持 rect / circle)`);
}

/** 场时间调制校验:sine 需 omega>0(phase 缺省 0);square 需 period>0(duty 缺省 0.5,∈ (0,1)) */
function parseFieldTime(raw: unknown, path: string): FieldTimeDSL | undefined {
  if (raw === undefined) return undefined;
  if (!isObj(raw)) fail(`${path}.time`, '必须是对象');
  if (raw.kind === 'sine') {
    return {
      kind: 'sine',
      omega: checkPositive(reqNum(raw, 'omega', `${path}.time`), `${path}.time.omega`),
      phase: optNum(raw, 'phase', `${path}.time`, 0),
    };
  }
  if (raw.kind === 'square') {
    const period = checkPositive(reqNum(raw, 'period', `${path}.time`), `${path}.time.period`);
    const duty = optNum(raw, 'duty', `${path}.time`, 0.5);
    if (!(duty > 0 && duty < 1)) fail(`${path}.time.duty`, '必须在 (0, 1) 内');
    return { kind: 'square', period, duty };
  }
  fail(`${path}.time.kind`, `未知调制类型「${String(raw.kind)}」(支持 sine / square)`);
}

/** 校验并收窄未知输入为 SceneDSL;失败抛中文错误 */
export function validateDSL(raw: unknown): SceneDSL {
  if (!isObj(raw)) fail('', '场景必须是 JSON 对象');

  // env
  let env: EnvDSL | undefined;
  if (raw.env !== undefined) {
    if (!isObj(raw.env)) fail('env', '必须是对象');
    env = {
      g: optNum(raw.env, 'g', 'env', 9.8),
      ground: optNum(raw.env, 'ground', 'env', 0),
    };
    checkPositive(env.g!, 'env.g');
  }

  // objects(存在独立子系统节(optics/thermal)时允许缺省或为空:纯光学/纯热学场景无力学物体)
  const hasSubsystem =
    raw.optics !== undefined ||
    raw.thermal !== undefined ||
    raw.circuit !== undefined ||
    raw.transformer !== undefined ||
    raw.transmission !== undefined;
  if (raw.objects === undefined) {
    if (!hasSubsystem) fail('objects', '至少需要一个物体');
  } else if (!Array.isArray(raw.objects) || (!hasSubsystem && raw.objects.length === 0)) {
    fail('objects', '至少需要一个物体');
  }
  const objects: ObjectDSL[] = (raw.objects === undefined ? [] : (raw.objects as unknown[])).map((o, i) => {
    const obj = o;
    const path = `objects[${i}]`;
    if (!isObj(obj)) fail(path, '必须是对象');
    const q = obj.q === undefined ? undefined : isNum(obj.q) ? obj.q : fail(`${path}.q`, '不是有效数字');
    const gravity =
      obj.gravity === undefined
        ? undefined
        : typeof obj.gravity === 'boolean'
          ? obj.gravity
          : fail(`${path}.gravity`, '必须是布尔值');
    return { id: reqStr(obj, 'id', path), m: checkPositive(reqNum(obj, 'm', path), `${path}.m`), q, gravity };
  });
  const objIds = new Set(objects.map((o) => o.id));
  if (objIds.size !== objects.length) fail('objects', '存在重复的物体 id');

  // structures(允许空数组:纯场中运动/纯光学/纯热学场景可以没有轨道;独立子系统场景允许缺省)
  if (raw.structures === undefined) {
    if (!hasSubsystem) fail('structures', '必须是数组');
  } else if (!Array.isArray(raw.structures)) {
    fail('structures', '必须是数组');
  }
  const structures: StructureDSL[] = ((raw.structures as unknown[] | undefined) ?? []).map((o, i) => {
    const path = `structures[${i}]`;
    if (!isObj(o)) fail(path, '必须是对象');
    const type = o.type;
    const id = reqStr(o, 'id', path);
    const mu = checkNonNeg(optNum(o, 'mu', path, 0), `${path}.mu`);
    if (type === 'track' || type === 'conveyor' || type === 'rails') {
      const from = reqVec2(o, 'from', path);
      const to = reqVec2(o, 'to', path);
      if (from[0] === to[0] && from[1] === to[1]) fail(path, '起点与终点重合');
      if (type === 'conveyor') {
        return { type, id, from, to, mu, belt: reqNum(o, 'belt', path) };
      }
      if (type === 'rails') {
        const B = checkPositive(reqNum(o, 'B', path), `${path}.B`);
        const L = checkPositive(reqNum(o, 'L', path), `${path}.L`);
        if (!isObj(o.circuit)) fail(`${path}.circuit`, '缺失或不是对象(需要 { R?, C? },至少其一为正)');
        const R = checkNonNeg(optNum(o.circuit, 'R', `${path}.circuit`, 0), `${path}.circuit.R`);
        const C = checkNonNeg(optNum(o.circuit, 'C', `${path}.circuit`, 0), `${path}.circuit.C`);
        if (R === 0 && C === 0) fail(`${path}.circuit`, 'R 与 C 不能同时为 0(开路)');
        return { type, id, from, to, mu, B, L, circuit: { R, C } };
      }
      return { type, id, from, to, mu };
    }
    if (type === 'arc') {
      const mode = o.mode === undefined ? 'pipe' : o.mode;
      if (mode !== 'pipe' && mode !== 'inner' && mode !== 'outer')
        fail(`${path}.mode`, '必须是 pipe / inner / outer');
      const a0 = optNum(o, 'a0', path, Math.PI);
      const a1 = optNum(o, 'a1', path, 0);
      if (a0 === a1) fail(path, '起止角相同');
      return {
        type,
        id,
        center: reqVec2(o, 'center', path),
        r: checkPositive(reqNum(o, 'r', path), `${path}.r`),
        mode,
        a0,
        a1,
        mu,
      };
    }
    fail(`${path}.type`, `未知结构类型「${String(type)}」(支持 track / conveyor / arc)`);
  });
  const structIds = new Set(structures.map((s) => s.id));
  if (structIds.size !== structures.length) fail('structures', '存在重复的结构 id');

  // fields
  let fields: FieldDSL[] | undefined;
  if (raw.fields !== undefined) {
    if (!Array.isArray(raw.fields)) fail('fields', '必须是数组');
    fields = raw.fields.map((o, i) => {
      const path = `fields[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      if (o.type !== 'field') fail(`${path}.type`, `未知类型「${String(o.type)}」(支持 field)`);
      const id = reqStr(o, 'id', path);
      const kind = o.kind;
      if (kind !== 'E' && kind !== 'B') fail(`${path}.kind`, '必须是 E(电场)或 B(磁场)');
      const region = reqRegion(o.region, `${path}.region`);
      const time = parseFieldTime(o.time, path);
      if (kind === 'E') return { type: 'field' as const, id, kind, region, E: reqVec2(o, 'E', path), time };
      return { type: 'field' as const, id, kind, region, B: reqNum(o, 'B', path), time };
    });
    const fieldIds = new Set(fields.map((f) => f.id));
    if (fieldIds.size !== fields.length) fail('fields', '存在重复的场区 id');
  }

  // optics(几何光学独立子系统;media/rays 均可缺省或为空)
  let optics: OpticsDSL | undefined;
  if (raw.optics !== undefined) {
    if (!isObj(raw.optics)) fail('optics', '必须是对象');
    let media: OpticsMediumDSL[] | undefined;
    if (raw.optics.media !== undefined) {
      if (!Array.isArray(raw.optics.media)) fail('optics.media', '必须是数组');
      const seenMedia = new Set<string>();
      media = raw.optics.media.map((o, i) => {
        const path = `optics.media[${i}]`;
        if (!isObj(o)) fail(path, '必须是对象');
        const id = reqStr(o, 'id', path);
        if (seenMedia.has(id)) fail(`${path}.id`, `介质 id「${id}」重复声明`);
        seenMedia.add(id);
        const n = reqNum(o, 'n', path);
        if (!(n >= 1)) fail(`${path}.n`, '折射率必须 ≥ 1');
        return { id, region: reqRegion(o.region, `${path}.region`), n };
      });
    }
    let rays: OpticsRayDSL[] | undefined;
    if (raw.optics.rays !== undefined) {
      if (!Array.isArray(raw.optics.rays)) fail('optics.rays', '必须是数组');
      rays = raw.optics.rays.map((o, i) => {
        const path = `optics.rays[${i}]`;
        if (!isObj(o)) fail(path, '必须是对象');
        const angle = reqNum(o, 'angle', path);
        const md = o.maxDepth === undefined ? 20 : o.maxDepth;
        if (typeof md !== 'number' || !Number.isInteger(md) || md < 1 || md > 100)
          fail(`${path}.maxDepth`, '必须是 1–100 的整数');
        return { from: reqVec2(o, 'from', path), angle, maxDepth: md };
      });
    }
    optics = { media, rays };
  }

  // thermal(理想气体热力学过程,独立子系统)
  let thermal: ThermalDSL | undefined;
  if (raw.thermal !== undefined) {
    if (!isObj(raw.thermal)) fail('thermal', '必须是对象');
    if (!isObj(raw.thermal.gas)) fail('thermal.gas', '缺失或不是对象');
    const n = checkPositive(reqNum(raw.thermal.gas, 'n', 'thermal.gas'), 'thermal.gas.n');
    const gamma = optNum(raw.thermal.gas, 'gamma', 'thermal.gas', 5 / 3);
    if (!(gamma > 1)) fail('thermal.gas.gamma', '必须 > 1(比热容比)');
    if (!isObj(raw.thermal.initial)) fail('thermal.initial', '缺失或不是对象(需要 { P, V })');
    const P0 = checkPositive(reqNum(raw.thermal.initial, 'P', 'thermal.initial'), 'thermal.initial.P');
    const V0 = checkPositive(reqNum(raw.thermal.initial, 'V', 'thermal.initial'), 'thermal.initial.V');
    if (!Array.isArray(raw.thermal.processes)) fail('thermal.processes', '必须是数组(可为空)');
    /** 各过程允许的目标参量对(恰好二选一) */
    const TARGETS: Record<ThermalProcessDSL['kind'], ['P' | 'V' | 'T', 'P' | 'V' | 'T']> = {
      isothermal: ['V', 'P'],
      isobaric: ['V', 'T'],
      isochoric: ['P', 'T'],
      adiabatic: ['V', 'P'],
    };
    const KIND_LABEL: Record<ThermalProcessDSL['kind'], string> = {
      isothermal: '等温',
      isobaric: '等压',
      isochoric: '等容',
      adiabatic: '绝热',
    };
    const processes: ThermalProcessDSL[] = raw.thermal.processes.map((o, i) => {
      const path = `thermal.processes[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const kind = o.kind;
      if (kind !== 'isothermal' && kind !== 'isobaric' && kind !== 'isochoric' && kind !== 'adiabatic') {
        fail(`${path}.kind`, `未知过程类型「${String(kind)}」(支持 isothermal / isobaric / isochoric / adiabatic)`);
      }
      const [ka, kb] = TARGETS[kind];
      const ha = o[ka] !== undefined;
      const hb = o[kb] !== undefined;
      if (ha === hb) fail(path, `${KIND_LABEL[kind]}过程的目标参量须恰好给 ${ka} 或 ${kb} 其一`);
      const other = (['P', 'V', 'T'] as const).find((k) => k !== ka && k !== kb);
      if (other !== undefined && o[other] !== undefined) {
        fail(path, `${KIND_LABEL[kind]}过程不接受目标参量 ${other}(须为 ${ka} 或 ${kb})`);
      }
      const out: ThermalProcessDSL = { kind };
      if (ha) out[ka] = checkPositive(reqNum(o, ka, path), `${path}.${ka}`);
      else out[kb] = checkPositive(reqNum(o, kb, path), `${path}.${kb}`);
      return out;
    });
    thermal = { gas: { n, gamma }, initial: { P: P0, V: V0 }, processes };
  }

  // circuit(直流电路 MNA,独立子系统)
  let circuit: CircuitDSL | undefined;
  if (raw.circuit !== undefined) {
    if (!isObj(raw.circuit)) fail('circuit', '必须是对象');
    if (!Array.isArray(raw.circuit.branches)) fail('circuit.branches', '必须是数组');
    const seenBr = new Set<string>();
    const branches: CircuitBranchDSL[] = raw.circuit.branches.map((o, i) => {
      const path = `circuit.branches[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const id = reqStr(o, 'id', path);
      if (seenBr.has(id)) fail(`${path}.id`, `支路 id「${id}」重复声明`);
      seenBr.add(id);
      const from = reqStr(o, 'from', path);
      const to = reqStr(o, 'to', path);
      if (from === to) fail(path, '支路两端不能是同一节点');
      const kind = o.kind;
      if (kind === 'source') {
        return {
          id,
          kind,
          from,
          to,
          emf: reqNum(o, 'emf', path),
          r: checkNonNeg(optNum(o, 'r', path, 0), `${path}.r`),
        };
      }
      if (kind === 'R') {
        return { id, kind, from, to, R: checkPositive(reqNum(o, 'R', path), `${path}.R`) };
      }
      if (kind === 'meter') {
        const ideal = o.ideal;
        if (ideal !== 'ammeter' && ideal !== 'voltmeter') {
          fail(`${path}.ideal`, '必须是 ammeter(电流表)或 voltmeter(电压表)');
        }
        return { id, kind, from, to, ideal };
      }
      if (kind === 'switch') {
        const closed = o.closed;
        if (typeof closed !== 'boolean') fail(`${path}.closed`, '必须是布尔值');
        return { id, kind, from, to, closed };
      }
      fail(`${path}.kind`, `未知支路类型「${String(kind)}」(支持 source / R / meter / switch)`);
    });
    circuit = { branches };
  }

  // transformer(理想变压器,独立子系统)
  let transformer: TransformerDSL | undefined;
  if (raw.transformer !== undefined) {
    if (!isObj(raw.transformer)) fail('transformer', '必须是对象');
    const f = checkPositive(optNum(raw.transformer, 'f', 'transformer', 50), 'transformer.f');
    transformer = {
      U1: checkPositive(reqNum(raw.transformer, 'U1', 'transformer'), 'transformer.U1'),
      n1: checkPositive(reqNum(raw.transformer, 'n1', 'transformer'), 'transformer.n1'),
      n2: checkPositive(reqNum(raw.transformer, 'n2', 'transformer'), 'transformer.n2'),
      load: checkPositive(reqNum(raw.transformer, 'load', 'transformer'), 'transformer.load'),
      f,
    };
  }

  // transmission(远距离输电链,独立子系统)
  let transmission: TransmissionDSL | undefined;
  if (raw.transmission !== undefined) {
    if (!isObj(raw.transmission)) fail('transmission', '必须是对象');
    const f = checkPositive(optNum(raw.transmission, 'f', 'transmission', 50), 'transmission.f');
    const nUp = reqVec2(raw.transmission, 'nUp', 'transmission');
    const nDown = reqVec2(raw.transmission, 'nDown', 'transmission');
    checkPositive(nUp[0], 'transmission.nUp[0]');
    checkPositive(nUp[1], 'transmission.nUp[1]');
    checkPositive(nDown[0], 'transmission.nDown[0]');
    checkPositive(nDown[1], 'transmission.nDown[1]');
    transmission = {
      U: checkPositive(reqNum(raw.transmission, 'U', 'transmission'), 'transmission.U'),
      nUp,
      nDown,
      lineR: checkNonNeg(reqNum(raw.transmission, 'lineR', 'transmission'), 'transmission.lineR'),
      load: checkPositive(reqNum(raw.transmission, 'load', 'transmission'), 'transmission.load'),
      f,
    };
  }

  // couplings
  let couplings: StackDSL[] | undefined;
  if (raw.couplings !== undefined) {
    if (!Array.isArray(raw.couplings)) fail('couplings', '必须是数组');
    couplings = raw.couplings.map((o, i) => {
      const path = `couplings[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      if (o.type !== 'stack') fail(`${path}.type`, `未知耦合类型「${String(o.type)}」(支持 stack)`);
      const top = reqStr(o, 'top', path);
      const bottom = reqStr(o, 'bottom', path);
      if (top === bottom) fail(path, 'top 与 bottom 不能是同一物体');
      if (!objIds.has(top)) fail(`${path}.top`, `引用了不存在的物体「${top}」`);
      if (!objIds.has(bottom)) fail(`${path}.bottom`, `引用了不存在的物体「${bottom}」`);
      if (!isObj(o.ground)) fail(`${path}.ground`, '缺失或不是对象(需要 { mu })');
      return {
        type: 'stack',
        top,
        bottom,
        mu: checkNonNeg(reqNum(o, 'mu', path), `${path}.mu`),
        ground: { mu: checkNonNeg(reqNum(o.ground, 'mu', `${path}.ground`), `${path}.ground.mu`) },
        boardLength: checkPositive(reqNum(o, 'boardLength', path), `${path}.boardLength`),
        boardAt: reqVec2(o, 'boardAt', path),
      };
    });
    if (couplings.length > 1) fail('couplings', 'v1 暂支持最多 1 个板块耦合');
  }

  // collisions
  let collisions: CollisionDSL[] | undefined;
  if (raw.collisions !== undefined) {
    if (!Array.isArray(raw.collisions)) fail('collisions', '必须是数组');
    const seenPairs = new Set<string>();
    collisions = raw.collisions.map((o, i) => {
      const path = `collisions[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const a = reqStr(o, 'a', path);
      const b = reqStr(o, 'b', path);
      if (a === b) fail(path, 'a 与 b 不能是同一物体');
      if (!objIds.has(a)) fail(`${path}.a`, `引用了不存在的物体「${a}」`);
      if (!objIds.has(b)) fail(`${path}.b`, `引用了不存在的物体「${b}」`);
      const pairKey = [a, b].sort().join('~');
      if (seenPairs.has(pairKey)) fail(path, `碰撞对「${a}」「${b}」重复声明`);
      seenPairs.add(pairKey);
      const e = optNum(o, 'e', path, 1);
      if (e < 0 || e > 1) fail(`${path}.e`, '恢复系数须在 [0, 1] 内');
      return { a, b, e };
    });
  }

  // springs
  let springs: SpringDSL[] | undefined;
  if (raw.springs !== undefined) {
    if (!Array.isArray(raw.springs)) fail('springs', '必须是数组');
    const seenSprings = new Set<string>();
    springs = raw.springs.map((o, i) => {
      const path = `springs[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const id = reqStr(o, 'id', path);
      if (seenSprings.has(id)) fail(`${path}.id`, `弹簧 id「${id}」重复声明`);
      seenSprings.add(id);
      const a = reqStr(o, 'a', path);
      if (!objIds.has(a)) fail(`${path}.a`, `引用了不存在的物体「${a}」`);
      const hasB = o.b !== undefined;
      const hasAnchor = o.anchor !== undefined;
      if (hasB === hasAnchor) fail(path, 'b(另一物体)与 anchor(固定点)必须恰好二选一');
      let b: string | undefined;
      let anchor: [number, number] | undefined;
      if (hasB) {
        b = reqStr(o, 'b', path);
        if (b === a) fail(`${path}.b`, 'b 与 a 不能是同一物体');
        if (!objIds.has(b)) fail(`${path}.b`, `引用了不存在的物体「${b}」`);
      } else {
        anchor = reqVec2(o, 'anchor', path);
      }
      const oneWay = o.oneWay;
      if (oneWay !== undefined && oneWay !== 'pushOnly' && oneWay !== 'pullOnly') {
        fail(`${path}.oneWay`, `未知单向类型「${String(oneWay)}」(支持 pushOnly / pullOnly)`);
      }
      return {
        id,
        a,
        b,
        anchor,
        k: checkPositive(reqNum(o, 'k', path), `${path}.k`),
        L0: checkNonNeg(reqNum(o, 'L0', path), `${path}.L0`),
        oneWay,
      };
    });
  }

  // ropes
  let ropes: RopeDSL[] | undefined;
  if (raw.ropes !== undefined) {
    if (!Array.isArray(raw.ropes)) fail('ropes', '必须是数组');
    const seenRopes = new Set<string>();
    ropes = raw.ropes.map((o, i) => {
      const path = `ropes[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const id = reqStr(o, 'id', path);
      if (seenRopes.has(id)) fail(`${path}.id`, `绳 id「${id}」重复声明`);
      seenRopes.add(id);
      const a = reqStr(o, 'a', path);
      const b = reqStr(o, 'b', path);
      if (a === b) fail(path, 'a 与 b 不能是同一物体');
      if (!objIds.has(a)) fail(`${path}.a`, `引用了不存在的物体「${a}」`);
      if (!objIds.has(b)) fail(`${path}.b`, `引用了不存在的物体「${b}」`);
      return {
        id,
        a,
        b,
        pulleyA: reqVec2(o, 'pulleyA', path),
        pulleyB: reqVec2(o, 'pulleyB', path),
        L: checkPositive(reqNum(o, 'L', path), `${path}.L`),
      };
    });
  }

  // pendulums
  let pendulums: PendulumDSL[] | undefined;
  if (raw.pendulums !== undefined) {
    if (!Array.isArray(raw.pendulums)) fail('pendulums', '必须是数组');
    const seenPends = new Set<string>();
    const seenPendObjs = new Set<string>();
    pendulums = raw.pendulums.map((o, i) => {
      const path = `pendulums[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const id = reqStr(o, 'id', path);
      if (seenPends.has(id)) fail(`${path}.id`, `摆 id「${id}」重复声明`);
      seenPends.add(id);
      const obj = reqStr(o, 'obj', path);
      if (!objIds.has(obj)) fail(`${path}.obj`, `引用了不存在的物体「${obj}」`);
      if (seenPendObjs.has(obj)) fail(`${path}.obj`, `物体「${obj}」已有摆,同一物体至多一个摆`);
      seenPendObjs.add(obj);
      const kind = o.kind === undefined ? 'rope' : o.kind;
      if (kind !== 'rope' && kind !== 'rod') fail(`${path}.kind`, `未知类型「${String(o.kind)}」(支持 rope / rod)`);
      return {
        id,
        obj,
        pivot: reqVec2(o, 'pivot', path),
        L: checkPositive(reqNum(o, 'L', path), `${path}.L`),
        kind,
      };
    });
  }

  // gravity
  let gravity: GravityDSL | undefined;
  if (raw.gravity !== undefined) {
    if (!isObj(raw.gravity)) fail('gravity', '必须是对象');
    const G = checkPositive(optNum(raw.gravity, 'G', 'gravity', 1), 'gravity.G');
    let centers: GravityCenterDSL[] | undefined;
    if (raw.gravity.centers !== undefined) {
      if (!Array.isArray(raw.gravity.centers)) fail('gravity.centers', '必须是数组');
      const seenCenters = new Set<string>();
      centers = raw.gravity.centers.map((o, i) => {
        const path = `gravity.centers[${i}]`;
        if (!isObj(o)) fail(path, '必须是对象');
        const id = o.id === undefined ? `c${i}` : reqStr(o, 'id', path);
        if (seenCenters.has(id)) fail(`${path}.id`, `引力中心 id「${id}」重复声明`);
        seenCenters.add(id);
        return {
          id,
          pos: reqVec2(o, 'pos', path),
          M: checkPositive(reqNum(o, 'M', path), `${path}.M`),
        };
      });
    }
    const pairwise = raw.gravity.pairwise;
    if (pairwise !== undefined && typeof pairwise !== 'boolean') fail('gravity.pairwise', '必须是布尔值');
    gravity = { G, centers, pairwise };
  }

  // kicks
  let kicks: KickDSL[] | undefined;
  if (raw.kicks !== undefined) {
    if (!Array.isArray(raw.kicks)) fail('kicks', '必须是数组');
    kicks = raw.kicks.map((o, i) => {
      const path = `kicks[${i}]`;
      if (!isObj(o)) fail(path, '必须是对象');
      const obj = reqStr(o, 'obj', path);
      if (!objIds.has(obj)) fail(`${path}.obj`, `引用了不存在的物体「${obj}」`);
      return {
        obj,
        t: checkNonNeg(reqNum(o, 't', path), `${path}.t`),
        dv: reqVec2(o, 'dv', path),
      };
    });
  }

  // init(存在独立子系统节时允许缺省或为空)
  if (raw.init === undefined) {
    if (!hasSubsystem) fail('init', '至少需要一个初始条件');
  } else if (!Array.isArray(raw.init) || (!hasSubsystem && raw.init.length === 0)) {
    fail('init', '至少需要一个初始条件');
  }
  const init: InitDSL[] = ((raw.init as unknown[] | undefined) ?? []).map((o, i) => {
    const path = `init[${i}]`;
    if (!isObj(o)) fail(path, '必须是对象');
    const obj = reqStr(o, 'obj', path);
    if (!objIds.has(obj)) fail(`${path}.obj`, `引用了不存在的物体「${obj}」`);
    if ('at' in o || 'vel' in o) {
      if ('on' in o || 's' in o || 'v' in o)
        fail(path, '自由初始化(at/vel)与结构初始化(on/s/v)不能混用');
      return { obj, at: reqVec2(o, 'at', path), vel: reqVec2(o, 'vel', path) };
    }
    const on = reqStr(o, 'on', path);
    if (!structIds.has(on)) fail(`${path}.on`, `引用了不存在的结构「${on}」`);
    return { obj, on, s: reqNum(o, 's', path), v: reqNum(o, 'v', path) };
  });

  return { env, objects, structures, fields, couplings, collisions, springs, ropes, pendulums, gravity, kicks, optics, thermal, circuit, transformer, transmission, init };
}
