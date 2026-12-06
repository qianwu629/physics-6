/**
 * 匀强场区域(调研报告 §3.4 / §4.2.3):空间分区力场。
 *
 * v1 场力只作用于抛体(flight)体制的粒子——覆盖带电粒子在组合场中的运动;
 * 链上滑动/板块体制的受力不含场(电磁导轨属后续里程碑,见设计文档 §4 表格)。
 *
 * 约定:
 *   E 场:场强矢量 [Ex, Ey],力 = qE,可做功;
 *   B 场:垂直纸面,标量正 = 向外(⊙);力 = q·v×B = qB·[v_y, −v_x],恒不做功。
 *
 * 能量记账:锐边界匀强场的力全局非保守(绕跨边界闭合回路做功 ≠ 0),
 * 不存在位置函数形式的电势能——故与传送带电机同法:功率积分进状态向量
 * 槽位 work:field,能量账以 −WF 入账(见 compile.ts),穿越边界处账目连续。
 * 时间调制(§3.4 挑战 5):E(t) = E·f(t) / B(t) = B·f(t),功率按 f(t) 瞬时值积分,
 * 账目仍闭合(场由外部源驱动,功有来去);方波翻转由 fieldTimeProbes 精确切步;
 * B 时变只调制洛伦兹力,不建模感应电场。
 */
import type { FieldDSL, FieldRegionDSL } from './dsl';
import { BasicSimState, type EventProbe, type Vec2 } from './types';

export interface Field {
  readonly id: string;
  readonly kind: 'E' | 'B';
  /** 归一化后的区域(rect 已排好对角) */
  readonly region: FieldRegionDSL;
  /** 场强矢量 (N/C);kind='B' 时为 [0, 0] */
  readonly E: Vec2;
  /** 磁感应强度 (T),正 = 垂直纸面向外;kind='E' 时为 0 */
  readonly B: number;
  /** 有向距离:区内为正,区外为负,边界为 0(事件函数用) */
  signedDist(p: Vec2): number;
  /** 有向距离的梯度(单位向量,指向区内;穿越方向判定用) */
  gradDist(p: Vec2): Vec2;
  contains(p: Vec2): boolean;
  /** 对带电粒子的加速度贡献 (m/s²);区外或中性粒子为零;st 缺省 = 直接调用(t 取 0、方波取原始时间函数) */
  accel(pos: Vec2, vel: Vec2, q: number, m: number, st?: BasicSimState): Vec2;
  /** 场对粒子做功的功率 (W);B 场与区外恒 0 */
  power(pos: Vec2, vel: Vec2, q: number, st?: BasicSimState): number;
  /** 方波调制的翻转调度:extra 键(regime:tvNext:<id>)+ 严格大于给定时刻的下一翻转时刻 */
  readonly flipSchedule: { key: string; next: (t: number) => number } | null;
}

/**
 * 方波原始符号函数(±1 占空交替);体制化见 factorOf——
 * 时间事件无法像场边界那样做位置吸附(t 由引擎管理),续积 RK4 首阶段会以 1/6 权重
 * 混入翻转前的力 → 方波力必须是「体制常数」:每段符号由调度 S(下一翻转时刻)决定,
 * 段 = (prevFlip(S), S),事件切换 S 即切换力(与摩擦 σ 同哲学:体制内光滑)。
 */
function squareRaw(period: number, dutyT: number, t: number): number {
  const tau = ((t % period) + period) % period;
  return tau < dutyT ? 1 : -1;
}

/** 调制因子闭包:恒定 1;sine = sin(ωt+phase)(光滑,无需事件);square = 体制段符号 */
function factorOf(dsl: FieldDSL): (st?: BasicSimState) => number {
  const time = dsl.time;
  if (!time) return () => 1;
  if (time.kind === 'sine') {
    const phase = time.phase ?? 0;
    return (st) => Math.sin(time.omega * (st?.t ?? 0) + phase);
  }
  const period = time.period;
  const dutyT = (time.duty ?? 0.5) * period;
  const key = `regime:tvNext:${dsl.id}`;
  return (st) => {
    const S = st?.extra.get(key)?.[0];
    // 无状态直接调用回退原始时间函数;有状态取当前段(以 S 结尾的段)的符号
    if (S === undefined) return squareRaw(period, dutyT, st?.t ?? 0);
    return squareRaw(period, dutyT, S - 1e-12);
  };
}

/** 方波下一翻转时刻(严格大于 t):翻转位于 k·T + duty·T 与 (k+1)·T 两处 */
function nextSquareFlip(period: number, dutyT: number): (t: number) => number {
  return (t) => {
    const k = Math.floor(t / period);
    const c1 = k * period + dutyT;
    if (c1 > t) return c1;
    return (k + 1) * period;
  };
}

export function makeField(dsl: FieldDSL): Field {
  const region = normalizeRegion(dsl.region);
  const sd = signedDistanceFn(region);
  const grad = gradDistanceFn(region);
  const E: Vec2 = dsl.kind === 'E' ? [dsl.E![0], dsl.E![1]] : [0, 0];
  const B = dsl.kind === 'B' ? dsl.B! : 0;
  const ft = factorOf(dsl);
  return {
    id: dsl.id,
    kind: dsl.kind,
    region,
    E,
    B,
    signedDist: sd,
    gradDist: grad,
    contains: (p) => sd(p) >= 0,
    accel: (pos, vel, q, m, st) => {
      if (q === 0 || sd(pos) < 0) return [0, 0];
      const s = ft(st);
      if (s === 0) return [0, 0];
      if (dsl.kind === 'E') return [(s * q * E[0]) / m, (s * q * E[1]) / m];
      const w = (s * q * B) / m;
      return [w * vel[1], -w * vel[0]];
    },
    power: (pos, vel, q, st) => {
      if (dsl.kind !== 'E' || q === 0 || sd(pos) < 0) return 0;
      return ft(st) * q * (E[0] * vel[0] + E[1] * vel[1]);
    },
    flipSchedule:
      dsl.time?.kind === 'square'
        ? {
            key: `regime:tvNext:${dsl.id}`,
            next: nextSquareFlip(dsl.time.period, (dsl.time.duty ?? 0.5) * dsl.time.period),
          }
        : null,
  };
}

/**
 * 方波场翻转切步探针(场级时间事件,每方波场一个):
 * g = t − t_scheduled(direction +1);apply 把调度重算为「刚触发的翻转」的下一翻转——
 * 落点在穿越前侧 ≤1e-9 s,若按当前 t 重算会返回同一翻转而续积重触(齐诺),
 * 按调度值重算则严格后进,天然防重触(同 kick 的 fired 标志思路)。
 * apply 不改任何动力学——力是 (pos, t) 的函数,切步即目的(防 RK4 跨翻转混积)。
 */
export function fieldTimeProbes(fields: Field[]): EventProbe<BasicSimState>[] {
  const out: EventProbe<BasicSimState>[] = [];
  for (const f of fields) {
    const sch = f.flipSchedule;
    if (!sch) continue;
    out.push({
      id: `fieldFlip:${f.id}`,
      direction: 1,
      g: (st) => st.t - st.extra.get(sch.key)![0],
      apply: (st) => {
        st.extra.set(sch.key, [sch.next(st.extra.get(sch.key)![0])]);
      },
    });
  }
  return out;
}

/** 矩形对角归一化(x0<x1, y0<y1);圆形拷贝 */
function normalizeRegion(r: FieldRegionDSL): FieldRegionDSL {
  if (r.shape === 'rect') {
    return {
      shape: 'rect',
      x0: Math.min(r.x0, r.x1),
      y0: Math.min(r.y0, r.y1),
      x1: Math.max(r.x0, r.x1),
      y1: Math.max(r.y0, r.y1),
    };
  }
  return { shape: 'circle', center: [r.center[0], r.center[1]], r: r.r };
}

/**
 * 有向距离的梯度(单位向量,指向区内)。
 * 矩形取活跃边(四个半程距离最小者)的内法向;外角部两边并列时取其一,
 * 对穿越方向判定(∇sd·v 的符号)无影响。圆形指向圆心。
 */
function gradDistanceFn(region: FieldRegionDSL): (p: Vec2) => Vec2 {
  if (region.shape === 'rect') {
    const { x0, y0, x1, y1 } = region;
    return (p) => {
      const d: Array<[number, Vec2]> = [
        [p[0] - x0, [1, 0]],
        [x1 - p[0], [-1, 0]],
        [p[1] - y0, [0, 1]],
        [y1 - p[1], [0, -1]],
      ];
      let best = d[0];
      for (const cand of d) if (cand[0] < best[0]) best = cand;
      return best[1];
    };
  }
  const [cx, cy] = region.center;
  return (p) => {
    const dx = cx - p[0];
    const dy = cy - p[1];
    const len = Math.hypot(dx, dy);
    return len > 0 ? [dx / len, dy / len] : [0, 0];
  };
}
/**
 * 有向距离:区内为正。
 * 矩形取四半平面距离的最小值(边附近精确,外角部为近似——连续且符号正确,
 * 满足事件函数要求);圆形为 r − |p − c|。
 */
function signedDistanceFn(region: FieldRegionDSL): (p: Vec2) => number {
  if (region.shape === 'rect') {
    const { x0, y0, x1, y1 } = region;
    return (p) => Math.min(p[0] - x0, x1 - p[0], p[1] - y0, y1 - p[1]);
  }
  const [cx, cy] = region.center;
  const { r } = region;
  return (p) => r - Math.hypot(p[0] - cx, p[1] - cy);
}

/** 事件落点记录(与 compile.ts 的 rec 同约:只由 apply 追加,rhs 不碰) */
function rec(s: BasicSimState, key: string, ...vals: number[]): void {
  const a = s.extra.get(key);
  if (a) a.push(...vals);
  else s.extra.set(key, [...vals]);
}

/**
 * 场区边界穿越探针:g = 有向距离,双向触发。
 * apply 不改体制——力只是位置的函数,事件切步本身即保证折点精度。
 *
 * 吸附:沿速度方向推进 d = v·2e-9 + 1e-12 m。二分定位(events.ts locateEvent)
 * 的落点最多落后真穿越点 v·bisectTol = v·1e-9 m(沿边界法向),相对吸附必须
 * 盖过这个差距,否则下一轮 g0 仍未变号、同一物理穿越被重复触发(齐诺)。
 * 接缝探针用绝对吸附 q = jq ± 1e-12 故无此问题;场边界是二维曲线,只能相对吸附。
 *
 * 穿越方向:entering ⇔ ∇sd·v > 0(运动指向区内)。不能用位置符号判定——
 * 同时事件(如出 E 区 = 进 B 区)共享同一 pos,先执行的兄弟探针吸附后,
 * 后执行者看到的位置已在界后,会误判方向;vel 不被吸附影响,判定稳健。
 *
 * 记录 rec:field:<id> = [t, x, y, vx, vy, entering(1=进入 / 0=离开)]。
 */
export function fieldBoundaryProbe(objId: string, field: Field): EventProbe<BasicSimState> {
  return {
    id: `field:${field.id}`,
    g: (s) => field.signedDist(s.objects.get(objId)!.pos),
    apply: (s) => {
      const b = s.objects.get(objId)!;
      if (b.mode !== 'flight') return;
      const n = field.gradDist(b.pos);
      const entering = n[0] * b.vel[0] + n[1] * b.vel[1] > 0;
      const sp = Math.hypot(b.vel[0], b.vel[1]);
      if (sp > 1e-15) {
        const d = sp * 2e-9 + 1e-12;
        b.pos = [b.pos[0] + (b.vel[0] / sp) * d, b.pos[1] + (b.vel[1] / sp) * d];
      }
      rec(s, `rec:field:${field.id}`, s.t, b.pos[0], b.pos[1], b.vel[0], b.vel[1], entering ? 1 : 0);
    },
  };
}
