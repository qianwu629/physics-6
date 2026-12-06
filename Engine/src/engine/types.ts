/**
 * 内核公共类型,以设计文档 §4.1 为蓝本。
 * 纯 TS、零 DOM 运行时依赖:draw 的 CanvasRenderingContext2D 仅为类型引用,内核从不调用它。
 */

/** 二维矢量(米 / 米每秒) */
export type Vec2 = [number, number];

/** 单个物体的状态:质量、位置、速度,以及约束流形上的广义坐标 */
export interface BodyState {
  /** 质量 (kg) */
  m: number;
  /** 位置 (m) */
  pos: Vec2;
  /** 速度 (m/s) */
  vel: Vec2;
  /** 所处结构/元件 id(自由运动时为 undefined) */
  structure?: string;
  /** 广义坐标(弧长 s、角度 φ 等,由所属结构解释) */
  s?: number;
  /** 广义速度 */
  v?: number;
  /** 阶段模式标志(如 'sliding' / 'stopped' / 'flight'),由事件跃迁改写 */
  mode?: string;
}

/**
 * 模拟状态。
 * 必须可 clone():事件引擎的"回退—重积"语义依赖深拷贝(见 events.ts)。
 * 自定义状态类若增加字段,必须同步覆盖 clone()。
 */
export interface SimState {
  /** 模拟时间 (s) */
  t: number;
  /** 各物体状态;Map 插入序即确定性的枚举顺序 */
  objects: Map<string, BodyState>;
  /** 附加状态(电容电量 q、电感电流 I_L、累计耗散热等) */
  extra: Map<string, number[]>;
  /** 深拷贝:返回与自身无共享可变数据的新状态 */
  clone(): this;
}

/** SimState 的标准实现 */
export class BasicSimState implements SimState {
  t = 0;
  readonly objects = new Map<string, BodyState>();
  readonly extra = new Map<string, number[]>();

  clone(): this {
    const c = new BasicSimState();
    c.t = this.t;
    for (const [id, b] of this.objects) {
      c.objects.set(id, { ...b, pos: [b.pos[0], b.pos[1]], vel: [b.vel[0], b.vel[1]] });
    }
    for (const [k, arr] of this.extra) {
      c.extra.set(k, [...arr]);
    }
    return c as this;
  }
}

/**
 * 事件探测器(设计文档 §2.3 / §4.1)。
 * g 必须是纯函数;apply 在事件时刻的状态上原位修改(冲量 / 模式切换 / 约束重建)。
 */
export interface EventProbe<S extends SimState = SimState> {
  id: string;
  /** 事件函数:连续标量,步首步尾符号变化即候选 */
  g(s: S): number;
  /** 期望穿越方向:1 = 由负到正,-1 = 由正到负,0 或缺省 = 双向 */
  direction?: 1 | -1 | 0;
  /** 同时事件的执行次序:数值大者先执行,缺省 0;再并列按 id 字典序(保证确定性) */
  priority?: number;
  /** 跃迁:改模式 / 施加冲量 / 重建约束 */
  apply(s: S): void;
}

/** 统一元件接口(设计文档 §4.1) */
export interface Component<S extends SimState = SimState> {
  id: string;
  /** 运动学:广义坐标 → 位形(位置/切向/法向);自由运动元件可省略 */
  kinematics?(s: number): { pos: Vec2; tangent: Vec2; normal: Vec2 };
  /** 受力:返回各物体所受力(可依赖速度、相对速度、场、电路状态) */
  forces(s: S): Map<string, Vec2>;
  /** 本元件贡献的事件探测器 */
  probes(s: S): EventProbe<S>[];
  /** 能量条目(动能修正/势能/耗散/储能),进入能量账 */
  energyTerms(s: S): Record<string, number>;
  /** 绘制(呈现层调用,内核不依赖) */
  draw?(ctx: CanvasRenderingContext2D, s: S): void;
  /** 考点提取:收尾速度/共速点/周期/脱轨点等 */
  checkpoints?(s: S): Record<string, number>;
}

/** 积分器选择:rk4 = 光滑段(精度好);semiImplicitEuler = 振荡段(辛积分,长时能量不发散) */
export type IntegratorKind = 'rk4' | 'semiImplicitEuler';

/**
 * 平坦状态向量 ⇆ 结构化状态 的适配器——编译层(后续 compile.ts)的核心输出接口。
 * 向量布局约定:y = [q_0..q_{nPos-1}, v_0..v_{nPos-1}, ...aux]
 * 其中 v_i = q̇_i;aux(电容电量、累计热量等)跟随其后。
 * rhs 返回同序导数 [q̇..., v̇..., auẋ...]。
 */
export interface VectorAdapter<S extends SimState = SimState> {
  /** 向量维度(≥ 2×nPos) */
  readonly size: number;
  /** 位置分量数;速度分量紧随其后占同样数量。semiImplicitEuler 依赖此约定 */
  readonly nPos: number;
  /** 结构化状态 → 平坦向量 */
  pack(s: S): number[];
  /** 平坦向量 → 原位写回结构化状态(不改 t 与非向量字段) */
  unpack(y: ArrayLike<number>, s: S): void;
  /** 右端函数:给定结构化状态,返回 dy/dt(与 pack 同序) */
  rhs(s: S): number[];
}
