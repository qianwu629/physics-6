/**
 * 受力工具(设计文档 §5):重力投影、支持力、库仑摩擦。
 *
 * 关键约定(混合动力哲学 §2.3):每个体制(regime)内所有力关于状态光滑;
 * 不连续(摩擦换向、粘滑切换)一律由事件切换体制,不写 sign 跳变进连续流。
 * 下面的 vRel === 0 分支只会在事件跃迁后的重启点被命中,属于体制边界。
 */

/** 重力驱动力(沿切向的加速度分量):g_vec·t̂,g_vec = (0, −g) */
export function gravityDrive(g: number, tangent: [number, number]): number {
  return -g * tangent[1];
}

/**
 * 直线段支持力(把物体压在骑行侧的力的大小,可为负)。
 * 直线无法向加速度:N + m·(g_vec·n̂) = 0 ⇒ N = m·g·n̂_y。
 * N < 0 出现在外悬段(n̂ 朝下),意味着物体无法贴轨,应脱离(由事件处理)。
 */
export function lineNormalForce(m: number, g: number, normal: [number, number]): number {
  return m * g * normal[1];
}

/**
 * 圆弧支持力(向心方向为正):N_c = m·u²/r + m·g·n̂_c_y。
 * 各模式的约束语义:
 *   pipe  双侧约束,N_c 任意符号,永不脱离;
 *   inner 内轨(环内侧),轨道只能向圆心推:N_c < 0 即脱离;
 *   outer 外轨(球面外侧),轨道只能背离圆心推:N_c > 0 即脱离。
 * 脱离只用力判据(设计文档 §5,严禁位置判据)。
 */
export function arcNormalForce(m: number, g: number, u: number, r: number, normal: [number, number]): number {
  return (m * u * u) / r + m * g * normal[1];
}

/** 该圆弧模式下保持接触所需的「有效支持力」,< 0 即脱离 */
export function contactForce(arcMode: 'pipe' | 'inner' | 'outer', nC: number): number {
  if (arcMode === 'outer') return -nC;
  return nC; // inner: nC;pipe 不用作脱离判据
}

/**
 * 动摩擦力(沿切向,带符号)。
 * @param mu    摩擦系数
 * @param nMag  支持力大小
 * @param sigma 相对运动方向(±1,体制变量):摩擦 = −μN·σ。
 *
 * σ 由体制切换事件设定与翻转(停止事件不粘、共速失败、进入新段),
 * 体制内恒定 ⇒ rhs 光滑,不连续只存在于事件边界(设计文档 §2.3/§8.3)。
 * 切勿写成 −μN·sign(v):sign 跳变在体制内会被 RK4 各阶段平均,
 * 形成绕 v=0 的数值极限环,使「速度变号」事件永远无法在步尾观测到。
 */
export function kineticFriction(mu: number, nMag: number, sigma: number): number {
  return -mu * Math.abs(nMag) * sigma;
}

/** 静止判据:保持相对静止所需摩擦力 |drive| 是否不超过 μN */
export function canHoldStatic(mu: number, nMag: number, drive: number): boolean {
  return Math.abs(drive) <= mu * Math.abs(nMag);
}
