/**
 * 能量账 world 元件:各条目按物体表汇总(单物体场景与旧值一致)。
 * 条目键保持旧名(kinetic / potential / heatTrack / …),新增模块经 extraTerms 追加。
 */
import type { BasicSimState, Component } from '../types';
import type { Ctx } from './ctx';
export declare function makeWorld(ctx: Ctx): Component<BasicSimState>;
//# sourceMappingURL=energy.d.ts.map