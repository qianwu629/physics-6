import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { validateDSL } from '../dsl';
import { makeField } from '../fields';
import { simulate } from '../simulate';

/**
 * 场系统基准(调研报告 §3.4 P0:类平抛 / B 圆周 / 速度选择器 / 组合场拼接 / 边界穿越)。
 * 全部对照解析解;能量残差标准按设计文档 §8(守恒场景 < 1e-6 × 初能)。
 */

describe('场模型单元', () => {
  it('矩形有向距离:区内为正、区外为负;对角自动归一化', () => {
    const f = makeField({
      type: 'field',
      id: 'R',
      kind: 'E',
      region: { shape: 'rect', x0: 2, y0: 1, x1: 0, y1: -1 }, // 对角乱序
      E: [1, 0],
    });
    expect(f.region).toEqual({ shape: 'rect', x0: 0, y0: -1, x1: 2, y1: 1 });
    expect(f.signedDist([1, 0])).toBeGreaterThan(0);
    expect(f.signedDist([3, 0])).toBeLessThan(0);
    expect(f.signedDist([1, 2])).toBeLessThan(0);
    expect(f.contains([0, 0])).toBe(true); // 边界算区内
  });

  it('圆形有向距离:r − |p − c|', () => {
    const f = makeField({ type: 'field', id: 'C', kind: 'B', region: { shape: 'circle', center: [1, 1], r: 2 }, B: 1 });
    expect(f.signedDist([1, 1])).toBeCloseTo(2, 12);
    expect(f.signedDist([1, 3])).toBeCloseTo(0, 12);
    expect(f.signedDist([1, 4])).toBeCloseTo(-1, 12);
  });

  it('E 场加速度 = qE/m(区外为零);功率 = qE·v', () => {
    const f = makeField({ type: 'field', id: 'E', kind: 'E', region: { shape: 'rect', x0: 0, y0: 0, x1: 1, y1: 1 }, E: [2, -3] });
    expect(f.accel([0.5, 0.5], [0, 0], 4, 2)).toEqual([4, -6]);
    expect(f.accel([2, 0.5], [0, 0], 4, 2)).toEqual([0, 0]);
    expect(f.accel([0.5, 0.5], [0, 0], 0, 2)).toEqual([0, 0]); // 中性粒子
    expect(f.power([0.5, 0.5], [1, 2], 4)).toBeCloseTo(4 * (2 - 6), 12);
    expect(f.power([2, 0.5], [1, 2], 4)).toBe(0);
  });

  it('B 场加速度 = qB[v_y, −v_x]/m(右手定则),恒不做功', () => {
    const f = makeField({ type: 'field', id: 'B', kind: 'B', region: { shape: 'rect', x0: 0, y0: 0, x1: 1, y1: 1 }, B: 2 });
    // q>0 向 +x 运动、B 向外 → 力向 −y
    expect(f.accel([0.5, 0.5], [1, 0], 1, 1)).toEqual([0, -2]);
    // q<0 反向
    const aNeg = f.accel([0.5, 0.5], [1, 0], -1, 1);
    expect(aNeg[0]).toBeCloseTo(0, 12);
    expect(aNeg[1]).toBeCloseTo(2, 12);
    expect(f.power([0.5, 0.5], [1, 1], 1)).toBe(0);
  });
});

describe('场 DSL 校验', () => {
  const base = {
    objects: [{ id: 'p', m: 1, q: 1 }],
    structures: [],
    init: [{ obj: 'p', at: [0, 0], vel: [1, 0] }],
  };

  it('接受合法场场景(空结构 + 自由初始化)', () => {
    const dsl = validateDSL({
      ...base,
      fields: [{ type: 'field', id: 'E1', kind: 'E', region: { shape: 'rect', x0: 0, y0: 0, x1: 1, y1: 1 }, E: [1, 0] }],
    });
    expect(dsl.fields).toHaveLength(1);
    expect(dsl.objects[0].q).toBe(1);
  });

  it('缺 E / 缺 B / 坏区域 / 退化矩形 / 重复 id 均中文报错', () => {
    expect(() =>
      validateDSL({ ...base, fields: [{ type: 'field', id: 'E1', kind: 'E', region: { shape: 'rect', x0: 0, y0: 0, x1: 1, y1: 1 } }] }),
    ).toThrow(/fields\[0\]\.E/);
    expect(() =>
      validateDSL({ ...base, fields: [{ type: 'field', id: 'B1', kind: 'B', region: { shape: 'rect', x0: 0, y0: 0, x1: 1, y1: 1 } }] }),
    ).toThrow(/fields\[0\]\.B/);
    expect(() =>
      validateDSL({ ...base, fields: [{ type: 'field', id: 'X', kind: 'E', region: { shape: '三角' }, E: [1, 0] }] }),
    ).toThrow(/region\.shape/);
    expect(() =>
      validateDSL({ ...base, fields: [{ type: 'field', id: 'X', kind: 'E', region: { shape: 'rect', x0: 0, y0: 0, x1: 0, y1: 1 }, E: [1, 0] }] }),
    ).toThrow(/退化/);
    expect(() =>
      validateDSL({
        ...base,
        fields: [
          { type: 'field', id: 'A', kind: 'E', region: { shape: 'rect', x0: 0, y0: 0, x1: 1, y1: 1 }, E: [1, 0] },
          { type: 'field', id: 'A', kind: 'B', region: { shape: 'circle', center: [0, 0], r: 1 }, B: 1 },
        ],
      }),
    ).toThrow(/重复的场区 id/);
  });

  it('初始化两种写法不能混用;自由初始化暂不支持板块耦合', () => {
    expect(() =>
      validateDSL({
        objects: [{ id: 'p', m: 1 }],
        structures: [{ type: 'track', id: 'T', from: [0, 0], to: [1, 0] }],
        init: [{ obj: 'p', at: [0, 0], vel: [1, 0], on: 'T', s: 0, v: 1 }],
      }),
    ).toThrow(/不能混用/);
    expect(() =>
      compileScene({
        objects: [
          { id: 'p', m: 1 },
          { id: 'bd', m: 1 },
        ],
        structures: [],
        couplings: [{ type: 'stack', top: 'p', bottom: 'bd', mu: 0.1, ground: { mu: 0.1 }, boardLength: 1, boardAt: [0, 0] }],
        init: [{ obj: 'p', at: [0, 1], vel: [1, 0] }],
      }),
    ).toThrow(/暂不支持板块耦合/);
  });
});

describe('场基准:带电粒子在场中运动', () => {
  it('类平抛:v₀⊥E,偏转 y = ½(qE/m)t²,出区后匀速直线;ΔKE = 电场做功', () => {
    // E=(0,2),m=q=1,a=2;从 (0.2,−1) 以 (3,0) 出发,x=4 处出区
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
        structures: [],
        fields: [{ type: 'field', id: 'E1', kind: 'E', region: { shape: 'rect', x0: 0, y0: -2, x1: 4, y1: 2 }, E: [0, 2] }],
        init: [{ obj: 'p', at: [0.2, -1], vel: [3, 0] }],
      },
      { tMax: 5 },
    );
    expect(r.outcome).toBe('timeout'); // 出区后无重力,匀速直线不再落地
    const exit = r.records['rec:field:E1'];
    expect(exit).toBeDefined();
    expect(exit).toHaveLength(6);
    const [t, x, y, vx, vy, entering] = exit;
    const tA = 3.8 / 3;
    expect(entering).toBe(0); // 离开场区
    expect(Math.abs(t - tA)).toBeLessThan(1e-6);
    expect(x).toBeCloseTo(4, 6);
    expect(Math.abs(y - (tA * tA - 1))).toBeLessThan(1e-6);
    expect(vx).toBeCloseTo(3, 9);
    expect(Math.abs(vy - 2 * tA)).toBeLessThan(1e-6);
    // 能量账:ΔKE = WF = qE·Δy = 2·(y+1),总账残差
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-9);
    expect(r.energy.terms['world:fieldWork']).toBeCloseTo(-(r.energy.terms['world:kinetic'] - 4.5), 9);
  });

  it('B 圆周:T = 2πm/(qB) 整周期回到原点,速率不变;能量残差 < 1e-9', () => {
    const mk = (tMax: number) =>
      simulate(
        {
          env: { ground: -100 },
          objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
          structures: [],
          fields: [{ type: 'field', id: 'B1', kind: 'B', region: { shape: 'circle', center: [0, 0], r: 10 }, B: 2 }],
          init: [{ obj: 'p', at: [1, 0], vel: [0, 3] }],
        },
        { tMax },
      );
    // ω = 2,r = 1.5,圆心 (2.5, 0);T/4 = π/4 时应在 (2.5, 1.5)
    const quarter = mk(Math.PI / 4);
    expect(quarter.finalPos[0]).toBeCloseTo(2.5, 3);
    expect(quarter.finalPos[1]).toBeCloseTo(1.5, 3);
    // 整周期 T = π 回到 (1, 0),速率仍为 3
    const full = mk(Math.PI);
    expect(Math.hypot(full.finalPos[0] - 1, full.finalPos[1])).toBeLessThan(1e-4);
    expect(full.finalSpeed).toBeCloseTo(3, 8);
    expect(Math.abs(full.energy.relResidual)).toBeLessThan(1e-9);
    expect(full.records['rec:field:B1']).toBeUndefined(); // 轨道在场区内,无边界穿越
  });

  it('速度选择器:v = E/B 时匀速直线穿过正交 E/B 区', () => {
    // E=(0,−2),B=1(向外),q=1:v = −2 x̂ 时 qE + qv×B = 0
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
        structures: [],
        fields: [
          { type: 'field', id: 'E', kind: 'E', region: { shape: 'rect', x0: -5, y0: -2, x1: 5, y1: 2 }, E: [0, -2] },
          { type: 'field', id: 'B', kind: 'B', region: { shape: 'rect', x0: -5, y0: -2, x1: 5, y1: 2 }, B: 1 },
        ],
        init: [{ obj: 'p', at: [4, 0], vel: [-2, 0] }],
      },
      { tMax: 3 },
    );
    // 3 s 内直行到 (−2, 0),横向零偏移
    expect(r.finalPos[0]).toBeCloseTo(-2, 9);
    expect(Math.abs(r.finalPos[1])).toBeLessThan(1e-12);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-12);
  });

  it('组合场拼接:E 区加速 → B 区圆周,边界同时事件,速率在 B 区不变', () => {
    // E 区 x∈[0,1] 场强 (1,0);B 区 x∈[1,5] B=0.5。从 (0.2,0) 以 (0.5,0) 出发
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
        structures: [],
        fields: [
          { type: 'field', id: 'Ea', kind: 'E', region: { shape: 'rect', x0: 0, y0: -2, x1: 1, y1: 2 }, E: [1, 0] },
          { type: 'field', id: 'Bb', kind: 'B', region: { shape: 'rect', x0: 1, y0: -3, x1: 5, y1: 3 }, B: 0.5 },
        ],
        init: [{ obj: 'p', at: [0.2, 0], vel: [0.5, 0] }],
      },
      { tMax: 8 },
    );
    // 出 E 区:v1² = v0² + 2(qE/m)Δx = 0.25 + 1.6 = 1.85(能量视角即 WF = 0.8)
    const eExit = r.records['rec:field:Ea'];
    expect(eExit).toHaveLength(6);
    expect(eExit[1]).toBeCloseTo(1, 6);
    expect(eExit[3] * eExit[3]).toBeCloseTo(1.85, 6);
    expect(eExit[5]).toBe(0);
    // 进 B 区(与出 E 区同一位置,同时事件各有记录)
    const bCross = r.records['rec:field:Bb'];
    expect(bCross).toHaveLength(12);
    expect(bCross[5]).toBe(1); // 进入
    expect(Math.abs(bCross[0] - eExit[0])).toBeLessThan(1e-6);
    // B 区从底边 y=−3 离开,速率仍为 √1.85(洛伦兹力不做功)
    expect(bCross[11]).toBe(0);
    expect(bCross[8]).toBeCloseTo(-3, 6);
    expect(Math.hypot(bCross[9], bCross[10])).toBeCloseTo(Math.sqrt(1.85), 8);
    // 能量总账:KE 增量 = WF = 0.8
    expect(r.energy.terms['world:kinetic']).toBeCloseTo(0.125 + 0.8, 8);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('重力开关:gravity:false 匀速直线;gravity:true 平抛落地', () => {
    const noG = simulate(
      {
        env: { g: 10 },
        objects: [{ id: 'p', m: 1, gravity: false }],
        structures: [],
        init: [{ obj: 'p', at: [0, 10], vel: [1, 0] }],
      },
      { tMax: 1 },
    );
    expect(noG.finalMode).toBe('flight');
    expect(noG.finalPos[0]).toBeCloseTo(1, 12);
    expect(noG.finalPos[1]).toBeCloseTo(10, 12);

    const withG = simulate(
      {
        env: { g: 10 },
        objects: [{ id: 'p', m: 1 }],
        structures: [],
        init: [{ obj: 'p', at: [0, 10], vel: [1, 0] }],
      },
      { tMax: 5 },
    );
    expect(withG.outcome).toBe('done');
    const land = withG.records['rec:land'];
    expect(land).toBeDefined();
    expect(land[1]).toBeCloseTo(Math.SQRT2, 5); // x = v₀·√(2h/g) = √2
  });

  it('自适应步长:ω = |qB|/m 过大时收紧 H 使 ωH = 1e-3', () => {
    const { scene } = compileScene({
      env: { ground: -100 },
      objects: [{ id: 'p', m: 1, q: 1, gravity: false }],
      structures: [],
      fields: [{ type: 'field', id: 'B', kind: 'B', region: { shape: 'circle', center: [0, 0], r: 10 }, B: 1e4 }],
      init: [{ obj: 'p', at: [1, 0], vel: [0, 3] }],
    });
    expect(scene.H).toBeCloseTo(1e-7, 12);
  });
});
