import { describe, expect, it } from 'vitest';
import { compileScene } from '../compile';
import { Engine } from '../engine';
import { simulate } from '../simulate';
import type { BasicSimState } from '../types';
import { expectStatesIdentical } from './helpers';

/**
 * 弹簧与简谐运动基准(调研报告 §3.2 P0):全部对照解析解。
 * rec:springExtremum:<id> = [t, stretch, v_rel] 三元组展开;
 * 极值点即最大压缩/伸长(类碰撞「最短时共速」考点)。
 */

/** 推进到精确时刻(末步取部分步长,消除整步过冲) */
function stepTo(engine: Engine<BasicSimState>, t: number): void {
  while (engine.simTime < t - 1e-12) {
    engine.step(Math.min(engine.H, t - engine.simTime));
  }
}

/** 展开极值记录为 {t, stretch, vRel} 数组 */
function extrema(rec: number[]): Array<{ t: number; stretch: number; vRel: number }> {
  const out: Array<{ t: number; stretch: number; vRel: number }> = [];
  for (let i = 0; i + 2 < rec.length; i += 3) {
    out.push({ t: rec[i], stretch: rec[i + 1], vRel: rec[i + 2] });
  }
  return out;
}

describe('弹簧与简谐运动(P0)', () => {
  it('水平弹簧振子:T = 1 s,A = 0.5,vmax = π;一整周期回到释放点', () => {
    // m = 1,k = 4π² → ω = 2π,T = 1;[0.5, 0] 静止释放(anchor [0,0],L0 = 0)
    const { scene } = compileScene({
      env: { ground: -100 },
      objects: [{ id: 'm', m: 1, gravity: false }],
      structures: [],
      springs: [{ id: 'sp', a: 'm', anchor: [0, 0], k: 4 * Math.PI ** 2, L0: 0 }],
      init: [{ obj: 'm', at: [0.5, 0], vel: [0, 0] }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 0.75); // 过平衡点:v = −vmax = −Aω = −π
    const v = engine.state.objects.get('m')!.vel;
    expect(Math.hypot(v[0], v[1])).toBeCloseTo(Math.PI, 3);
    stepTo(engine, 1); // 一整周期回到 (0.5, 0)
    const p = engine.state.objects.get('m')!.pos;
    expect(Math.abs(p[0] - 0.5)).toBeLessThan(1e-4);
    expect(Math.abs(p[1])).toBeLessThan(1e-12);
    stepTo(engine, 2.05);
    const rec = extrema(engine.state.extra.get('rec:springExtremum:sp')!);
    // L0 = 0 穿过锚点:len = |x| 的极大在 x = ±A 处每周期出现两次(间隔 T/2),
    // 穿过锚点(len = 0)是合法极小记录;按振幅阈值取极大,周期 = 2×相邻极大间隔
    const maxS = Math.max(...rec.map((e) => e.stretch));
    const ext = rec.filter((e) => e.stretch > 0.5 * maxS);
    expect(ext.length).toBeGreaterThanOrEqual(2);
    expect(Math.abs(2 * (ext[1].t - ext[0].t) - 1)).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('竖直弹簧:平衡点下移 mg/k,最低点 = 原长下方 2mg/k(y = −1)', () => {
    // anchor [0, 2],L0 = 1,k = 10,m = 1,g = 10;从 [0, 1](原长处)静止释放
    const { scene } = compileScene({
      env: { g: 10, ground: -100 },
      objects: [{ id: 'm', m: 1 }],
      structures: [],
      springs: [{ id: 'sp', a: 'm', anchor: [0, 2], k: 10, L0: 1 }],
      init: [{ obj: 'm', at: [0, 1], vel: [0, 0] }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 2.5); // T = 2π/√10 ≈ 1.987 s,覆盖最低点(t = T/2 ≈ 0.9935)
    const rec = extrema(engine.state.extra.get('rec:springExtremum:sp')!);
    const lowest = rec.reduce((a, b) => (b.stretch > a.stretch ? b : a));
    // 最低点:stretch = 2mg/k = 2 ↔ y = anchor_y − (L0 + stretch) = 2 − 3 = −1
    expect(Math.abs(lowest.stretch - 2)).toBeLessThan(2e-3);
    expect(Math.abs(lowest.vRel)).toBeLessThan(1e-6); // 极值点共速(相对速度过零)
    expect(Math.abs(2 - (1 + lowest.stretch) - -1)).toBeLessThan(2e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('弹簧类碰撞(pushOnly):最大压缩 0.5 m 时共速,分离后末速 = 弹性碰撞公式', () => {
    // a [0,0] v = 2 撞静止 b [2,0];k = 8,L0 = 2,m 均 1:初始即原长,接触即压缩,
    // 等效 e = 1 一维碰撞。相对运动 ω = √(k/μ) = 4,压缩量 A_rel = v₀/ω = 0.5
    const r = simulate(
      {
        env: { ground: -100 },
        objects: [
          { id: 'a', m: 1, gravity: false },
          { id: 'b', m: 1, gravity: false },
        ],
        structures: [],
        springs: [{ id: 'sp1', a: 'a', b: 'b', k: 8, L0: 2, oneWay: 'pushOnly' }],
        init: [
          { obj: 'a', at: [0, 0], vel: [2, 0] },
          { obj: 'b', at: [2, 0], vel: [0, 0] },
        ],
      },
      { tMax: 3 },
    );
    const rec = extrema(r.records['rec:springExtremum:sp1']!);
    expect(rec.length).toBe(1); // 全程唯一极值 = 最大压缩点(t* = π/8)
    expect(Math.abs(rec[0].stretch - -0.5)).toBeLessThan(5e-4);
    expect(Math.abs(rec[0].vRel)).toBeLessThan(1e-6); // 共速 v = m₁v₁/(m₁+m₂) = 1 的判据
    // 弹簧恢复原长(t = π/4)后分离,末速 = 等质量弹性碰撞:v₁' = 0,v₂' = 2
    expect(r.objects['a'].speed).toBeCloseTo(0, 6);
    expect(r.objects['b'].speed).toBeCloseTo(2, 9);
    // 解析位置:x_a 静止于 π/4;x_b(3) = (2 + π/4) + 2·(3 − π/4) = 8 − π/4
    expect(r.objects['a'].pos[0]).toBeCloseTo(Math.PI / 4, 6);
    expect(r.objects['b'].pos[0]).toBeCloseTo(8 - Math.PI / 4, 6);
    expect(Math.abs(r.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('链上弹簧振子:光滑水平轨上关于 s = 2 的简谐振动,T = 1 s', () => {
    // 轨 [0,0]→[4,0],滑块 m = 1;anchor [0,0],k = 4π²,L0 = 2(平衡 s = 2);
    // 从 s = 2.5 静止释放(振幅 0.5;平衡位置释放不动,无考点意义)
    const { scene } = compileScene({
      env: { g: 10 },
      objects: [{ id: 'm', m: 1 }],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [4, 0], mu: 0 }],
      springs: [{ id: 'sp', a: 'm', anchor: [0, 0], k: 4 * Math.PI ** 2, L0: 2 }],
      init: [{ obj: 'm', on: 'T', s: 2.5, v: 0 }],
    });
    const engine = new Engine(scene);
    stepTo(engine, 1); // 一整周期回到 s = 2.5
    const b = engine.state.objects.get('m')!;
    expect(Math.abs(b.s! - 2.5)).toBeLessThan(1e-4);
    expect(Math.abs(b.v!)).toBeLessThan(1e-4);
    stepTo(engine, 2.05);
    const rec = extrema(engine.state.extra.get('rec:springExtremum:sp')!);
    const ext = rec.filter((e) => e.stretch > 0); // 最大伸长:t = 1, 2
    expect(ext.length).toBeGreaterThanOrEqual(2);
    expect(Math.abs(ext[1].t - ext[0].t - 1)).toBeLessThan(1e-3);
    expect(Math.abs(engine.energy.relResidual)).toBeLessThan(1e-9);
  });

  it('确定性:弹簧类碰撞场景两次运行逐位一致', () => {
    const mk = () =>
      compileScene({
        env: { ground: -100 },
        objects: [
          { id: 'a', m: 1, gravity: false },
          { id: 'b', m: 1, gravity: false },
        ],
        structures: [],
        springs: [{ id: 'sp1', a: 'a', b: 'b', k: 8, L0: 2, oneWay: 'pushOnly' }],
        init: [
          { obj: 'a', at: [0, 0], vel: [2, 0] },
          { obj: 'b', at: [2, 0], vel: [0, 0] },
        ],
      }).scene;
    const runOnce = (): BasicSimState => {
      const e = new Engine(mk());
      for (let i = 0; i < 5000; i++) e.step(e.H); // 1 s:覆盖极值记录与折点吸附
      return e.state;
    };
    expectStatesIdentical(runOnce(), runOnce());
  });
});
