/**
 * 抛体体制(脱轨/离开链端后):真二维自由飞行,仅重力,RK4 积分。
 * 落地(y ≤ ground)即终止,由 compile.ts 的事件处理。
 */
/** 进入抛体时的落地守卫:已在地面高度且不在上升,直接终止,无需飞行 */
export declare function shouldLandImmediately(y: number, vy: number, ground: number): boolean;
//# sourceMappingURL=projectile.d.ts.map