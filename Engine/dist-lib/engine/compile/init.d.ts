import type { SceneDSL } from '../dsl';
import type { Segment } from '../segments';
import { BasicSimState, type Vec2 } from '../types';
import { type BoardCtx, type Ctx, type MobileCtx } from './ctx';
export interface MobileInit {
    mc: MobileCtx;
    /** 初始广义坐标/速度(自由初始化为 0) */
    q0: number;
    u0: number;
    mode: string;
    sigma: number;
    /** 自由初始化:初始位形直接给定 */
    free: boolean;
    freePos?: Vec2;
    freeVel?: Vec2;
}
/** 逐物体建链 + 初始体制判定(dsl.init 顺序) */
export declare function prepareMobiles(dsl: SceneDSL, segments: Segment[], g: number): MobileInit[];
/** 板块耦合:板位必须贴 top 滑块链的终点端、该端切向水平、板面与地面同高 */
export declare function prepareBoard(dsl: SceneDSL, inits: MobileInit[], g: number, ground: number): BoardCtx | null;
/** 装配初始状态(objects Map 插入序 = init 顺序,木板殿后;extra 置零 + σ 键) */
export declare function assembleInitial(ctx: Ctx, inits: MobileInit[]): BasicSimState;
//# sourceMappingURL=init.d.ts.map