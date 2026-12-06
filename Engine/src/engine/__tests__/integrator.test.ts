import { describe, expect, it } from 'vitest';
import { rk4Step, semiImplicitEulerStep, type DerivativeFn } from '../integrator';

// 谐振子 x″ = −x,状态布局 y = [x, v],解析解 x = cos t, v = −sin t
const harmonic: DerivativeFn = (_t, y) => [y[1], -y[0]];

describe('RK4', () => {
  it('谐振子一个周期后与解析解误差 < 1e-8', () => {
    const T = 2 * Math.PI;
    const h = 2e-4; // 与内核默认定步长一致
    let t = 0;
    let y = [1, 0];
    while (t < T) {
      const dt = Math.min(h, T - t);
      y = rk4Step(harmonic, t, y, dt);
      t += dt;
    }
    // 一个周期后应回到 (1, 0)
    expect(Math.abs(y[0] - 1)).toBeLessThan(1e-8);
    expect(Math.abs(y[1])).toBeLessThan(1e-8);
  });
});

describe('半隐式欧拉(辛)', () => {
  it('1000 个周期能量漂移 < 1%', () => {
    const T = 2 * Math.PI;
    const h = 1e-3;
    const periods = 1000;
    const totalSteps = Math.round((periods * T) / h);
    let t = 0;
    let y = [1, 0];
    const E0 = 0.5 * (y[0] ** 2 + y[1] ** 2);
    let maxDrift = 0;
    for (let i = 1; i <= totalSteps; i++) {
      y = semiImplicitEulerStep(harmonic, t, y, h, 1);
      t += h;
      // 每约一个周期采样一次能量
      if (i % 6283 === 0 || i === totalSteps) {
        const E = 0.5 * (y[0] ** 2 + y[1] ** 2);
        maxDrift = Math.max(maxDrift, Math.abs(E - E0) / E0);
      }
    }
    expect(maxDrift).toBeLessThan(0.01);
  });
});
