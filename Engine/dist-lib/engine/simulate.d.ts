/**
 * 一键求解:DSL 进,结构化结果出(库级便捷 API)。
 *
 * 用法:
 *   const result = simulate(huzhouDSL, { tMax: 12 });
 *   result.events.stop        // 停点 { t, q, x, y }
 *   result.energy.relResidual // 能量守恒残差
 *
 * 多物体:推进至全部运动物体到达终态(done/stick,未启动的木板 idle 视为终态),
 * 或到达 tMax(outcome='timeout')。finalMode/finalPos/finalSpeed 指首个运动物体
 * (sliderId);各物体终态见 objects 表。
 */
export interface SimEvent {
    /** 事件发生时刻 (s) */
    t: number;
    /** 事件数据(含义随 kind,见 records 注释) */
    values: number[];
}
export interface ObjectFinal {
    mode: string;
    pos: [number, number];
    speed: number;
}
export interface SimResult {
    /** 首个运动物体终态体制:stick / done / 或 tMax 时的当前体制 */
    finalMode: string;
    /** 首个运动物体终态位置 [x, y] */
    finalPos: [number, number];
    /** 首个运动物体终态速度 (m/s) */
    finalSpeed: number;
    /** 各物体终态(含木板) */
    objects: Record<string, ObjectFinal>;
    /** 实际模拟时长 (s) */
    simTime: number;
    /** 能量账终态:各条目(带 world: 前缀)、total、relResidual */
    energy: {
        terms: Record<string, number>;
        total: number;
        initialTotal: number;
        relResidual: number;
    };
    /** 全部事件记录,键为 rec:*,值为按序展开的时间+数据 */
    records: Record<string, number[]>;
    /** 终止原因:done(全部到终点)/ stick(全部停住)/ timeout(达到 tMax 仍在动) */
    outcome: 'done' | 'stick' | 'timeout';
}
export interface SimulateOptions {
    /** 最大模拟时长 (s),默认 30 */
    tMax?: number;
    /** 定步长 (s),默认 2e-4 */
    H?: number;
}
/** 编译并运行场景,直到全部运动物体终止(done/stick)或到达 tMax */
export declare function simulate(dsl: unknown, opts?: SimulateOptions): SimResult;
//# sourceMappingURL=simulate.d.ts.map