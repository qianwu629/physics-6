import { describe, expect, it } from 'vitest';
import { Engine, type Scene } from '../engine';
import { BasicSimState, type EventProbe, type VectorAdapter } from '../types';

// 自由落体:y″ = −g,落地(y = 0)时刻解析已知:t* = √(2 h0 / g)
// 状态向量 y = [高度, 竖直速度],nPos = 1
function makeFreeFallScene(
  g: number,
  h0: number,
  probes: EventProbe<BasicSimState>[],
): Scene<BasicSimState> {
  const initial = new BasicSimState();
  initial.objects.set('ball', { m: 1, pos: [0, h0], vel: [0, 0] });
  const vector: VectorAdapter<BasicSimState> = {
    size: 2,
    nPos: 1,
    pack: (s) => {
      const b = s.objects.get('ball')!;
      return [b.pos[1], b.vel[1]];
    },
    unpack: (y, s) => {
      const b = s.objects.get('ball')!;
      b.pos[1] = y[0];
      b.vel[1] = y[1];
    },
    rhs: (s) => {
      const b = s.objects.get('ball')!;
      return b.mode === 'landed' ? [0, 0] : [b.vel[1], -g];
    },
  };
  return { components: [], probes: () => probes, vector, initial, integrator: 'rk4' };
}

function runUntil(engine: Engine<BasicSimState>, tEnd: number): void {
  while (engine.simTime < tEnd) engine.advance(0.01);
}

describe('事件引擎', () => {
  it('二分定位事件时刻精度 < 1e-6 s(自由落体落地)', () => {
    const g = 9.8;
    const h0 = 5;
    const tStar = Math.sqrt((2 * h0) / g);
    let tEvent = -1;
    const land: EventProbe<BasicSimState> = {
      id: 'land',
      direction: -1,
      g: (s) => s.objects.get('ball')!.pos[1],
      apply: (s) => {
        tEvent = s.t;
        const b = s.objects.get('ball')!;
        b.vel = [0, 0];
        b.mode = 'landed';
      },
    };
    const engine = new Engine(makeFreeFallScene(g, h0, [land]));
    runUntil(engine, 2);
    expect(tEvent).toBeGreaterThan(0);
    expect(Math.abs(tEvent - tStar)).toBeLessThan(1e-6);
  });

  it('direction 过滤:反方向穿越不触发', () => {
    let fired = false;
    const wrongDir: EventProbe<BasicSimState> = {
      id: 'wrong-dir',
      direction: 1, // 只接受由负到正;落地是由正到负
      g: (s) => s.objects.get('ball')!.pos[1],
      apply: () => {
        fired = true;
      },
    };
    const engine = new Engine(makeFreeFallScene(9.8, 5, [wrongDir]));
    runUntil(engine, 2);
    expect(fired).toBe(false);
  });

  it('同时事件按 priority 从大到小依次跃迁', () => {
    const order: string[] = [];
    const mk = (id: string, priority: number): EventProbe<BasicSimState> => ({
      id,
      priority,
      direction: -1,
      g: (s) => s.objects.get('ball')!.pos[1],
      apply: (s) => {
        order.push(id);
        s.objects.get('ball')!.mode = 'landed';
      },
    });
    const engine = new Engine(makeFreeFallScene(9.8, 5, [mk('low', 1), mk('high', 10)]));
    runUntil(engine, 2);
    expect(order).toEqual(['high', 'low']);
  });
});
