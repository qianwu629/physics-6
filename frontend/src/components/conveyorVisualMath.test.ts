import { describe, it, expect } from 'vitest';
import {
  beltRepeatX,
  beltScrollOffset,
  rollerAngleDelta,
  beltVisualDims,
} from './conveyorVisualMath';

describe('beltScrollOffset', () => {
  it('travel=0 → 0', () => {
    expect(beltScrollOffset(0, 4, 4)).toBe(0);
  });

  it('+speed 时 offset 递减取模（图案向 +X）', () => {
    expect(beltScrollOffset(0.1, 4, 4)).toBeCloseTo(0.9, 10);
  });

  it('每移动一个 tile 相位回到同一点（无缝）', () => {
    const tile = 4 / 4;
    expect(beltScrollOffset(0.37 + tile, 4, 4)).toBeCloseTo(beltScrollOffset(0.37, 4, 4), 10);
  });

  it('负速反向', () => {
    expect(beltScrollOffset(-0.1, 4, 4)).toBeCloseTo(0.1, 10);
  });
});

describe('rollerAngleDelta', () => {
  it('+speed → rotation.z 递减（顶部向 +X）', () => {
    expect(rollerAngleDelta(2, 0.1, 0.5)).toBeCloseTo(-10, 10);
  });

  it('-speed → 递增', () => {
    expect(rollerAngleDelta(-2, 0.1, 0.5)).toBeCloseTo(10, 10);
  });
});

describe('beltRepeatX', () => {
  it('小带至少 1，大带封顶 48', () => {
    expect(beltRepeatX(0.2)).toBe(1);
    expect(beltRepeatX(1000)).toBe(48);
  });
});

describe('beltVisualDims', () => {
  it('常规尺寸产生有限正数并启用装饰件', () => {
    const d = beltVisualDims(3, 0.15, 1.5);
    expect(d.decorate).toBe(true);
    expect(d.rollerR).toBeGreaterThan(0);
    expect(d.railH).toBeGreaterThan(0);
    expect(d.eps).toBeGreaterThan(0);
  });

  it('极小尺寸退化为只有带面', () => {
    expect(beltVisualDims(0.05, 0.01, 0.03).decorate).toBe(false);
  });
});
