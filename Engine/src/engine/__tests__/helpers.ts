import { expect } from 'vitest';
import type { BasicSimState } from '../types';
import type { Engine } from '../engine';

/** 以定步长直接推进到 tMax 或滑块进入终止/粘滞体制 */
export function run(engine: Engine<BasicSimState>, tMax: number): void {
  const H = engine.H;
  const n = Math.ceil(tMax / H);
  for (let i = 0; i < n; i++) {
    engine.step(H);
    if (i % 200 === 0) {
      const mode = engine.state.objects.values().next().value!.mode;
      if (mode === 'done' || mode === 'stick') {
        for (let j = 0; j < 10; j++) engine.step(H);
        return;
      }
    }
  }
}

/** 逐位比较两个状态(确定性验证):所有数值用 Object.is 语义严格相等 */
export function expectStatesIdentical(a: BasicSimState, b: BasicSimState): void {
  expect(a.t).toBe(b.t);
  expect([...a.objects.keys()]).toEqual([...b.objects.keys()]);
  for (const [id, ba] of a.objects) {
    const bb = b.objects.get(id)!;
    expect(ba.m).toBe(bb.m);
    expect(ba.pos[0]).toBe(bb.pos[0]);
    expect(ba.pos[1]).toBe(bb.pos[1]);
    expect(ba.vel[0]).toBe(bb.vel[0]);
    expect(ba.vel[1]).toBe(bb.vel[1]);
    expect(ba.structure).toBe(bb.structure);
    expect(ba.s).toBe(bb.s);
    expect(ba.v).toBe(bb.v);
    expect(ba.mode).toBe(bb.mode);
  }
  expect([...a.extra.keys()]).toEqual([...b.extra.keys()]);
  for (const [k, xa] of a.extra) {
    const xb = b.extra.get(k)!;
    expect(xa.length).toBe(xb.length);
    for (let i = 0; i < xa.length; i++) {
      expect(xa[i]).toBe(xb[i]);
    }
  }
}
