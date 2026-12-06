/** 内置预设场景(力学与引擎基准测试同参数;光学/电路等子系统为纯节场景) */
import type { SceneDSL } from '../engine/dsl';
import type { DslWithLayout } from './circuitLayout';

/** 湖州三模第 16 题:直轨→半圆管道→粗糙直轨→反向传送带→木板 */
export const PRESET_HUZHOU: SceneDSL = {
  env: { g: 10 },
  objects: [
    { id: 'slider', m: 0.2 },
    { id: 'board', m: 0.2 },
  ],
  structures: [
    { type: 'track', id: 'AB', from: [0, 0], to: [1, 0], mu: 0 },
    { type: 'arc', id: 'BCD', center: [1.4, 0], r: 0.4, mode: 'pipe' },
    { type: 'track', id: 'DE', from: [1.8, 0], to: [2.8, 0], mu: 0.4 },
    { type: 'conveyor', id: 'EF', from: [2.8, 0], to: [3.3, 0], mu: 0.4, belt: -3 },
    { type: 'track', id: 'FG', from: [3.3, 0], to: [3.6, 0], mu: 0 },
  ],
  couplings: [
    { type: 'stack', top: 'slider', bottom: 'board', mu: 0.4, ground: { mu: 0.1 }, boardLength: 0.6, boardAt: [3.6, 0] },
  ],
  init: [{ obj: 'slider', on: 'AB', s: 0, v: 3 }],
};

/** 斜面下滑 + 水平制动(μ < tanθ 下滑,水平段停住) */
export const PRESET_INCLINE: SceneDSL = {
  env: { g: 10 },
  objects: [{ id: 'slider', m: 1 }],
  structures: [
    { type: 'track', id: 'ramp', from: [0, 1], to: [1.732, 0], mu: 0.2 },
    { type: 'track', id: 'flat', from: [1.732, 0], to: [4, 0], mu: 0.3 },
  ],
  init: [{ obj: 'slider', on: 'ramp', s: 0, v: 0 }],
};

/** 外轨脱轨→抛体落地(脱离点 cosθ = 2/3) */
export const PRESET_DETACH: SceneDSL = {
  env: { g: 10 },
  objects: [{ id: 'slider', m: 1 }],
  structures: [
    { type: 'track', id: 'lead', from: [-1.5, 1], to: [0, 1], mu: 0 },
    { type: 'arc', id: 'hump', center: [0, 0], r: 1, mode: 'outer', a0: Math.PI / 2, a1: 0 },
  ],
  init: [{ obj: 'slider', on: 'lead', s: 0, v: 2.5 }],
};

/** 速度选择器:v = E/B 时匀速直线穿过正交 E/B 区(与引擎基准同参数;ground 放低避免落地终止) */
export const PRESET_SELECTOR: SceneDSL = {
  env: { ground: -100 },
  objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
  structures: [],
  fields: [
    { type: 'field', id: 'E', kind: 'E', region: { shape: 'rect', x0: -5, y0: -2, x1: 5, y1: 2 }, E: [0, -2] },
    { type: 'field', id: 'B', kind: 'B', region: { shape: 'rect', x0: -5, y0: -2, x1: 5, y1: 2 }, B: 1 },
  ],
  init: [{ obj: 'p', at: [4, 0], vel: [-2, 0] }],
};

/** 匀强磁场圆周:T = 2πm/(qB) 整周期回到原点,速率不变(与引擎基准同参数) */
export const PRESET_BCIRCLE: SceneDSL = {
  env: { ground: -100 },
  objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
  structures: [],
  fields: [{ type: 'field', id: 'B1', kind: 'B', region: { shape: 'circle', center: [0, 0], r: 10 }, B: 2 }],
  init: [{ obj: 'p', at: [1, 0], vel: [0, 3] }],
};

/** 组合场拼接:E 区加速 → B 区圆周,边界同时事件(与引擎基准同参数) */
export const PRESET_EB: SceneDSL = {
  env: { ground: -100 },
  objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
  structures: [],
  fields: [
    { type: 'field', id: 'Ea', kind: 'E', region: { shape: 'rect', x0: 0, y0: -2, x1: 1, y1: 2 }, E: [1, 0] },
    { type: 'field', id: 'Bb', kind: 'B', region: { shape: 'rect', x0: 1, y0: -3, x1: 5, y1: 3 }, B: 0.5 },
  ],
  init: [{ obj: 'p', at: [0.2, 0], vel: [0.5, 0] }],
};

/** 弹性碰撞:等质量滑块速度交换(同链自动配对 e=1) */
export const PRESET_COLLIDE_ELASTIC: SceneDSL = {
  env: { g: 10 },
  objects: [
    { id: 'a', m: 1 },
    { id: 'b', m: 1 },
  ],
  structures: [{ type: 'track', id: 'T', from: [0, 0], to: [10, 0], mu: 0 }],
  init: [
    { obj: 'a', on: 'T', s: 1, v: 3 },
    { obj: 'b', on: 'T', s: 5, v: 0 },
  ],
};

/** 完全非弹性碰撞:e=0 碰后粘连成组合体,耗热解析可验 */
export const PRESET_COLLIDE_INELASTIC: SceneDSL = {
  env: { g: 10 },
  objects: [
    { id: 'a', m: 2 },
    { id: 'b', m: 1 },
  ],
  structures: [{ type: 'track', id: 'T', from: [0, 0], to: [20, 0], mu: 0 }],
  collisions: [{ a: 'a', b: 'b', e: 0 }],
  init: [
    { obj: 'a', on: 'T', s: 1, v: 3 },
    { obj: 'b', on: 'T', s: 5, v: 0 },
  ],
};

/** 弹簧振子:k = 4π² → T = 1 s 整,事件记录给相邻极大间隔 */
export const PRESET_SPRING_OSC: SceneDSL = {
  env: { ground: -100 },
  objects: [{ id: 'm', m: 1, gravity: false }],
  structures: [],
  springs: [{ id: 'sp', a: 'm', anchor: [0, 0], k: 4 * Math.PI ** 2, L0: 0 }],
  init: [{ obj: 'm', at: [0.5, 0], vel: [0, 0] }],
};

/** 弹簧类碰撞:pushOnly 弹簧等效弹性碰撞,最大压缩时共速 */
export const PRESET_SPRING_COLLIDE: SceneDSL = {
  env: { ground: -100 },
  objects: [
    { id: 'a', m: 1, gravity: false },
    { id: 'b', m: 1, gravity: false },
  ],
  structures: [],
  springs: [{ id: 'sp1', a: 'a', b: 'b', k: 8, L0: 2, oneWay: 'pushOnly' }],
  init: [
    { obj: 'a', at: [0, 0], vel: [2, 0] },
    { obj: 'b', at: [2, 0], vel: [0, 0] },
  ],
};

/** 阿特伍德机:a = (m₂−m₁)g/(m₁+m₂) = 10/3,T = 40/3 N */
export const PRESET_ATWOOD: SceneDSL = {
  env: { g: 10 },
  objects: [
    { id: 'a', m: 1 },
    { id: 'b', m: 2 },
  ],
  structures: [
    { type: 'track', id: 'TA', from: [0, 8], to: [0, 4], mu: 0 },
    { type: 'track', id: 'TB', from: [2, 8], to: [2, 4], mu: 0 },
  ],
  ropes: [{ id: 'r', a: 'a', b: 'b', pulleyA: [0, 10], pulleyB: [2, 10], L: 8 }],
  init: [
    { obj: 'a', on: 'TA', s: 2, v: 0 },
    { obj: 'b', on: 'TB', s: 2, v: 0 },
  ],
};

/** 单摆小角:振幅 5°,周期 T₀ = 2π√(L/g) ≈ 1.99 s(底点记录测周期) */
export const PRESET_PENDULUM: SceneDSL = {
  env: { g: 10, ground: -100 },
  objects: [{ id: 'ball', m: 1 }],
  structures: [],
  pendulums: [{ id: 'p', obj: 'ball', pivot: [0, 3], L: 1, kind: 'rope' }],
  init: [{ obj: 'ball', at: [Math.sin(Math.PI / 36), 3 - Math.cos(Math.PI / 36)], vel: [0, 0] }],
};

/** 竖直圆周绳模型:v₀ = 1.01·√(5gL) 刚好过顶(顶点张力 > 0) */
export const PRESET_CIRCLE_ROPE: SceneDSL = {
  env: { g: 10, ground: -100 },
  objects: [{ id: 'ball', m: 1 }],
  structures: [],
  pendulums: [{ id: 'p', obj: 'ball', pivot: [0, 3], L: 1, kind: 'rope' }],
  init: [{ obj: 'ball', at: [0, 2], vel: [Math.sqrt(50) * 1.01, 0] }],
};

/** 圆轨道卫星:v = √(GM/r) 切向入轨,一整周期回归 */
export const PRESET_ORBIT: SceneDSL = {
  env: { ground: -100 },
  objects: [{ id: 'p', m: 1, gravity: false }],
  structures: [],
  gravity: { G: 1, centers: [{ pos: [0, 0], M: 10 }] },
  init: [{ obj: 'p', at: [1, 0], vel: [0, Math.sqrt(10)] }],
};

/** 双星:质心不动,ω = √(G(m₁+m₂)/d³) = √3,整周期各自回归 */
export const PRESET_BINARY: SceneDSL = {
  env: { ground: -100 },
  objects: [
    { id: 's1', m: 1, gravity: false },
    { id: 's2', m: 2, gravity: false },
  ],
  structures: [],
  gravity: { G: 1, pairwise: true },
  init: [
    { obj: 's1', at: [-2 / 3, 0], vel: [0, (Math.sqrt(3) * 2) / 3] },
    { obj: 's2', at: [1 / 3, 0], vel: [0, -Math.sqrt(3) / 3] },
  ],
};

/** 单杆导轨:30° 斜轨恒力下滑,收尾速度 v_m = mgR·sinθ/(B²L²) = 5 m/s */
export const PRESET_RAIL_SINGLE: SceneDSL = {
  env: { g: 10 },
  objects: [{ id: 'rod', m: 1 }],
  structures: [
    {
      type: 'rails',
      id: 'rail',
      from: [0, 15],
      to: [30 * Math.cos(Math.PI / 6), 0],
      mu: 0,
      B: 1,
      L: 1,
      circuit: { R: 1 },
    },
  ],
  init: [{ obj: 'rod', on: 'rail', s: 1, v: 0 }],
};

/** 双杆导轨:动量守恒共速 2 m/s,焦耳热 = 初末动能差 4 J */
export const PRESET_RAIL_DOUBLE: SceneDSL = {
  env: { g: 10 },
  objects: [
    { id: 'r1', m: 1 },
    { id: 'r2', m: 1 },
  ],
  structures: [
    { type: 'rails', id: 'rail', from: [0, 0], to: [20, 0], mu: 0, B: 1, L: 1, circuit: { R: 1 } },
  ],
  init: [
    { obj: 'r1', on: 'rail', s: 1, v: 4 },
    { obj: 'r2', on: 'rail', s: 5, v: 0 },
  ],
};

/** 交变电场偏转:E = E₀·sin(2πt) ŷ,粒子横穿期间被往返偏转 */
export const PRESET_AC_FIELD: SceneDSL = {
  env: { ground: -100 },
  objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
  structures: [],
  fields: [
    {
      type: 'field',
      id: 'E1',
      kind: 'E',
      region: { shape: 'rect', x0: -2, y0: -2, x1: 2, y1: 2 },
      E: [0, 2],
      time: { kind: 'sine', omega: 2 * Math.PI, phase: 0 },
    },
  ],
  init: [{ obj: 'p', at: [-4, 0], vel: [2, 0] }],
};

// ---------- 几何光学(纯 optics 节) ----------

/** 平行玻璃砖:n = √2,入射 45° → r = 30°,出射平行、侧移 t·sin(i−r)/cos r */
export const PRESET_OPT_BRICK: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  optics: {
    media: [{ id: 'slab', region: { shape: 'rect', x0: -10, y0: 0, x1: 10, y1: 1 }, n: Math.SQRT2 }],
    rays: [{ from: [0, -1], angle: Math.PI / 4 }],
  },
};

/** 全反射:n = 1.5 砖内以 60°(> 临界角 41.8°)射向界面,弹回介质 */
export const PRESET_OPT_TIR: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  optics: {
    media: [{ id: 'glass', region: { shape: 'rect', x0: 0, y0: -3, x1: 2, y1: 3 }, n: 1.5 }],
    rays: [{ from: [0.5, 0], angle: Math.PI / 3 }],
  },
};

/** 圆形介质偏折:n = √2 球,弦高 0.5 → i = 30°,偏向角 2(i−r) */
export const PRESET_OPT_BALL: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  optics: {
    media: [{ id: 'ball', region: { shape: 'circle', center: [0, 0], r: 1 }, n: Math.SQRT2 }],
    rays: [{ from: [-2, 0.5], angle: 0 }],
  },
};

// ---------- 热学(纯 thermal 节,P–V 子视图) ----------

/** 等温膨胀:V 翻倍,W = nRT·ln2,Q = W */
export const PRESET_TH_ISOTHERMAL: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  thermal: { gas: { n: 1 }, initial: { P: 1e5, V: 0.01 }, processes: [{ kind: 'isothermal', V: 0.02 }] },
};

/** 绝热压缩:V 减半,温度升高,W < 0(外界对气体做功) */
export const PRESET_TH_ADIABATIC: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  thermal: { gas: { n: 1 }, initial: { P: 1e5, V: 0.01 }, processes: [{ kind: 'adiabatic', V: 0.005 }] },
};

/** 类卡诺循环:等温→绝热→等温→绝热,闭合回初态,ΣW = ΣQ = 500·ln2 J */
export const PRESET_TH_CARNOT: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  thermal: {
    gas: { n: 1 },
    initial: { P: 1e5, V: 0.01 },
    processes: [
      { kind: 'isothermal', V: 0.02 },
      { kind: 'adiabatic', V: 0.02 * Math.pow(2, 1.5) },
      { kind: 'isothermal', V: 0.01 * Math.pow(2, 1.5) },
      { kind: 'adiabatic', V: 0.01 },
    ],
  },
};

// ---------- 直流电路(网格示意图,节点坐标在 uiLayout) ----------

/** 串联分压:ε = 6 V,R₁+R₂ = 2+4 Ω → I = 1 A,V₁ = 2 V,V₂ = 4 V */
export const PRESET_DC_SERIES: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  circuit: {
    branches: [
      { id: 'E1', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
      { id: 'R1', kind: 'R', from: 'a', to: 'b', R: 2 },
      { id: 'R2', kind: 'R', from: 'b', to: 'gnd', R: 4 },
    ],
  },
  uiLayout: { circuitNodes: { gnd: [0, 0], a: [0, 2], b: [2, 2] } },
};

/** 并联分流:R₁ = 2 ∥ R₂ = 3,ε = 6 V → I₁ = 3 A,I₂ = 2 A,总 5 A */
export const PRESET_DC_PARALLEL: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  circuit: {
    branches: [
      { id: 'E1', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 0 },
      { id: 'R1', kind: 'R', from: 'a', to: 'gnd', R: 2 },
      { id: 'R2', kind: 'R', from: 'a', to: 'gnd', R: 3 },
    ],
  },
  uiLayout: { circuitNodes: { gnd: [0, 0], a: [0, 2] } },
};

/** 含内阻:ε = 6 V,r = 1 Ω,R = 5 Ω → I = 1 A,路端电压 5 V,内耗 1 W */
export const PRESET_DC_INTERNAL: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  circuit: {
    branches: [
      { id: 'E1', kind: 'source', from: 'gnd', to: 'a', emf: 6, r: 1 },
      { id: 'R1', kind: 'R', from: 'a', to: 'gnd', R: 5 },
    ],
  },
  uiLayout: { circuitNodes: { gnd: [0, 0], a: [0, 2] } },
};

/** 混联:R₁ 串 (R₂∥R₃) = 2 + (4∥12) = 5 Ω,ε = 12 V → I = 2.4 A */
export const PRESET_DC_MIXED: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  circuit: {
    branches: [
      { id: 'E1', kind: 'source', from: 'gnd', to: 'a', emf: 12, r: 0 },
      { id: 'R1', kind: 'R', from: 'a', to: 'b', R: 2 },
      { id: 'R2', kind: 'R', from: 'b', to: 'gnd', R: 4 },
      { id: 'R3', kind: 'R', from: 'b', to: 'gnd', R: 12 },
    ],
  },
  uiLayout: { circuitNodes: { gnd: [0, 0], a: [0, 2], b: [2, 2] } },
};

// ---------- 变压器 / 输电(面板表单 + 结果) ----------

/** 理想变压器:220 V,2:1 → U₂ = 110 V,负载 10 Ω → I₂ = 11 A,P = 1210 W */
export const PRESET_TRANSFORMER: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  transformer: { U1: 220, n1: 2, n2: 1, load: 10 },
};

/** 远距输电:220 V 升 10 倍输送,线损从 387 W 降到 6 W(升压降损对照) */
export const PRESET_TRANSMISSION: DslWithLayout = {
  objects: [],
  structures: [],
  init: [],
  transmission: { U: 220, nUp: [1, 10], lineR: 5, nDown: [10, 1], load: 20 },
};

export const PRESETS: Array<{ name: string; dsl: DslWithLayout }> = [
  { name: '湖州三模 16 题(全链路)', dsl: PRESET_HUZHOU },
  { name: '斜面下滑 + 水平制动', dsl: PRESET_INCLINE },
  { name: '外轨脱轨 → 抛体', dsl: PRESET_DETACH },
  { name: '速度选择器(E×B 直线)', dsl: PRESET_SELECTOR },
  { name: '匀强磁场圆周运动', dsl: PRESET_BCIRCLE },
  { name: '组合场 E→B', dsl: PRESET_EB },
  { name: '弹性碰撞(等质量速度交换)', dsl: PRESET_COLLIDE_ELASTIC },
  { name: '完全非弹性碰撞(粘连)', dsl: PRESET_COLLIDE_INELASTIC },
  { name: '弹簧振子(T = 1 s)', dsl: PRESET_SPRING_OSC },
  { name: '弹簧类碰撞(pushOnly)', dsl: PRESET_SPRING_COLLIDE },
  { name: '阿特伍德机', dsl: PRESET_ATWOOD },
  { name: '单摆(振幅 5°)', dsl: PRESET_PENDULUM },
  { name: '竖直圆周绳模型(临界过顶)', dsl: PRESET_CIRCLE_ROPE },
  { name: '圆轨道卫星', dsl: PRESET_ORBIT },
  { name: '双星(质心不动)', dsl: PRESET_BINARY },
  { name: '单杆导轨收尾速度', dsl: PRESET_RAIL_SINGLE },
  { name: '双杆导轨共速', dsl: PRESET_RAIL_DOUBLE },
  { name: '交变电场偏转(正弦)', dsl: PRESET_AC_FIELD },
  { name: '光学:平行玻璃砖折射', dsl: PRESET_OPT_BRICK },
  { name: '光学:全反射(60° > 临界角)', dsl: PRESET_OPT_TIR },
  { name: '光学:圆形介质偏折', dsl: PRESET_OPT_BALL },
  { name: '热学:等温膨胀', dsl: PRESET_TH_ISOTHERMAL },
  { name: '热学:绝热压缩', dsl: PRESET_TH_ADIABATIC },
  { name: '热学:类卡诺循环', dsl: PRESET_TH_CARNOT },
  { name: '电路:串联分压', dsl: PRESET_DC_SERIES },
  { name: '电路:并联分流', dsl: PRESET_DC_PARALLEL },
  { name: '电路:含内阻电源', dsl: PRESET_DC_INTERNAL },
  { name: '电路:混联', dsl: PRESET_DC_MIXED },
  { name: '变压器 220→110', dsl: PRESET_TRANSFORMER },
  { name: '远距输电(升压降损)', dsl: PRESET_TRANSMISSION },
];
