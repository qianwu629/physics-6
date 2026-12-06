/**
 * Physis Engine 公共入口(库)。
 * 纯 TS、零 DOM 依赖,可在浏览器 / Node / 任意打包器中使用。
 *
 * 典型用法:
 *   import { simulate } from 'physis-engine';
 *   const r = simulate(dsl, { tMax: 12 });
 *
 * 细粒度控制:
 *   import { compileScene, Engine } from 'physis-engine';
 *   const { scene, chain, graphics } = compileScene(dsl);
 *   const engine = new Engine(scene);
 *   engine.step(engine.H);          // 逐定步长推进
 *   engine.advance(0.016);          // 按真实时间推进(内置时间池)
 *   engine.energy.relResidual;      // 能量守恒残差
 */

export { compileScene } from './compile';
export type {
  BoardInfo,
  CompileResult,
  SceneGraphics,
  SegmentGraphics,
} from './compile';

export { Engine, DEFAULT_H } from './engine';
export type { Scene } from './engine';

export { simulate } from './simulate';
export type { SimResult, SimulateOptions } from './simulate';

export { validateDSL } from './dsl';
export type {
  ArcDSL,
  CircuitBranchDSL,
  CircuitDSL,
  CollisionDSL,
  ConveyorDSL,
  EnvDSL,
  FieldDSL,
  FieldRegionDSL,
  FieldTimeDSL,
  FreeInitDSL,
  GravityCenterDSL,
  GravityDSL,
  InitDSL,
  KickDSL,
  ObjectDSL,
  OpticsDSL,
  OpticsMediumDSL,
  OpticsRayDSL,
  PendulumDSL,
  RailCircuitDSL,
  RailDSL,
  RopeDSL,
  SceneDSL,
  SpringDSL,
  StackDSL,
  StructureDSL,
  ThermalDSL,
  ThermalGasDSL,
  ThermalInitialDSL,
  ThermalProcessDSL,
  TrackDSL,
  TrackInitDSL,
  TransformerDSL,
  TransmissionDSL,
} from './dsl';

export { makeField, fieldBoundaryProbe } from './fields';
export type { Field } from './fields';

export { Chain, buildChain } from './chain';
export { makeArc, makeConveyor, makeLine } from './segments';
export type { ArcMode, Kinem, Segment } from './segments';

export {
  BasicSimState,
} from './types';
export type {
  BodyState,
  Component,
  EventProbe,
  IntegratorKind,
  SimState,
  Vec2,
  VectorAdapter,
} from './types';

export { rk4Step, semiImplicitEulerStep } from './integrator';
export { stepWithEvents } from './events';
export { EnergyAuditor } from './audit';
export type { EnergyAudit } from './audit';

export { solveLinear } from './solver';
export { impulse1D } from './collision';
export type { CollisionCtx } from './collision';
