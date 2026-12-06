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
    readonly flipSchedule: {
        key: string;
        next: (t: number) => number;
    } | null;
}
export declare function makeField(dsl: FieldDSL): Field;
/**
 * 方波场翻转切步探针(场级时间事件,每方波场一个):
 * g = t − t_scheduled(direction +1);apply 把调度重算为「刚触发的翻转」的下一翻转——
 * 落点在穿越前侧 ≤1e-9 s,若按当前 t 重算会返回同一翻转而续积重触(齐诺),
 * 按调度值重算则严格后进,天然防重触(同 kick 的 fired 标志思路)。
 * apply 不改任何动力学——力是 (pos, t) 的函数,切步即目的(防 RK4 跨翻转混积)。
 */
export declare function fieldTimeProbes(fields: Field[]): EventProbe<BasicSimState>[];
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
export declare function fieldBoundaryProbe(objId: string, field: Field): EventProbe<BasicSimState>;
//# sourceMappingURL=fields.d.ts.map