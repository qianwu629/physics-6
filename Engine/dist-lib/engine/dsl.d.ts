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
export type FieldRegionDSL = {
    shape: 'rect';
    x0: number;
    y0: number;
    x1: number;
    y1: number;
} | {
    shape: 'circle';
    center: [number, number];
    r: number;
};
/** 场幅值的时间调制(缺省 = 恒定):sine 正弦 / square 方波(翻转由事件精确切步) */
export type FieldTimeDSL = {
    kind: 'sine';
    omega: number;
    phase?: number;
} | {
    kind: 'square';
    period: number;
    duty?: number;
};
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
    ground: {
        mu: number;
    };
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
export type CircuitBranchDSL = {
    id: string;
    kind: 'source';
    from: string;
    to: string;
    emf: number;
    r: number;
} | {
    id: string;
    kind: 'R';
    from: string;
    to: string;
    R: number;
} | {
    id: string;
    kind: 'meter';
    from: string;
    to: string;
    ideal: 'ammeter' | 'voltmeter';
} | {
    id: string;
    kind: 'switch';
    from: string;
    to: string;
    closed: boolean;
};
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
/** 校验并收窄未知输入为 SceneDSL;失败抛中文错误 */
export declare function validateDSL(raw: unknown): SceneDSL;
//# sourceMappingURL=dsl.d.ts.map