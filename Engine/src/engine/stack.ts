/**
 * 板块耦合(设计文档 §5「板块(广义)」):滑块冲上木板后的双体滞回状态机。
 *
 * 体制:
 *   stack      — 相对滑动段:滑块受板摩擦 ±μ₁mg,木板受滑块反作用与地面摩擦;
 *   stackStick — 共速整体段:两者锁定,一起受地面摩擦减速;
 *   终止       — 滑出板右端(转抛体/结束)或整体停下。
 *
 * 所有加速度/热功率都是当前体制内的光滑函数;切换由 compile.ts 的事件完成。
 */

export interface StackParams {
  /** 滑块质量 m */
  m: number;
  /** 木板质量 M */
  boardM: number;
  /** 滑块—木板摩擦系数 μ₁ */
  muTop: number;
  /** 木板—地面摩擦系数 μ₂ */
  muGround: number;
  /** 重力加速度 */
  g: number;
}

export interface StackAccel {
  /** 滑块加速度 */
  aU: number;
  /** 木板加速度 */
  aVB: number;
  /** 板间摩擦耗散功率 Q̇_stack = μ₁mg·|v_rel| */
  qStackDot: number;
  /** 地面摩擦耗散功率 Q̇_ground = μ₂(m+M)g·|v_b|(仅木板运动时) */
  qGroundDot: number;
}

/** 滑动段(stack):σ = 相对运动方向(v_rel = u − v_b 的符号,体制变量,由事件设定/翻转) */
export function stackSlipAccel(p: StackParams, u: number, vB: number, sigma: number): StackAccel {
  const f1 = p.muTop * p.m * p.g; // 板间动摩擦大小
  // 滑块:摩擦力抵抗相对运动
  const aU = (-f1 * sigma) / p.m;
  // 木板:滑块反作用 + 地面摩擦(地面静摩擦可先压住木板)
  const driveBoard = f1 * sigma;
  const groundMax = p.muGround * (p.m + p.boardM) * p.g;
  let aVB: number;
  if (vB !== 0) {
    aVB = (driveBoard - groundMax * Math.sign(vB)) / p.boardM;
  } else if (Math.abs(driveBoard) <= groundMax) {
    aVB = 0; // 地面静摩擦压住,木板不动
  } else {
    aVB = (driveBoard - groundMax * Math.sign(driveBoard)) / p.boardM;
  }
  return {
    aU,
    aVB,
    qStackDot: f1 * Math.abs(u - vB),
    qGroundDot: groundMax * Math.abs(vB),
  };
}

/** 共速检验:整体以 μ₂g 减速时滑块所需静摩擦 m·μ₂g 是否不超过 μ₁mg */
export function canStickStack(p: StackParams): boolean {
  return p.m * p.muGround * p.g <= p.muTop * p.m * p.g;
}

/** 整体段(stackStick):两者锁定一起减速。进入时 vB > 0 恒成立(共速事件保证),
 *  减速度取体制常量 −μ₂g;vB 归零由停止事件切换。切勿写 −μ₂g·sign(vB):
 *  sign 跳变在体制内会被 RK4 平均成极限环,vB 永不在步尾变号(见 forces.ts)。 */
export function stackStickAccel(p: StackParams, vB: number): number {
  if (vB === 0) return 0;
  return -p.muGround * p.g;
}
