/**
 * 定步长积分器(设计文档 §8.1)。
 * 作用在平坦的 number[] 状态向量上,导数函数由外部传入;纯函数、确定性:
 * 不修改入参 y,不引入任何随机或浮点序依赖(固定循环顺序求和)。
 */
/** 右端函数:dy/dt = f(t, y)。必须纯函数、确定性。 */
export type DerivativeFn = (t: number, y: number[]) => number[];
/**
 * 经典四阶 Runge–Kutta(光滑段用)。
 * @param f  右端函数
 * @param t  当前时刻
 * @param y  当前状态向量(不被修改)
 * @param h  步长
 * @returns  新状态向量
 */
export declare function rk4Step(f: DerivativeFn, t: number, y: number[], h: number): number[];
/**
 * 半隐式欧拉(辛欧拉,振荡段用):先用起点加速度更新速度,再用新速度更新位置。
 * 长时振荡能量有界不发散(辛结构),代价是一阶精度。
 *
 * 布局约定:y = [q_0..q_{nPos-1}, v_0..v_{nPos-1}, ...aux],f 返回 [q̇..., v̇(=a)..., auẋ...]。
 *   v_i ← v_i + h·a_i(t, q, v)
 *   q_i ← q_i + h·v_i(新)
 * 尾部 aux 分量(若有)用显式欧拉:aux ← aux + h·auẋ。
 *
 * @param nPos 位置分量数(速度分量紧随其后,数量相同)
 */
export declare function semiImplicitEulerStep(f: DerivativeFn, t: number, y: number[], h: number, nPos: number): number[];
//# sourceMappingURL=integrator.d.ts.map