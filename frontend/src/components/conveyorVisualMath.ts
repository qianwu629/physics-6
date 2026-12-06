/**
 * conveyorVisualMath — 传送带可视化的纯数学（不参与物理）
 *
 * 约定：halfWidth = 局部 X（运动方向）半长；halfDepth = 局部 Z（带宽）半宽。
 * 物理驱动仍由 conveyorCalc / ConveyorBeltSystem 负责，这里只决定纹理滚动相位、
 * 滚筒角速度与装饰件尺寸。
 */

/** 一个纹理 tile 内的挡条数量 */
export const CLEATS_PER_TILE = 4;
/** 挡条世界间距（m），repeat=1 时一个 tile = 4 × 0.55m */
export const CLEAT_PITCH = 0.55;
const TILE_WORLD = CLEATS_PER_TILE * CLEAT_PITCH;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mod = (n: number, m: number) => ((n % m) + m) % m;

/** 带面纹理横向重复数；大带封顶 48 避免摩尔纹，小带至少 1 */
export function beltRepeatX(beltLength: number): number {
  return clamp(beltLength / TILE_WORLD, 1, 48);
}

/**
 * texture.offset.x：three 采样坐标 = uv × repeat + offset。
 * offset 减小 → 图案向 +u（局部 +X）移动，因此 +speed 时取 -travel/tile。
 */
export function beltScrollOffset(travel: number, beltLength: number, repeatX: number): number {
  const tile = beltLength / Math.max(repeatX, 1e-6);
  return mod(-travel / Math.max(tile, 1e-6), 1);
}

/**
 * 滚筒绕自身轴（局部 +Z）的角度增量。
 * 轴为 +Z 时 ω > 0 会让顶部向 -X，因此 +speed 必须让角度减小。
 */
export function rollerAngleDelta(speed: number, radius: number, dt: number): number {
  return -(speed / Math.max(radius, 1e-6)) * dt;
}

export interface BeltVisualDims {
  rollerR: number;
  railT: number;
  railH: number;
  eps: number;
  decorate: boolean;
}

/** 尺寸自适应 + 极小尺寸退化保护（过小时只显示带面） */
export function beltVisualDims(
  halfWidth: number,
  halfHeight: number,
  halfDepth: number,
): BeltVisualDims {
  const rollerR = clamp(Math.min(halfHeight * 0.42, halfDepth * 0.45), 0.02, 0.22);
  const railT = clamp(Math.min(halfDepth * 0.1, halfHeight * 0.4), 0.012, 0.05);
  // 低矮护栏：纯视觉、无 collider，因此不做成高于物体的挡板
  const railH = clamp(halfHeight * 0.25, 0.01, 0.05);
  const eps = clamp(halfHeight * 0.02, 0.0008, 0.004); // 带面抬升，防 z-fighting
  const decorate = halfWidth >= 0.12 && halfDepth >= 0.06 && halfHeight >= 0.015;
  return { rollerR, railT, railH, eps, decorate };
}
