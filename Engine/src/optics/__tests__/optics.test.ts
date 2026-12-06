import { describe, expect, it } from 'vitest';
import { compileScene } from '../../engine/compile';
import { Engine, simulate, validateDSL } from '../../engine/index';
import { C0, traceOptics } from '../index';
import type { Medium } from '../types';

/**
 * 几何光学基准(调研报告 §3.5 P1):折射定律/全反射/光程/光路可逆,全部解析对照。
 * 方向角约定:0 = +x,逆时针为正;入射/折射角为与法向的夹角(弧度)。
 */

/** 平行砖场景(测试 1/2 共用):x∈[0,2],y∈[−3,3],n = 1.5 */
const GLASS: Medium[] = [{ id: 'glass', region: { shape: 'rect', x0: 0, y0: -3, x1: 2, y1: 3 }, n: 1.5 }];

describe('几何光学(P1)', () => {
  it('折射定律:空气→n=1.5 入射 60°,平行砖出射平行入射', () => {
    const [r] = traceOptics({ media: GLASS, rays: [{ from: [-1, -1], angle: Math.PI / 3 }] });
    expect(r.events.length).toBe(2);
    const [e1, e2] = r.events;
    // 入射点 (0, √3−1);sin r = sin60°/1.5
    expect(e1.point[0]).toBeCloseTo(0, 12);
    expect(e1.point[1]).toBeCloseTo(Math.sqrt(3) - 1, 12);
    expect(e1.kind).toBe('refract');
    expect(e1.n1).toBe(1);
    expect(e1.n2).toBe(1.5);
    expect(e1.angleIn).toBeCloseTo(Math.PI / 3, 12);
    const rAngle = Math.asin(Math.sin(Math.PI / 3) / 1.5);
    expect(e1.angleOut).toBeCloseTo(rAngle, 12);
    // 第二界面(右面 x = 2):入射角 = r,出射回 60°
    expect(e2.point[0]).toBeCloseTo(2, 12);
    expect(e2.point[1]).toBeCloseTo(Math.sqrt(3) - 1 + 2 * Math.tan(rAngle), 12);
    expect(e2.kind).toBe('refract');
    expect(e2.angleIn).toBeCloseTo(rAngle, 12);
    expect(e2.angleOut).toBeCloseTo(Math.PI / 3, 12);
    // 出射方向与入射方向平行(平行砖):末段方向 = (cos60°, sin60°)
    const p = r.points;
    const tail: [number, number] = [p[p.length - 1][0] - p[p.length - 2][0], p[p.length - 1][1] - p[p.length - 2][1]];
    const len = Math.hypot(tail[0], tail[1]);
    expect(tail[0] / len).toBeCloseTo(0.5, 12);
    expect(tail[1] / len).toBeCloseTo(Math.sin(Math.PI / 3), 12);
  });

  it('全反射:i = 60° > C = asin(1/1.5) 弹回介质内;临界角 i = C 时折射角 90° 掠射', () => {
    // 介质内 [0.5, 0] 以 60°(相对法向)射向右界面
    const [tir] = traceOptics({ media: GLASS, rays: [{ from: [0.5, 0], angle: Math.PI / 3 }] });
    expect(tir.events[0].kind).toBe('tir');
    expect(tir.events[0].angleIn).toBeCloseTo(Math.PI / 3, 12);
    expect(tir.events[0].angleOut).toBeCloseTo(Math.PI / 3, 12); // 反射角 = 入射角
    expect(tir.events[0].n1).toBe(1.5);
    expect(tir.events[0].n2).toBe(1);
    // 弹回介质内:下一折点仍在矩形内(x 回折)
    expect(tir.points[2][0]).toBeLessThan(2);
    expect(tir.points[2][0]).toBeGreaterThan(0);
    // 临界角:i = C = asin(2/3) → sinθ₂ = 1,折射角 90°(掠射,方向沿界面)
    const C = Math.asin(2 / 3);
    const d = [Math.cos(C), Math.sin(C)]; // 与法向(+x)夹角 C
    const [crit] = traceOptics({ media: GLASS, rays: [{ from: [0.5, 0], angle: Math.atan2(d[1], d[0]) }] });
    expect(crit.events[0].kind).toBe('refract');
    expect(crit.events[0].angleIn).toBeCloseTo(C, 12);
    expect(crit.events[0].angleOut).toBeCloseTo(Math.PI / 2, 9); // 掠射
  });

  it('平行玻璃砖侧移:t = 1,n = √2,i = 45° → r = 30°,d = t·sin(i−r)/cos r', () => {
    const slab: Medium[] = [{ id: 'slab', region: { shape: 'rect', x0: -10, y0: 0, x1: 10, y1: 1 }, n: Math.SQRT2 }];
    const [r] = traceOptics({ media: slab, rays: [{ from: [0, -1], angle: Math.PI / 4 }] }, { maxLength: 2 });
    expect(r.events.length).toBe(2);
    expect(r.events[0].point[0]).toBeCloseTo(1, 12); // 入射点 (1, 0)
    expect(r.events[0].point[1]).toBeCloseTo(0, 12);
    expect(r.events[0].angleIn).toBeCloseTo(Math.PI / 4, 12);
    expect(r.events[0].angleOut).toBeCloseTo(Math.PI / 6, 12); // sin45°/√2 = 1/2
    // 出射点 (1 + 1/√3, 1),出射方向与入射平行
    expect(r.events[1].point[0]).toBeCloseTo(1 + 1 / Math.sqrt(3), 12);
    expect(r.events[1].point[1]).toBeCloseTo(1, 12);
    expect(r.events[1].angleOut).toBeCloseTo(Math.PI / 4, 12);
    // 侧移(出射光线相对入射延长线的垂距):d = t·sin(i−r)/cos r = sin15°/cos30°
    const shift = Math.sin(Math.PI / 12) / Math.cos(Math.PI / 6);
    expect(shift).toBeCloseTo(0.2988584, 6); // ≈ 0.298858
    // 光程:空气段 √2 + 砖内 (2/√3)·√2 + 末端延长 2
    const path = Math.SQRT2 + (2 / Math.sqrt(3)) * Math.SQRT2 + 2;
    expect(r.opticalPath).toBeCloseTo(path, 9);
    expect(r.time).toBeCloseTo(path / C0, 12);
  });

  it('光路可逆:反向追迹沿原路返回(折点逐点重合)', () => {
    const slab: Medium[] = [{ id: 'slab', region: { shape: 'rect', x0: -10, y0: 0, x1: 10, y1: 1 }, n: Math.SQRT2 }];
    const spec = { media: slab, rays: [{ from: [0, -1] as [number, number], angle: Math.PI / 4 }] };
    const [fwd] = traceOptics(spec, { maxLength: 2 });
    const end = fwd.points[fwd.points.length - 1];
    const backDir = Math.atan2(-(fwd.points[fwd.points.length - 1][1] - fwd.points[fwd.points.length - 2][1]), -(fwd.points[fwd.points.length - 1][0] - fwd.points[fwd.points.length - 2][0]));
    const [rev] = traceOptics({ media: slab, rays: [{ from: end, angle: backDir }] }, { maxLength: 2 });
    expect(rev.events.length).toBe(fwd.events.length);
    // 折点与原轨迹逐点重合(逆序)
    for (let i = 0; i < fwd.events.length; i++) {
      const a = fwd.events[fwd.events.length - 1 - i].point;
      const b = rev.events[i].point;
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-9);
    }
    // 反向后最终方向 = 原入射方向的反方向
    const rp = rev.points;
    const tail: [number, number] = [rp[rp.length - 1][0] - rp[rp.length - 2][0], rp[rp.length - 1][1] - rp[rp.length - 2][1]];
    const len = Math.hypot(tail[0], tail[1]);
    expect(tail[0] / len).toBeCloseTo(-Math.cos(Math.PI / 4), 9);
    expect(tail[1] / len).toBeCloseTo(-Math.sin(Math.PI / 4), 9);
  });

  it('圆介质:n = √2,r = 1,弦高 0.5 → i = 30°,两次折射偏向角 2(i−r)', () => {
    const ball: Medium[] = [{ id: 'ball', region: { shape: 'circle', center: [0, 0], r: 1 }, n: Math.SQRT2 }];
    const [r] = traceOptics({ media: ball, rays: [{ from: [-2, 0.5], angle: 0 }] });
    expect(r.events.length).toBe(2);
    const [e1, e2] = r.events;
    // 入射点 (−√3/2, 0.5),法向 = 径向;i = asin(0.5/1) = 30°
    expect(e1.point[0]).toBeCloseTo(-Math.sqrt(3) / 2, 12);
    expect(e1.point[1]).toBeCloseTo(0.5, 12);
    expect(e1.angleIn).toBeCloseTo(Math.PI / 6, 12);
    const rAngle = Math.asin(Math.sin(Math.PI / 6) / Math.SQRT2); // ≈ 20.7048°
    expect(e1.angleOut).toBeCloseTo(rAngle, 12);
    // 圆内弦对称:出射点入射角 = r,出射角回 30°
    expect(e2.angleIn).toBeCloseTo(rAngle, 12);
    expect(e2.angleOut).toBeCloseTo(Math.PI / 6, 12);
    expect(Math.hypot(e2.point[0], e2.point[1])).toBeCloseTo(1, 9); // 在圆上
    // 总偏向角 δ = 2(i − r)(向下偏折)
    const deviation = 2 * (Math.PI / 6 - rAngle);
    const p = r.points;
    const tail: [number, number] = [p[p.length - 1][0] - p[p.length - 2][0], p[p.length - 1][1] - p[p.length - 2][1]];
    const finalAngle = Math.atan2(tail[1], tail[0]);
    expect(Math.abs(finalAngle + deviation)).toBeLessThan(1e-9);
  });

  it('场景编译:纯光学场景可编译与步进;混合场景两子系统互不影响', () => {
    // 纯光学场景(无 objects/structures/init)
    const pure = {
      optics: {
        media: [{ id: 'glass', region: { shape: 'rect', x0: 0, y0: -1, x1: 2, y1: 1 }, n: 1.5 }],
        rays: [{ from: [-1, 0], angle: 0 }],
      },
    };
    const compiled = compileScene(pure);
    const engine = new Engine(compiled.scene);
    for (let i = 0; i < 10; i++) engine.step(engine.H); // 无物体步进不崩
    const r = simulate(pure, { tMax: 1 });
    expect(r.outcome).toBe('stick'); // 立即返回
    // 无 objects 的非光学场景仍报错(回归保护)
    expect(() => validateDSL({})).toThrow(/objects/);
    // 混合场景:力学部分照跑(μ 轨道减速停止),光学部分独立出结果
    const mixed = {
      env: { g: 10 },
      objects: [{ id: 's', m: 1 }],
      structures: [{ type: 'track', id: 'T', from: [0, 0], to: [5, 0], mu: 0.5 }],
      init: [{ obj: 's', on: 'T', s: 1, v: 3 }],
      optics: {
        media: [{ id: 'glass', region: { shape: 'rect', x0: 0, y0: -1, x1: 2, y1: 1 }, n: 1.5 }],
        rays: [{ from: [-1, 0], angle: 0 }],
      },
    };
    const mr = simulate(mixed, { tMax: 2 });
    expect(mr.outcome).toBe('stick'); // 滑块摩擦停止:v² = 2μg·Δx → Δx = 0.9
    expect(mr.finalPos[0]).toBeCloseTo(1.9, 6);
    const [ray] = traceOptics(validateDSL(mixed).optics ?? {});
    expect(ray.events.length).toBe(2); // 垂直入射/出射,直线穿过
    expect(ray.events[0].angleIn).toBeCloseTo(0, 12);
  });
});
