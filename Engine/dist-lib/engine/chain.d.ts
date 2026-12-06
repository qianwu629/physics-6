/**
 * 轨道链(设计文档 §5「连接点拼接」)。
 *
 * 编译期把端点相连(位置容差内)的段按邻接关系串成有序链,
 * 物体在链上只有一个全局弧长坐标 q;段间平滑连接只传速率,无能量损失。
 *
 * 方向处理:链的 +q 方向 = 起始段的原生方向;后续段按连接关系决定正反向
 * (flip)。flip 时切向取反、法向不变(法向是几何属性)。
 */
import { type Kinem, type Segment } from './segments';
import type { Vec2 } from './types';
export interface OrientedSeg {
    seg: Segment;
    /** true = 沿该段原生反方向遍历 */
    flip: boolean;
    /** 该段在链上的全局 q 起点 */
    offset: number;
}
export declare class Chain {
    readonly segs: OrientedSeg[];
    readonly length: number;
    constructor(list: Array<{
        seg: Segment;
        flip: boolean;
    }>);
    /** 全局 q → 运动学 + 所在段。q 会被夹取到 [0, length](试积可略越界,事件负责精确切分)。 */
    kinematics(q: number): Kinem & {
        index: number;
        localS: number;
    };
    /** 内部接缝的全局 q(升序) */
    joints(): number[];
    /** 两端点位置 [起点, 终点] */
    ends(): [Vec2, Vec2];
}
/**
 * 从结构集合中构建包含 startId 的链。
 * 邻接 = 两端点距离 < tol;分叉(一个端点接两段以上)抛出中文错误。
 * 返回链与被链使用的结构 id 集合。
 */
export declare function buildChain(all: Segment[], startId: string, tol?: number): {
    chain: Chain;
    used: Set<string>;
};
//# sourceMappingURL=chain.d.ts.map