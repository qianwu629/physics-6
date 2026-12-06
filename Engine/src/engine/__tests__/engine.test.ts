import { describe, expect, it } from 'vitest';
import { Engine, type Scene } from '../engine';
import { BasicSimState, type Component, type EventProbe, type VectorAdapter } from '../types';
import { expectStatesIdentical } from './helpers';

// 匀减速到停:m = 1 kg,摩擦减速度 a,初速 v0。
// 速度步内变号 → 'stop' 事件 → 停住;摩擦热 Q 作为 aux 状态量进入能量账。
// 状态向量 y = [x, v, Q],nPos = 1;解析停点 x* = v0²/(2a),停时 t* = v0/a。
function makeDecelScene(v0: number, a: number, onStop?: (t: number) => void): Scene<BasicSimState> {
  const initial = new BasicSimState();
  initial.objects.set('m1', { m: 1, pos: [0, 0], vel: [v0, 0], mode: 'sliding' });
  initial.extra.set('Q', [0]);

  const vector: VectorAdapter<BasicSimState> = {
    size: 3,
    nPos: 1,
    pack: (s) => {
      const b = s.objects.get('m1')!;
      return [b.pos[0], b.vel[0], s.extra.get('Q')![0]];
    },
    unpack: (y, s) => {
      const b = s.objects.get('m1')!;
      b.pos[0] = y[0];
      b.vel[0] = y[1];
      s.extra.set('Q', [y[2]]);
    },
    rhs: (s) => {
      const b = s.objects.get('m1')!;
      if (b.mode !== 'sliding') return [0, 0, 0];
      const v = b.vel[0];
      // 'sliding' 体制:v > 0,减速度恒定 −a;v 触及 0 由 stop 事件切换体制。
      // 体制内的 rhs 必须光滑:若写成 −a·sign(v),RK4 各阶段会把不连续平均掉,
      // 步尾不变号导致事件漏检(不连续应放在事件边界上,见设计文档 §2.3/§8.3)。
      return [v, -a, a * v];
    },
  };

  const block: Component<BasicSimState> = {
    id: 'block',
    forces: () => new Map(),
    probes: () => [],
    energyTerms: (s) => {
      const v = s.objects.get('m1')!.vel[0];
      return { kinetic: 0.5 * v * v, frictionHeat: s.extra.get('Q')![0] };
    },
  };

  const stop: EventProbe<BasicSimState> = {
    id: 'stop',
    direction: -1,
    g: (s) => s.objects.get('m1')!.vel[0],
    apply: (s) => {
      const b = s.objects.get('m1')!;
      b.vel[0] = 0;
      b.mode = 'stopped';
      onStop?.(s.t);
    },
  };

  return { components: [block], probes: () => [stop], vector, initial, integrator: 'rk4' };
}

describe('主循环', () => {
  it('匀减速到停:事件触发,停点位置与 v0²/(2a) 吻合 (rel err < 1e-3)', () => {
    const v0 = 3;
    const a = 4;
    let tStop = -1;
    const engine = new Engine(makeDecelScene(v0, a, (t) => (tStop = t)));
    while (engine.simTime < 2) engine.advance(0.01);
    const b = engine.state.objects.get('m1')!;
    const xExpected = (v0 * v0) / (2 * a);
    expect(tStop).toBeGreaterThan(0);
    expect(Math.abs(tStop - v0 / a)).toBeLessThan(1e-6);
    expect(Math.abs(b.pos[0] - xExpected) / xExpected).toBeLessThan(1e-3);
    expect(b.vel[0]).toBe(0);
    expect(b.mode).toBe('stopped');
    // 停住后继续推进不再移动
    const xStopped = b.pos[0];
    while (engine.simTime < 3) engine.advance(0.01);
    expect(engine.state.objects.get('m1')!.pos[0]).toBe(xStopped);
  });

  it('确定性:同场景连跑两次 + reset 重跑,最终状态逐位一致', () => {
    const runOnce = (): BasicSimState => {
      const engine = new Engine(makeDecelScene(3, 4));
      for (let i = 0; i < 200; i++) engine.advance(0.016666); // 非整除步长,考验时间池
      return engine.state;
    };
    const s1 = runOnce();
    const s2 = runOnce();
    expectStatesIdentical(s1, s2);

    const engine = new Engine(makeDecelScene(3, 4));
    for (let i = 0; i < 200; i++) engine.advance(0.016666);
    engine.reset();
    for (let i = 0; i < 200; i++) engine.advance(0.016666);
    expectStatesIdentical(engine.state, s1);
  });

  it('能量审计:动能 + 摩擦热守恒,残差远小于 1e-6 × E0', () => {
    const engine = new Engine(makeDecelScene(3, 4));
    expect(engine.energy.initialTotal).toBeCloseTo(4.5, 12); // ½·1·3²
    while (engine.simTime < 2) engine.advance(0.01);
    const e = engine.energy;
    expect(e.total).toBeCloseTo(4.5, 10);
    expect(Math.abs(e.relResidual)).toBeLessThan(1e-9);
    expect(e.terms['block:kinetic']).toBe(0);
    expect(e.terms['block:frictionHeat']).toBeCloseTo(4.5, 9);
  });

  it('暂停时 advance 不推进,恢复后继续;reset 清零模拟时间', () => {
    const engine = new Engine(makeDecelScene(3, 4));
    engine.pause();
    engine.advance(1);
    expect(engine.simTime).toBe(0);
    engine.resume();
    engine.advance(0.01);
    expect(engine.simTime).toBeGreaterThan(0);
    engine.reset();
    expect(engine.simTime).toBe(0);
  });
});
