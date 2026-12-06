/**
 * 统一线性求解器(设计文档 §7.4):稠密高斯消元(Gauss-Jordan,部分主元)。
 *
 * 用途:轻绳/滑轮等多体约束的每步小品线性组(规模 ≤ 10),在 rhs 求值内装配求解,
 * 零内核改动。纯函数、确定性:固定循环顺序、固定主元规则,无随机无平台相关路径。
 */

/**
 * 解 Ax = b。返回新数组 x;入参 A、b 不被修改。
 * 奇异(主元为 0)或形状不合法时抛中文错误。
 */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = A.length;
  if (n === 0) throw new Error('线性求解失败:矩阵不能为空');
  if (b.length !== n) throw new Error(`线性求解失败:右端向量长度 ${b.length} 与矩阵阶 ${n} 不一致`);
  // 增广拷贝(入参只读)
  const M = A.map((row, i) => {
    if (row.length !== n) throw new Error(`线性求解失败:矩阵第 ${i} 行长度 ${row.length} 与阶 ${n} 不一致(须为方阵)`);
    return [...row, b[i]];
  });

  // Gauss-Jordan 消元(部分主元):固定循环顺序,确定性
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (M[piv][col] === 0) throw new Error(`线性求解失败:矩阵奇异(第 ${col} 列主元为 0)`);
    if (piv !== col) {
      const tmp = M[col];
      M[col] = M[piv];
      M[piv] = tmp;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col] / M[col][col];
      if (factor === 0) continue;
      M[r][col] = 0;
      for (let c = col + 1; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  const x = new Array<number>(n);
  for (let i = 0; i < n; i++) x[i] = M[i][n] / M[i][i];
  return x;
}
