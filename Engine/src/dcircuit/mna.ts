/**
 * 直流电路 MNA 求解器(设计文档 §7.3 迷你 MNA;调研报告 §3.7 P2)。
 *
 * 改进节点分析:未知量 = 非地节点电压 V_i + 零阻支路电流 I_k
 * (理想电源/电流表/闭合电键)。含内阻电源:电动势支路 + 内阻进 D 矩阵
 * (V_t − V_f + r·I = emf,电流正方向 = 支路内 from→to,放电为正)。
 * 理想电压表不进矩阵(∞ 内阻),只做节点电压差测量。
 *
 * 规模 ≤ 高中题量级(节点 ≤ 10),复用引擎 solver.ts 的高斯消元,纯函数确定性。
 */
import type { CircuitBranchDSL, CircuitDSL } from '../engine/dsl';
import { solveLinear } from '../engine/solver';

export interface CircuitSolution {
  /** 节点电压 (V),含 gnd = 0 */
  nodeV: Record<string, number>;
  /** 支路电流 (A),正方向 = from→to;电压表与开路电键为 0 */
  branchI: Record<string, number>;
  /** 功率 (W):电阻 = I²R(耗散);电源 = emf·I(输出,放电为正);其余 0 */
  powers: Record<string, number>;
  /** 电源内阻耗热 I²r(仅 r > 0 的源) */
  sourceHeat: Record<string, number>;
  /** 电表读数:电流表 = 支路电流;电压表 = V_from − V_to */
  measures: Record<string, number>;
}

/** 零阻支路(进 MNA 额外电流未知量):电源 / 电流表 / 闭合电键 */
function isZeroBranch(b: CircuitBranchDSL): boolean {
  return (
    b.kind === 'source' ||
    (b.kind === 'meter' && b.ideal === 'ammeter') ||
    (b.kind === 'switch' && b.closed)
  );
}

export function solveCircuit(dsl: CircuitDSL): CircuitSolution {
  // ---- 节点编号(gnd 为参考地,不进未知量) ----
  const nodes: string[] = [];
  const nodeSet = new Set<string>();
  for (const b of dsl.branches) {
    for (const nd of [b.from, b.to]) {
      if (nd !== 'gnd' && !nodeSet.has(nd)) {
        nodeSet.add(nd);
        nodes.push(nd);
      }
    }
  }
  const nodeIdx = new Map(nodes.map((n, i) => [n, i] as const));
  const N = nodes.length;
  if (N === 0) throw new Error('电路求解失败:除 gnd 外没有节点');

  const zeroBranches = dsl.branches.filter(isZeroBranch);
  const K = zeroBranches.length;
  const zeroIdx = new Map(zeroBranches.map((b, i) => [b.id, i] as const));
  const size = N + K;
  const A: number[][] = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const rhs = new Array<number>(size).fill(0);

  // ---- 电阻 stamp:KCL 行(G 矩阵) ----
  for (const b of dsl.branches) {
    if (b.kind !== 'R') continue;
    const G = 1 / b.R;
    const f = nodeIdx.get(b.from);
    const t = nodeIdx.get(b.to);
    if (f !== undefined) {
      A[f][f] += G;
      if (t !== undefined) A[f][t] -= G;
    }
    if (t !== undefined) {
      A[t][t] += G;
      if (f !== undefined) A[t][f] -= G;
    }
  }
  // ---- 零阻支路 stamp:KCL 的 B 块 + 支路约束行(−V_f + V_t + r·I = emf) ----
  zeroBranches.forEach((b, k) => {
    const f = nodeIdx.get(b.from);
    const t = nodeIdx.get(b.to);
    const row = N + k;
    if (f !== undefined) {
      A[f][row] += 1; // KCL:I_k 离开 f
      A[row][f] -= 1;
    }
    if (t !== undefined) {
      A[t][row] -= 1; // I_k 进入 t
      A[row][t] += 1;
    }
    if (b.kind === 'source') {
      A[row][row] += b.r;
      rhs[row] = b.emf;
    }
    // 电流表 / 闭合电键:V_t − V_f = 0,rhs 已为 0
  });

  // ---- 悬空节点预检(只接电压表/开路电键的节点 KCL 行全零) ----
  for (const [name, i] of nodeIdx) {
    if (A[i].every((v) => v === 0)) {
      throw new Error(`电路求解失败:节点「${name}」无直流通路(只接了电压表或开路电键)`);
    }
  }
  let x: number[];
  try {
    x = solveLinear(A, rhs);
  } catch {
    throw new Error('电路求解失败:电路奇异(存在纯电压源环或矛盾约束)');
  }

  // ---- 读出 ----
  const nodeV: Record<string, number> = { gnd: 0 };
  nodes.forEach((n, i) => {
    nodeV[n] = x[i];
  });
  const branchI: Record<string, number> = {};
  const powers: Record<string, number> = {};
  const sourceHeat: Record<string, number> = {};
  const measures: Record<string, number> = {};
  for (const b of dsl.branches) {
    if (b.kind === 'R') {
      const I = (nodeV[b.from] - nodeV[b.to]) / b.R;
      branchI[b.id] = I;
      powers[b.id] = I * I * b.R;
    } else if (b.kind === 'source') {
      const I = x[N + zeroIdx.get(b.id)!];
      branchI[b.id] = I;
      powers[b.id] = b.emf * I;
      if (b.r > 0) sourceHeat[b.id] = I * I * b.r;
    } else if (b.kind === 'meter') {
      if (b.ideal === 'ammeter') {
        const I = x[N + zeroIdx.get(b.id)!];
        branchI[b.id] = I;
        measures[b.id] = I;
      } else {
        branchI[b.id] = 0;
        measures[b.id] = nodeV[b.from] - nodeV[b.to];
      }
      powers[b.id] = 0;
    } else {
      // switch
      branchI[b.id] = b.closed ? x[N + zeroIdx.get(b.id)!] : 0;
      powers[b.id] = 0;
    }
  }
  return { nodeV, branchI, powers, sourceHeat, measures };
}
