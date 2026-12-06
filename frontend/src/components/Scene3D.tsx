import { Canvas, useThree } from '@react-three/fiber';
import { Physics, RigidBody, CuboidCollider } from '@react-three/rapier';
import { OrbitControls, Grid, GizmoHelper, GizmoViewport, Stars, Environment, Lightformer } from '@react-three/drei';
import { EffectComposer, EffectComposerContext, Bloom, ToneMapping, FXAA } from '@react-three/postprocessing';
import { useRef, useEffect, useCallback, useMemo, memo, useContext } from 'react';
import { Box3, Vector3, type PerspectiveCamera } from 'three';
import { useSimulationStore } from '../store';
import { useGraphicsStore, useQualityPreset } from '../store/graphicsStore';
import EntityRenderer from './EntityRenderer';
import SpringRenderer from './SpringRenderer';
import FixedJointRenderer from './FixedJointRenderer';
import SpliceRenderer from './SpliceRenderer';
import PlacementGhost from './PlacementGhost';
import { TrajectoryRenderer } from './TrajectoryRenderer';
import { VectorRenderer } from './VectorRenderer';
import { ForceFieldSystem } from './ForceFieldSystem';
import { ConveyorBeltSystem } from './ConveyorBeltSystem';
import { ForceFieldRenderer } from './ForceFieldRenderer';
import { ForceFieldLines } from './ForceFieldLines';
import { ChartSampler } from '../ecs/ChartSampler';
import { RigidBodyRefContext, registerLiveBody, unregisterLiveBody, type RigidBodyAPI } from './RigidBodyRefContext';
import type { ConstraintComponent } from '../ecs/types';

// postprocessing 6.x 的 ToneMappingMode.ACES_FILMIC 数值（显式依赖会破坏 lockfile 同步，
// 这里用稳定枚举值；EffectComposer 挂载期间会关闭 renderer.toneMapping，必须由 effect 接管）。
const ACES_FILMIC = 6;

// ──── 本地 IBL 环境 (Sci-fi Lab) ────
// 用 Lightformer 一次性烘焙 cubemap，不请求远程 HDR，让 metalness/roughness 产生真实反射。
// memo 必须保留：EnvironmentPortal 依赖 children 引用，store 频繁更新时不应重烘。
const SciFiEnvironment = memo(function SciFiEnvironment({
  resolution,
  intensity,
}: {
  resolution: number;
  intensity: number;
}) {
  return (
    <Environment resolution={resolution} frames={1} environmentIntensity={intensity} background={false}>
      {/* 顶部柔光条 */}
      <Lightformer form="rect" intensity={2.5} scale={[10, 4, 1]} position={[0, 6, -8]} />
      {/* 右后环形高光 */}
      <Lightformer form="ring" intensity={1.5} scale={6} position={[8, 4, 6]} />
      {/* 左侧冷色补光 */}
      <Lightformer
        form="rect"
        intensity={1.0}
        scale={[8, 8, 1]}
        position={[-8, 3, 0]}
        rotation={[0, Math.PI / 2, 0]}
      />
    </Environment>
  );
});

// ──── 阴影按需更新：暂停时冻结 shadow pass（方向光阴影与相机无关） ────
function ShadowAutoUpdate() {
  const gl = useThree((s) => s.gl);
  const isRunning = useSimulationStore((s) => s.isRunning);
  const entities = useSimulationStore((s) => s.entities);
  const tier = useGraphicsStore((s) => s.tier);

  useEffect(() => {
    if (!gl?.shadowMap) return; // 测试 mock / 异常 renderer 防御
    gl.shadowMap.autoUpdate = isRunning;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, isRunning, entities, tier]);

  return null;
}

// ──── 画质档切换 dpr 时同步缩放 composer 离屏 target ────
// @react-three/postprocessing 的 setSize 只在 CSS size 变化时触发；dpr 变化不会改 size。
function ComposerResizer() {
  const ctx = useContext(EffectComposerContext);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  useEffect(() => {
    ctx?.composer.setSize(size.width, size.height);
  }, [ctx, size.width, size.height, dpr]);

  return null;
}

// ──── 自适应降档：运行中 FPS 持续 < 50（约 3s）→ 降一档 ────
// 用固定定时器读 store 快照，避免 FPS 数值不变时 effect 不触发的漏判；
// 只降不升，避免档位来回切换导致 shader 重编译抖动。
function AdaptiveQuality() {
  const auto = useGraphicsStore((s) => s.auto);

  useEffect(() => {
    if (!auto) return;
    let lowStreak = 0;
    const timer = window.setInterval(() => {
      const { fps, isRunning } = useSimulationStore.getState();
      if (!isRunning || fps <= 0 || document.hidden) {
        lowStreak = 0;
        return;
      }
      lowStreak = fps < 50 ? lowStreak + 1 : 0;
      if (lowStreak >= 6) {
        lowStreak = 0;
        useGraphicsStore.getState().autoDowngrade();
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [auto]);

  return null;
}

// ──── 地面 (Phase 1 遗留 — 保持不变) ────
// D-02: 地面是隐式基础设施——不属于"物体"，始终存在

function Ground({ friction, restitution }: { friction: number; restitution: number }) {
  return (
    <RigidBody type="fixed" position={[0, -0.5, 0]}>
      <CuboidCollider args={[50, 0.5, 50]} friction={friction} restitution={restitution} />
    </RigidBody>
  );
}

// ──── FPS 追踪器 (requestAnimationFrame-based, 不触发 React re-render) ────

function FpsTracker() {
  const frameCountRef = useRef(0);
  const lastTimeRef = useRef(performance.now());
  const setFps = useSimulationStore((s) => s.setFps);

  useEffect(() => {
    let rafId: number;
    const tick = () => {
      frameCountRef.current++;
      const now = performance.now();
      const elapsed = now - lastTimeRef.current;
      if (elapsed >= 500) {           // 每 500ms 更新一次 FPS（而非每帧——减少 store 写入）
        const fps = Math.round(frameCountRef.current / (elapsed / 1000));
        setFps(fps);
        frameCountRef.current = 0;
        lastTimeRef.current = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [setFps]);

  return null; // 无 DOM 输出——纯逻辑组件
}

// ──── 场景物体初始化 — 从 ECS 实体数设置 objectCount ────

function SceneInitializer() {
  const entities = useSimulationStore((s) => s.entities);
  const setObjectCount = useSimulationStore((s) => s.setObjectCount);

  useEffect(() => {
    setObjectCount(entities.size);
  }, [entities.size, setObjectCount]);

  return null;
}

// ──── 摄像机自适应 — D-01-03: 场景加载后摄像机适配实体包围盒 ────

/**
 * CameraFitter — 纯逻辑组件，在 resetCounter 变化时自动计算场景包围盒
 * 并调整摄像机位置，使所有实体可见。
 *
 * 规则:
 * - resetCounter === 0 时不触发（首次挂载保留默认视角）
 * - 空场景 → 回到默认视角 (12, 10, 12)
 * - 有实体 → 计算包围盒 → 摄像机定位到对角线方向
 * - expandByScalar(1) 防止单点/共线场景包围盒退化
 * - Pitfall #3: OrbitControls 必须调用 update() 使变更生效
 */
function CameraFitter({ controlsRef }: { controlsRef: React.MutableRefObject<any> }) {
  const { camera } = useThree();
  const resetCounter = useSimulationStore((s) => s.resetCounter);

  useEffect(() => {
    if (resetCounter === 0) return; // 首次挂载不触发自适应（保留默认视角）

    const timer = setTimeout(() => {
      const ctrl = controlsRef.current;
      if (!ctrl) return;

      // 从 store 读取实体位置计算包围盒
      const store = useSimulationStore.getState();
      const box = new Box3();
      let hasAny = false;

      for (const [, entity] of store.entities) {
        const t = entity.components.get('transform');
        if (t) {
          const p = (t as any).position as [number, number, number];
          if (p && Array.isArray(p) && p.length === 3) {
            box.expandByPoint(new Vector3(p[0], p[1], p[2]));
            hasAny = true;
          }
        }
      }

      if (!hasAny) {
        // 空场景 → 默认视角
        (camera as PerspectiveCamera).position.set(12, 10, 12);
        ctrl.target.set(0, 2, 0);
        ctrl.update();
        return;
      }

      // 确保包围盒有最小体积（用于单点或共线场景）
      box.expandByScalar(1);

      const center = new Vector3();
      box.getCenter(center);
      const size = new Vector3();
      box.getSize(size);

      const maxDim = Math.max(size.x, size.y, size.z);
      const fovRad = (camera as PerspectiveCamera).fov * (Math.PI / 180);
      const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.5;

      // 对角线方向摄像机位置
      (camera as PerspectiveCamera).position.set(
        center.x + dist * 0.7,
        center.y + dist * 0.6,
        center.z + dist * 0.7,
      );
      ctrl.target.copy(center);
      ctrl.update(); // Pitfall #3: 必须调用 update() 才能让 OrbitControls 生效
    }, 200);

    return () => clearTimeout(timer);
  }, [resetCounter, camera, controlsRef]);

  return null; // 纯逻辑组件，无 DOM 输出
}

// ──── 主场景组件 ────

/**
 * Scene3D — Phase 2 ECS 驱动 3D 仿真画布
 *
 * 变化 (vs Phase 1):
 * - 移除 INITIAL_SCENE_OBJECTS — 空场景初始状态 (D-06)
 * - ECS 驱动实体渲染 — entities Map → EntityRenderer
 * - 3D 点击选中 → 蓝色 Outlines 高亮 (D-07)
 * - 点击空白取消选中 → onPointerMissed
 *
 * 保留 (Phase 1):
 * - Ground, Grid, Gizmo, 光照, OrbitControls, Physics 配置
 * - 固定 120Hz 时间步长, 暂停/运行控制, 调试模式
 * - FPS 追踪
 */
export default function Scene3D() {
  const isRunning = useSimulationStore((s) => s.isRunning);
  const showDebug = useSimulationStore((s) => s.showDebug);
  const gravity = useSimulationStore((s) => s.environment.gravity);
  const restitutionScale = useSimulationStore((s) => s.environment.restitutionScale);
  const quality = useQualityPreset();

  // CR-02 fix v2: 不再使用 key 触发 Physics 重挂载。
  // 根因：key 变化导致 Rapier 同步卸载/挂载时，内部 jointRef 清理时序问题引发崩溃。
  // 修复：Physics 保持常驻，依赖 React 的 RigidBody/SpringRenderer 生命周期自动管理 world 状态。
  // resetCounter 仅保留给 CameraFitter 触发摄像机自适应。

  // ECS 实体 + 选中状态
  const entities = useSimulationStore((s) => s.entities);
  const selectedId = useSimulationStore((s) => s.selectedEntityId);
  const selectEntity = useSimulationStore((s) => s.selectEntity);
  // F3: 虚影放置模式（禁用轨道控制器，避免左键/滚轮冲突）
  const placementActive = useSimulationStore((s) => s.placement !== null);
  // Map → Array 只在 entities 变化时重建；筛选结果引用稳定，便于 EntityRenderer memo
  const entityEntries = useMemo(() => Array.from(entities.entries()), [entities]);
  const bodyEntries = useMemo(
    () => entityEntries.filter(([, entity]) => !entity.components.has('constraint')),
    [entityEntries],
  );
  const constraintEntries = useMemo(
    () => entityEntries.filter(([, entity]) => entity.components.has('constraint')),
    [entityEntries],
  );

  // ── Joint Creation Click Dispatch (W4/W8) ──
  const handleEntitySelect = useCallback(
    (entityId: string) => {
      const uiStore = useSimulationStore.getState();
      const jointStage = uiStore.fixedJointStage;
      const jointEntityAId = uiStore.fixedJointEntityAId;

      if (jointStage === 'pendingA') {
        uiStore.selectFixedJointEndpointA(entityId);
      } else if (jointStage === 'pendingB') {
        if (entityId === jointEntityAId) {
          uiStore.selectFixedJointEndpointA(null);
        } else {
          uiStore.selectFixedJointEndpointB(entityId);
        }
      } else {
        selectEntity(entityId); // idle → 正常选中
      }
    },
    [selectEntity],
  );

  // ── RigidBody Ref Registry — enables SpringRenderer to find entity refs ──
  // 同步写入模块级注册表（liveBodies），供 Canvas 外组件（FixedJointDialog）读取活体位姿
  const rigidBodyRefMap = useRef<Map<string, React.RefObject<RigidBodyAPI | null>>>(new Map());
  const registerRef = useCallback((entityId: string, ref: React.RefObject<RigidBodyAPI | null>) => {
    rigidBodyRefMap.current.set(entityId, ref);
    registerLiveBody(entityId, ref);
  }, []);
  const unregisterRef = useCallback((entityId: string) => {
    rigidBodyRefMap.current.delete(entityId);
    unregisterLiveBody(entityId);
  }, []);
  const getRef = useCallback((entityId: string) => {
    return rigidBodyRefMap.current.get(entityId);
  }, []);

  const initialCameraPosition: [number, number, number] = [12, 10, 12];   // D-05: 45° 对角线
  const initialCameraTarget: [number, number, number] = [0, 2, 0];       // 场景中心偏上
  const controlsRef = useRef<any>(null);                                   // Phase 1: CameraFitter 控制摄像机

  return (
    <Canvas
      // 阴影类型/尺寸按画质档；暂停时由 ShadowAutoUpdate 冻结 shadow pass
      shadows={quality.shadows.enabled ? quality.shadows.type : false}
      dpr={quality.dpr}
      camera={{
        position: initialCameraPosition,
        fov: 45,
        near: 0.1,
        far: 200,
      }}
      gl={{
        // 抗锯齿交给 EffectComposer 链末 FXAA；Canvas 自带 MSAA 在 composer 下是重复开销
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      }}
      style={{
        width: '100%',
        height: '100%',                    // 填充 dock 视口面板（Ticket 1: 替代 fixed 全窗口）
        background: '#050511',             // Sci-fi Lab 深空（Ticket 4）
      }}
    >
      {/* ── Sci-fi Lab 深空背景与星空 (Ticket 4) ── */}
      <color attach="background" args={['#050511']} />
      <Stars radius={80} depth={40} count={quality.stars} factor={3} fade speed={0.5} />

      {/* ── 本地 IBL 环境反射（Physics 外，仅写 scene.environment；low 档关闭以省 CubeUV 采样） ── */}
      {quality.environment.enabled && (
        <SciFiEnvironment
          resolution={quality.environment.resolution}
          intensity={quality.environment.intensity}
        />
      )}

      {/* ── 调试与初始化 ── */}
      <FpsTracker />
      <SceneInitializer />
      <CameraFitter controlsRef={controlsRef} />
      <ShadowAutoUpdate />
      <AdaptiveQuality />

      {/* ── 物理世界 (Rapier WASM) ── */}
      <Physics
        // Physics 保持常驻，由 React 生命周期管理 RigidBody/joint 的创建与销毁
        timeStep={1 / 120}                  // ARCHITECTURE.md: 固定 120Hz
        paused={!isRunning}                 // D-04: 初始暂停（isRunning=false）
        debug={showDebug}                   // D-07: 调试线框
        gravity={gravity}                   // Phase 3: 从 store 读取，支持热更新
        interpolate={true}                  // 渲染插值——平滑视觉
      >
        <RigidBodyRefContext.Provider value={{ register: registerRef, unregister: unregisterRef, getRef }}>
          {/* 地面 — D-02: 隐式基础设施 */}
          <Ground friction={0.5} restitution={0.5 * restitutionScale} />

          {/* ECS 驱动实体渲染 — 替代 INITIAL_SCENE_OBJECTS.map() */}
          {/* Phase 3: 约束实体 (spring) 跳过 EntityRenderer，由 SpringRenderer 渲染 */}
          {bodyEntries.map(([id, entity]) => (
            <EntityRenderer
              key={id}
              entity={entity}
              isSelected={id === selectedId}
              onSelect={handleEntitySelect}
            />
          ))}

          {/* Phase 3: 约束实体 — SpringRenderer (spring) / FixedJointRenderer (关节) / SpliceRenderer (拼接) */}
          {constraintEntries.map(([id, entity]) => {
              const c = entity.components.get('constraint') as ConstraintComponent;
              if (c.kind === 'spring') {
                return (
                  <SpringRenderer
                    key={id}
                    entity={entity}
                    isSelected={id === selectedId}
                    onSelect={handleEntitySelect}
                  />
                );
              }
              if (c.kind === 'splice') {
                return (
                  <SpliceRenderer
                    key={id}
                    entity={entity}
                    isSelected={id === selectedId}
                    onSelect={handleEntitySelect}
                  />
                );
              }
              return (
                <FixedJointRenderer
                  key={id}
                  entity={entity}
                  isSelected={id === selectedId}
                  onSelect={handleEntitySelect}
                />
              );
            })}

          {/* Phase 4: 轨迹渲染 — TrajectoryRenderer */}
          <TrajectoryRenderer />

          {/* Phase 4: 矢量渲染 — VectorRenderer */}
          <VectorRenderer />

          {/* Phase 3: 力场注入 — ForceFieldSystem (useBeforePhysicsStep) */}
          <ForceFieldSystem />

          {/* 传送带驱动 — ConveyorBeltSystem (useBeforePhysicsStep) */}
          <ConveyorBeltSystem />

          {/* Phase 2: 图表采样 — ChartSampler */}
          <ChartSampler />

          {/* 点击空白取消选中 — D-07 (also exits spring mode if active) */}
          <mesh
            visible={false}
            onPointerMissed={() => selectEntity(null)}
            position={[0, 0, -500]}
          >
            <planeGeometry args={[2000, 2000]} />
          </mesh>
        </RigidBodyRefContext.Provider>
      </Physics>

      {/* 视觉地面 — 纯渲染 mesh，不注册 collider；物理地面仍是 <Ground> 的 CuboidCollider */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} receiveShadow>
        <planeGeometry args={[100, 100]} />
        {quality.ground === 'lambert' ? (
          // 低档：无 IBL/GGX 采样，仅 Lambert + 阴影
          <meshLambertMaterial color="#0d1a26" emissive="#04101a" emissiveIntensity={0.1} />
        ) : (
          <meshStandardMaterial
            color="#0d1a26"
            roughness={0.9}
            metalness={0.05}
            emissive="#04101a"
            emissiveIntensity={0.1}
          />
        )}
      </mesh>

      {/* Phase 3: 力场可视化 — ForceFieldRenderer（Physics 外部，无物理体） */}
      <ForceFieldRenderer />

      {/* Phase 3 (03-05): 力线可视化 — ForceFieldLines（Physics 外部） */}
      <ForceFieldLines />

      {/* F3: 虚影放置（placement 激活时显示吸附虚影；Physics 外部） */}
      <PlacementGhost />

      {/* ── 摄像机控制 (D-05) ── */}
      <OrbitControls
        ref={controlsRef}
        target={initialCameraTarget}
        enabled={!placementActive}
        enableDamping={true}
        dampingFactor={0.1}
        minDistance={2}
        maxDistance={80}
        maxPolarAngle={Math.PI * 0.85}    // 防止钻到地下
        screenSpacePanning={true}
      />

      {/* ── 辅助视觉 (D-06) ── */}
      {/* 参考网格 — 物理课堂风格 */}
      <Grid
        position={[0, 0.01, 0]}            // 略高于地面避免 z-fighting
        args={[100, 100]}                  // 100x100 单位
        cellSize={1}                       // 1 单位 = 1 米
        cellThickness={1.0}
        cellColor="#1a3a4a"                // Sci-fi Lab 暗青
        sectionSize={5}                    // 每 5 单位加粗线
        sectionThickness={2.5}
        sectionColor="#29d3e8"             // Sci-fi Lab 全息青
        fadeDistance={quality.gridFadeDistance}
        fadeStrength={1.0}
        infiniteGrid={false}
      />

      {/* RGB 三色坐标轴 — 使用 drei 的 GizmoHelper */}
      <GizmoHelper alignment="bottom-right" margin={[80, 80]}>
        <GizmoViewport
          axisColors={['#ff3653', '#8df038', '#3299ff']}  // R=X轴, G=Y轴, B=Z轴
          labelColor="#aaaaaa"
        />
      </GizmoHelper>

      {/* ── 光照与阴影 (D-06) ── */}
      {/* 静态三点布光：主光脱离相机轴，让顶面与两个可见侧面形成可读的亮度层次 */}
      {/* 环境光 — 冷色低强度；无 IBL 的低档稍微提高以补偿暗部 */}
      <ambientLight intensity={quality.environment.enabled ? 0.12 : 0.22} color="#8fa8c8" />

      {/* 主光 — 相机左前上方，产生方向性阴影 */}
      <directionalLight
        position={[-14, 20, 14]}
        intensity={2.0}
        color="#cfe6ff"
        castShadow={quality.shadows.enabled}
        shadow-mapSize-width={quality.shadows.mapSize}
        shadow-mapSize-height={quality.shadows.mapSize}
        shadow-camera-far={80}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={20}
        shadow-camera-bottom={-20}
        shadow-bias={-0.0005}
        shadow-normalBias={quality.shadows.mapSize <= 1024 ? 0.03 : 0.02}
      />

      {/* 背/轮廓补光 — 相机右后方，减弱暗面死黑 */}
      <directionalLight position={[12, 6, -16]} intensity={0.55} color="#5f7fa8" />

      {/* 青色 rim — 呼应 Sci-fi Lab 全息青 */}
      <directionalLight position={[10, 14, -8]} intensity={0.7} color="#29d3e8" />

      {/* ── Sci-fi Lab bloom 后处理 (Ticket 4) ── */}
      {/* luminanceThreshold=1：仅 HDR 亮度 >1 的 emissive 元素发光，普通漫反射不受影响。
          EffectComposer 会关闭 renderer.toneMapping，因此链末必须用 ToneMapping 效果接管 ACES，
          否则 HDR 自发光/IBL 高光会在 8bit 输出端被硬裁剪成死白。 */}
      {/* multisampling=0：核显上 8x HalfFloat MSAA 是首要瓶颈；改用链末 FXAA 廉价抗锯齿。
          Bloom 在 low 档关闭，只保留 ACES + FXAA 两个全屏 pass。 */}
      <EffectComposer multisampling={0}>
        <ComposerResizer />
        <>
          {quality.composer.bloom && (
            <Bloom
              mipmapBlur
              levels={quality.composer.bloomLevels}
              luminanceThreshold={1}
              luminanceSmoothing={0.2}
              intensity={quality.composer.bloomIntensity}
            />
          )}
        </>
        <ToneMapping mode={ACES_FILMIC} />
        <FXAA />
      </EffectComposer>
    </Canvas>
  );
}
