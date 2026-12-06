import { describe, expect, it } from 'vitest';
import { buildChain } from '../chain';
import { makeArc, makeLine } from '../segments';

// 湖州题上半截:直轨 AB + 半圆管道 BCD + 直轨 DE
const AB = makeLine('AB', [0, 0], [1, 0], 0);
const BCD = makeArc('BCD', [1.4, 0], 0.4, Math.PI, 0, 0, 'pipe');
const DE = makeLine('DE', [1.8, 0], [2.8, 0], 0.4);

describe('轨道链', () => {
  it('端点邻接串链:长度 = 各段弧长之和', () => {
    const { chain, used } = buildChain([AB, BCD, DE], 'AB');
    expect(chain.length).toBeCloseTo(1 + 0.4 * Math.PI + 1, 12);
    expect(used.size).toBe(3);
    expect(chain.joints()).toHaveLength(2);
    expect(chain.joints()[0]).toBeCloseTo(1, 12);
  });

  it('接缝处位置连续(平滑连接)', () => {
    const { chain } = buildChain([AB, BCD, DE], 'AB');
    for (const jq of chain.joints()) {
      const a = chain.kinematics(jq - 1e-9).pos;
      const b = chain.kinematics(jq + 1e-9).pos;
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-6);
    }
  });

  it('反向接入的段自动翻转,切向在接缝处连续', () => {
    // C 的原生方向是 [2,0]→[1,0](向左),接在 AB 右端时应当翻转
    const C = makeLine('C', [2, 0], [1, 0], 0);
    const { chain } = buildChain([AB, C], 'AB');
    expect(chain.length).toBeCloseTo(2, 12);
    const before = chain.kinematics(1 - 1e-9).tangent;
    const after = chain.kinematics(1 + 1e-9).tangent;
    expect(before[0]).toBeCloseTo(1, 9);
    expect(after[0]).toBeCloseTo(1, 9); // 翻转后切向仍朝 +x
  });

  it('从中间段建链:向前向后两个方向都能延伸', () => {
    const { chain } = buildChain([AB, BCD, DE], 'BCD');
    expect(chain.length).toBeCloseTo(1 + 0.4 * Math.PI + 1, 12);
    const [pStart, pEnd] = chain.ends();
    expect(pStart[0]).toBeCloseTo(0, 9);
    expect(pEnd[0]).toBeCloseTo(2.8, 9);
  });

  it('管道顶点位于链上正确位置(运动学校验)', () => {
    const { chain } = buildChain([AB, BCD, DE], 'AB');
    // 顶点全局 q = 1(AB)+ 四分之一圆弧
    const qTop = 1 + (0.4 * Math.PI) / 2;
    const k = chain.kinematics(qTop);
    expect(k.pos[0]).toBeCloseTo(1.4, 9);
    expect(k.pos[1]).toBeCloseTo(0.4, 9);
    expect(k.normal[1]).toBeCloseTo(-1, 9); // 法向指向圆心(向下)
  });

  it('分叉报错', () => {
    const E1 = makeLine('E1', [1, 0], [2, 1], 0);
    const E2 = makeLine('E2', [1, 0], [2, -1], 0);
    expect(() => buildChain([AB, E1, E2], 'AB')).toThrow(/分叉/);
  });
});
