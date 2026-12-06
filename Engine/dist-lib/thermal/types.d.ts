/**
 * 理想气体与热力学过程(调研报告 §3.6 P2)公共类型。
 * 独立于力学引擎:纯状态计算,不进 Engine 混合动力循环。
 *
 * 符号约定(热力学第一定律):Q 吸热为正,W 气体对外做功为正,ΔU = Q − W。
 * R = 8.314 J/(mol·K)(见 process.ts)。
 */
/** 气体状态(P 帕 / V 立方米 / T 开尔文) */
export interface ThermalState {
    P: number;
    V: number;
    T: number;
}
export type ThermalProcessKind = 'isothermal' | 'isobaric' | 'isochoric' | 'adiabatic';
/** 单过程求解结果 */
export interface ThermalStep {
    kind: ThermalProcessKind;
    from: ThermalState;
    to: ThermalState;
    /** 气体对外做功 (J) */
    W: number;
    /** 吸热 (J) */
    Q: number;
    /** 内能增量 (J) */
    dU: number;
    /** P-V 图采样折线 [P, V](等温/绝热曲线 64 点,直线过程 2 点) */
    path: [number, number][];
}
export interface ThermalResult {
    /** 初态 + 每过程末态 */
    states: ThermalState[];
    steps: ThermalStep[];
    totals: {
        W: number;
        Q: number;
        dU: number;
    };
}
//# sourceMappingURL=types.d.ts.map