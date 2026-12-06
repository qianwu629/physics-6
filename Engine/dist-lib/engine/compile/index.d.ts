/**
 * 编译层(设计文档 §3 编译层):DSL → 内核 Scene。
 *
 * 职责:
 *   1. 每物体端点邻接建链(chain.ts),获得各自的全局弧长坐标 q;
 *   2. 按场景生成动态状态向量布局(layout.ts),rhs 按各物体当前体制分派(rhs.ts);
 *   3. 生成全部事件探测器(每轮检测从当前状态重新生成 = 局部重编译,probes.ts);
 *   4. 注册能量账条目与考点记录(rec:*,energy.ts)。
 *
 * 状态向量布局:见 layout.ts。旧场景(1 滑块 + 可选 1 木板)产出与旧固定 15 维
 * 布局逐位一致的向量;多物体场景按物体表顺序扩张。
 *
 * 体制(每物体 mode):
 *   slide 链上滑动 / stick 链上静止 / comoving 与带共速 /
 *   stack 板上滑动 / stackStick 板共速整体 / boardOnly 滑块已离场、木板独停 /
 *   flight 抛体(含场中运动:场力编进本体制 rhs) / done 终止。
 *
 * 摩擦方向是体制变量(σ),存放在 state.extra 的 'regime:sigma:<id>' / 'regime:stackSigma',
 * 由事件跃迁设定与翻转,rhs 内恒定——这是事件能被步尾观测到的前提(见 forces.ts)。
 *
 * 注意:Component.forces 在本架构中不被使用——编译层直接把各元件的合力
 * 编进广义坐标 rhs(设计文档 §2.2),能量与考点经 energyTerms/checkpoints 上报。
 */
import { Chain } from '../chain';
import { type FieldRegionDSL } from '../dsl';
import { type Scene } from '../engine';
import type { Segment } from '../segments';
import { BasicSimState, type Vec2 } from '../types';
import { type BoardInfo, type Ctx } from './ctx';
export { rec, type BoardInfo, type Ctx, type MobileCtx } from './ctx';
export { buildLayout, AUX_BASE_KEYS, type Layout, type ObjectSlots } from './layout';
export interface SegmentGraphics {
    id: string;
    kind: Segment['kind'];
    mu: number;
    belt: number;
    arcMode: Segment['arcMode'];
    /** 采样折线(圆弧已展开),供 UI 直接绘制 */
    points: Vec2[];
    onChain: boolean;
}
export interface FieldGraphics {
    id: string;
    kind: 'E' | 'B';
    region: FieldRegionDSL;
    E: Vec2;
    B: number;
}
export interface SceneGraphics {
    g: number;
    ground: number;
    segments: SegmentGraphics[];
    fields: FieldGraphics[];
    board: BoardInfo | null;
    sliderM: number;
}
export interface CompileResult {
    scene: Scene<BasicSimState>;
    /** 编译期共享上下文(碰撞对/弹簧/绳等元件表;主要供调试与测试) */
    ctx: Ctx;
    /** 首个运动物体(init[0])的链;纯自由场景为空链 */
    chain: Chain;
    /** 各运动物体的链(按 init 顺序) */
    chains: Map<string, Chain>;
    board: BoardInfo | null;
    graphics: SceneGraphics;
    /** 首个运动物体 id(= dsl.init[0].obj,向后兼容) */
    sliderId: string;
    boardId: string | null;
    /** 全部运动物体 id(init 顺序) */
    mobileIds: string[];
}
export declare function compileScene(raw: unknown): CompileResult;
//# sourceMappingURL=index.d.ts.map