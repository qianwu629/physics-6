import { useRef, useMemo, useCallback, useEffect, useState, memo } from 'react';
import { RigidBody, BallCollider, CuboidCollider, CylinderCollider, ConvexHullCollider } from '@react-three/rapier';
import { CoefficientCombineRule } from '@dimforge/rapier3d-compat';
import { Outlines } from '@react-three/drei';
import { Vector3, Shape } from 'three';
import type { BufferGeometry, Color } from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { ExtrudeGeometry } from 'three';
import { HOLO_HDR, IDLE_EMISSIVE, HOVER_EMISSIVE, OUTLINE_THICKNESS, OUTLINE_OPACITY } from './visualTheme';
import { smoothCreased } from '../ecs/visualGeometry';
import { useSimulationStore } from '../store';
import { useVisualizationStore } from '../store/visualizationStore';
import { useGraphicsStore, QUALITY_PRESETS, type QualityPreset } from '../store/graphicsStore';
import { useRigidBodyRefRegistry } from './RigidBodyRefContext';
import { setContactForce } from './contactForceStore';
import ConveyorBeltVisual from './ConveyorBeltVisual';
import { computeFaceColliders, computeHullPoints } from '../ecs/faceGeometry';
import { arcSectorOutline } from '../ecs/arcGeometry';
import { doubleArcBandOutlines } from '../ecs/doubleArcGeometry';
import type { Entity } from '../ecs/types';
import type { TransformComponent, RigidBodyComponent, ColliderComponent, VelocityComponent, MaterialComponent, ConveyorBeltComponent } from '../ecs/types';

interface EntityRendererProps {
  entity: Entity;
  isSelected: boolean;
  onSelect: (id: string) => void;
}

/**
 * EntitySurfaceMaterial — 实体共用的 Sci-fi Lab 表面材质
 *
 * meshPhysicalMaterial 在 standard 基础上加清漆与虹彩：配合场景 IBL，
 * 让金属/粗糙度真正产生高光层次，而不是一片漫反射色块。
 * glow 由选中/hover 状态驱动；选中态只轻微提亮本体，辉光交给 HDR 描边，
 * 避免整个物体被 Bloom 刷成死白、丢失形体。
 */
function EntitySurfaceMaterial({
  material,
  glow,
  surface,
}: {
  material: MaterialComponent;
  glow: { emissive: string | Color; emissiveIntensity: number };
  surface: QualityPreset['surface'];
}) {
  // 低档用 Standard，省掉 clearcoat 的第二套 BRDF 与 iridescence 的薄膜干涉 ALU
  if (!surface.physical) {
    return (
      <meshStandardMaterial
        color={material.color}
        roughness={material.roughness}
        metalness={material.metalness}
        {...glow}
      />
    );
  }
  return (
    <meshPhysicalMaterial
      color={material.color}
      roughness={material.roughness}
      metalness={material.metalness}
      clearcoat={surface.clearcoat}
      clearcoatRoughness={0.25}
      iridescence={surface.iridescence}
      iridescenceIOR={1.3}
      {...glow}
    />
  );
}

/**
 * EntityRenderer — ECS Entity to R3F+Rapier JSX Translator
 *
 * Translates an ECS Entity (with its component Map) into declarative
 * @react-three/rapier JSX: <RigidBody> + <Collider> + <mesh> + conditional <Outlines>.
 *
 * Key design rules (from RESEARCH Anti-Patterns):
 *  1. onClick on the <mesh>, NOT on <RigidBody> — the visual geometry may
 *     differ from collision geometry; clicks must hit the visual surface.
 *  2. e.stopPropagation() prevents event bubbling to onPointerMissed.
 *  3. Outlines renders conditionally when isSelected is true.
 */
function EntityRenderer({ entity, isSelected, onSelect }: EntityRendererProps) {
  const rigidBodyRef = useRef<any>(null);
  const { register, unregister } = useRigidBodyRefRegistry();
  const [hovered, setHovered] = useState(false);
  const quality = QUALITY_PRESETS[useGraphicsStore((s) => s.tier)];
  // 接触力事件会强制 collider 开启 CONTACT_FORCE_EVENTS（120Hz 逐接触计算）；
  // 只有需要显示力矢量时才挂载。
  const showForceVectors = useVisualizationStore((s) => s.showForceVectors);

  // 注册/注销 RigidBody ref 以供 SpringRenderer 使用
  useEffect(() => {
    register(entity.id, rigidBodyRef);
    return () => unregister(entity.id);
  }, [entity.id, register, unregister]);

  // ── Phase 3: 全局环境倍率 (D-08) — restitutionScale 保留；frictionScale 已于 W3 移除 ──
  const restitutionScale = useSimulationStore((s) => s.environment.restitutionScale);
  const drag = useSimulationStore((s) => s.environment.drag);

  // ── Extract components from Entity ──
  const transform = entity.components.get('transform') as TransformComponent | undefined;
  const rigidBody = entity.components.get('rigidBody') as RigidBodyComponent | undefined;
  const collider = entity.components.get('collider') as ColliderComponent | undefined;
  const velocity = entity.components.get('velocity') as VelocityComponent | undefined;
  const material = entity.components.get('material') as MaterialComponent | undefined;
  const conveyorBelt = entity.components.get('conveyorBelt') as ConveyorBeltComponent | undefined;

  // ── Phase 5: Rapier 运行时属性同步 (REN-03 / Pitfall 5 闭环) ──
  // 根因：@react-three/rapier 把 mass/restitution/friction/damping 视为初始化 props；
  //      挂载后必须通过 imperative API 同步。restitution / friction 是 collider-level。
  // 注意：position/velocity 的运行时同步未在此 useEffect 处理（暂停态编辑可走 reset 链路；
  //      运行时编辑会被物理积分覆盖，不是有意义的语义）。
  // 注意：本 hook 必须放在 early-return null 检查之前，遵守 React Rules of Hooks。
  useEffect(() => {
    const rb = rigidBodyRef.current;
    if (!rb) return;
    if (!rigidBody) return; // 缺组件时跳过同步（早退由下方 null 检查处理）

    // RigidBody-level
    // setAdditionalMass(mass, wakeUp=true): 不重新计算 inertia tensor；最小侵入；
    // wakeUp=true 触发休眠物体唤醒以响应新质量。
    rb.setAdditionalMass(rigidBody.mass, true);
    rb.setLinearDamping(drag);
    // 部分版本暴露 setAngularDamping；若类型不存在用 any 兜底
    if (typeof (rb as any).setAngularDamping === 'function') {
      (rb as any).setAngularDamping(drag * 0.5);
    }

    // Collider-level（restitution / friction 在 Rapier 中是 collider 属性，不在 RigidBody 上）
    // W3 面摩擦：多 collider（每面一个）时按 faceId 映射各面摩擦；
    // 无 faces 配置（旧场景）回退 rigidBody.friction 单面模式。
    // 摩擦合并规则统一 Multiply：接触摩擦 = 两面系数相乘。
    if (typeof rb.numColliders === 'function') {
      const restitution = Math.min(rigidBody.restitution * restitutionScale, 1.0);
      const specs = collider ? computeFaceColliders(collider.shape, collider.params) : [];
      const faceById = new Map((collider?.faces ?? []).map((f) => [f.id, f]));
      const n = rb.numColliders();
      for (let i = 0; i < n; i++) {
        const col = rb.collider(i);
        col.setRestitution(restitution);
        const face = collider?.faces ? faceById.get(specs[i]?.faceId ?? '') : undefined;
        const mu = face ? (face.pinned ? 1e6 : face.friction) : rigidBody.friction;
        col.setFriction(Math.min(mu, 1e6));
        if (typeof (col as any).setFrictionCombineRule === 'function') {
          (col as any).setFrictionCombineRule(CoefficientCombineRule.Multiply);
        }
      }
    }
  }, [
    entity.id,
    rigidBody?.mass,
    rigidBody?.restitution,
    rigidBody?.friction,
    collider?.faces,
    collider?.shape,
    collider?.params,
    // restitutionScale 不放入依赖：运行时由上方 imperative useEffect 的 setRestitution 同步，
    // 避免拖动弹性滑杆时销毁并重建整棵 collider（doubleArc 可达 192 个凸包）。
    drag,
  ]);

  // Phase 3: 力场实体跳过 EntityRenderer（由 ForceFieldRenderer 专门渲染）
  if (entity.components.has('forceField')) {
    return null;
  }

  // T-02-01: Defensive null check — corrupt ECS data won't crash the render tree
  if (!transform || !rigidBody || !collider || !material) {
    console.warn(`Entity ${entity.id} missing required components for rendering`);
    return null;
  }

  // ── Collider JSX (ECS ColliderComponent → Rapier Collider) ──
  const renderCollider = useMemo(() => {
    // W3 面摩擦路径（faces 存在）或圆弧类轨道（arc/doubleArc 必须分解为楔块，无单 collider 表示）
    if ((collider.faces && collider.faces.length > 0) || collider.shape === 'arc' || collider.shape === 'doubleArc') {
      const specs = computeFaceColliders(collider.shape, collider.params);
      const faceById = new Map((collider.faces ?? []).map((f) => [f.id, f]));
      return specs.map((spec, specIndex) => {
        const face = faceById.get(spec.faceId);
        const mu = face ? (face.pinned ? 1e6 : face.friction) : (rigidBody?.friction ?? 0.3);
        const common = {
          friction: Math.min(mu, 1e6),
          frictionCombineRule: CoefficientCombineRule.Multiply,
          restitution: Math.min((rigidBody?.restitution ?? 0.5) * restitutionScale, 1.0),
          density: 0,
          position: spec.position,
        } as const;
        const key = `${spec.faceId}-${specIndex}`;
        switch (spec.shape) {
          case 'ball':
            return <BallCollider key={key} {...common} args={spec.args} />;
          case 'cuboid':
            return <CuboidCollider key={key} {...common} args={spec.args} />;
          case 'cylinder':
            return <CylinderCollider key={key} {...common} args={spec.args} />;
          case 'convexHull':
            return <ConvexHullCollider key={key} {...common} args={spec.args} />;
          default:
            return null;
        }
      });
    }

    // 单 collider 旧路径（无 faces 配置的场景）
    switch (collider.shape) {
      case 'sphere':
        return <BallCollider args={[collider.params.radius ?? 1.0]} />;
      case 'cuboid':
        return (
          <CuboidCollider
            args={[
              collider.params.halfWidth ?? 1.0,
              collider.params.halfHeight ?? 1.0,
              collider.params.halfDepth ?? 1.0,
            ]}
          />
        );
      case 'cylinder':
        return (
          <CylinderCollider
            args={[
              collider.params.halfHeight ?? 1.0,
              collider.params.radius ?? 0.5,
            ]}
          />
        );
      case 'convexProfile': {
        // 按成型方式派生顶点集（extrude / revolve）
        const points = computeHullPoints('convexProfile', collider.params);
        return <ConvexHullCollider args={[points]} />;
      }
      default:
        return null;
    }
  }, [collider.shape, collider.params, collider.faces, rigidBody?.friction, rigidBody?.restitution, restitutionScale]);

  // ── Visual Geometry (ECS ColliderComponent → Three.js geometry) ──
  // 自定义几何（凸形/圆弧）由参数派生，手动创建 → 手动 dispose（R3F 不释放 <primitive>）。
  const customGeometry = useMemo<BufferGeometry | null>(() => {
    if (collider.shape === 'convexProfile') {
      // 与 ConvexHullCollider 同一份顶点集（挤出/车削按 mode 派生）— 视觉/碰撞严格一致
      const raw = computeHullPoints('convexProfile', collider.params);
      const points: Vector3[] = [];
      for (let i = 0; i < raw.length; i += 3) {
        points.push(new Vector3(raw[i], raw[i + 1], raw[i + 2]));
      }
      return smoothCreased(new ConvexGeometry(points));
    }
    if (collider.shape === 'arc') {
      // 圆弧轨道视觉：完整扇区 ExtrudeGeometry（视觉分段加密，碰撞仍为楔块近似）
      const arcAngle = collider.params.arcAngle ?? 90;
      const outline = arcSectorOutline(
        {
          innerR: collider.params.innerR ?? 3,
          thickness: collider.params.thickness ?? 0.5,
          arcAngleDeg: arcAngle,
          width: collider.params.width ?? 2,
        },
        Math.max(48, Math.ceil(arcAngle / 2)), // ≤ 2° / 面
      );
      const shape = new Shape();
      shape.moveTo(outline[0][0], outline[0][1]);
      for (let i = 1; i < outline.length; i++) {
        shape.lineTo(outline[i][0], outline[i][1]);
      }
      const geo = new ExtrudeGeometry(shape, {
        depth: collider.params.width ?? 2,
        bevelEnabled: false,
      });
      geo.translate(0, 0, -(collider.params.width ?? 2) / 2);
      return smoothCreased(geo);
    }
    return null;
  }, [collider.shape, collider.params]);

  useEffect(() => () => customGeometry?.dispose(), [customGeometry]);

  // primitive 形状：声明式几何由 R3F 自动管理生命周期
  const renderGeometry = useMemo(() => {
    switch (collider.shape) {
      case 'sphere':
        return <sphereGeometry args={[collider.params.radius ?? 1.0, 32, 32]} />;
      case 'cuboid':
        return (
          <boxGeometry
            args={[
              (collider.params.halfWidth ?? 1.0) * 2,
              (collider.params.halfHeight ?? 1.0) * 2,
              (collider.params.halfDepth ?? 1.0) * 2,
            ]}
          />
        );
      case 'cylinder':
        return (
          <cylinderGeometry
            args={[
              collider.params.radius ?? 0.5,             // radiusTop
              collider.params.radius ?? 0.5,             // radiusBottom
              (collider.params.halfHeight ?? 1.0) * 2,   // height
              32,
            ]}
          />
        );
      default:
        return <sphereGeometry args={[1.0, 32, 32]} />;
    }
  }, [collider.shape, collider.params]);

  // ── 双弧圆轨道视觉几何：内/外两条环带 ExtrudeGeometry（与碰撞楔块同参数派生）──
  // 视觉分段 ≥96（纯视觉：不影响 computeDoubleArcWedges 的碰撞分段）。
  const doubleArcGeometries = useMemo(() => {
    if (collider.shape !== 'doubleArc') return null;
    const p = collider.params;
    const w = p.width ?? 2;
    const { inner, outer } = doubleArcBandOutlines({
      innerR: p.innerR ?? 3,
      channelGap: p.channelGap ?? 0.6,
      thickness: p.thickness ?? 0.5,
      arcAngleDeg: p.arcAngle ?? 360,
      width: w,
      segments: Math.max(96, p.segments ?? 48),
    });
    const mk = (outline: [number, number][]) => {
      const shape = new Shape();
      shape.moveTo(outline[0][0], outline[0][1]);
      for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i][0], outline[i][1]);
      const geo = new ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
      geo.translate(0, 0, -w / 2);
      return smoothCreased(geo);
    };
    return { inner: mk(inner), outer: mk(outer) };
  }, [collider.shape, collider.params]);

  useEffect(
    () => () => {
      doubleArcGeometries?.inner.dispose();
      doubleArcGeometries?.outer.dispose();
    },
    [doubleArcGeometries],
  );

  // ── Click Handler ──
  const handleClick = useCallback(
    (e: any) => {
      e.stopPropagation(); // Prevent penetration to onPointerMissed and other objects
      onSelect(entity.id);
    },
    [entity.id, onSelect],
  );

  // ── Hover 反馈：轻微提亮 + pointer 光标（放置模式下不抢光标） ──
  const handlePointerOver = useCallback((e: any) => {
    e.stopPropagation();
    setHovered(true);
    if (!useSimulationStore.getState().placement) document.body.style.cursor = 'pointer';
  }, []);
  const handlePointerOut = useCallback(() => {
    setHovered(false);
    if (document.body.style.cursor === 'pointer') document.body.style.cursor = '';
  }, []);
  useEffect(
    () => () => {
      if (document.body.style.cursor === 'pointer') document.body.style.cursor = '';
    },
    [],
  );

  // ── 接触力回调：稳定引用，避免每次 render 击穿 RigidBody 的 memo/事件重订阅 ──
  const handleContactForce = useCallback(
    (payload: any) => {
      setContactForce(
        entity.id,
        new Vector3(payload.totalForce.x, payload.totalForce.y, payload.totalForce.z),
      );
    },
    [entity.id],
  );

  // ── 三级视觉层次：常态保留明暗 / hover 提亮 / 选中轻微提亮 + HDR 描边辉光 ──
  // 低档不画 Outlines 时，提高选中自发光作为替代的选中反馈
  const glowProps = {
    emissive: material.color,
    emissiveIntensity: isSelected
      ? quality.outlines
        ? 0.5
        : 0.65
      : hovered
        ? HOVER_EMISSIVE
        : IDLE_EMISSIVE,
  };

  return (
    <RigidBody
      ref={rigidBodyRef}
      type={rigidBody.kind}
      mass={rigidBody.mass}
      position={transform.position}
      rotation={transform.rotation as [number, number, number]}
      restitution={Math.min(rigidBody.restitution * restitutionScale, 1.0)}
      friction={rigidBody.friction}
      linearDamping={drag}
      angularDamping={drag * 0.5}
      linearVelocity={velocity?.linearVelocity ?? [0, 0, 0]}
      angularVelocity={velocity?.angularVelocity ?? [0, 0, 0]}
      colliders={false} // Manual Collider management — no auto-generation
      // 仅在显示力矢量时启用接触力事件（否则 Rapier 每步为所有接触计算 totalForce）
      onContactForce={showForceVectors ? handleContactForce : undefined}
    >
      {/* Collider — determines physics behavior */}
      {renderCollider}

      {/* Visual mesh — pure rendering; Rapier auto-syncs transforms */}
      {/* userData.entityId：虚影放置 raycast 过滤用（F3） */}
      {collider.shape === 'doubleArc' && doubleArcGeometries ? (
        // 双弧圆轨道：内/外两条环带各一个 mesh（同一材质），点击任一即选中
        <group onClick={handleClick} onPointerOver={handlePointerOver} onPointerOut={handlePointerOut}>
          <mesh castShadow receiveShadow geometry={doubleArcGeometries.inner} userData={{ entityId: entity.id }}>
            <EntitySurfaceMaterial material={material} glow={glowProps} surface={quality.surface} />
            {/* 描边必须挂在持有 geometry 的 mesh 下（drei Outlines 只识别 parent.geometry） */}
            {isSelected && quality.outlines && (
              <Outlines
                thickness={OUTLINE_THICKNESS}
                color={HOLO_HDR}
                screenspace={false}
                transparent
                opacity={OUTLINE_OPACITY}
                angle={Math.PI}
              />
            )}
          </mesh>
          <mesh castShadow receiveShadow geometry={doubleArcGeometries.outer} userData={{ entityId: entity.id }}>
            <EntitySurfaceMaterial material={material} glow={glowProps} surface={quality.surface} />
            {isSelected && quality.outlines && (
              <Outlines
                thickness={OUTLINE_THICKNESS}
                color={HOLO_HDR}
                screenspace={false}
                transparent
                opacity={OUTLINE_OPACITY}
                angle={Math.PI}
              />
            )}
          </mesh>
        </group>
      ) : (
        <mesh
          castShadow
          receiveShadow
          onClick={handleClick}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
          userData={{ entityId: entity.id }}
          {...(customGeometry ? { geometry: customGeometry } : {})}
        >
          {!customGeometry && renderGeometry}
          <EntitySurfaceMaterial material={material} glow={glowProps} surface={quality.surface} />
          {/* Selection highlight outline — D-07, UI-SPEC Panel 4 */}
          {isSelected && quality.outlines && (
            <Outlines
              thickness={OUTLINE_THICKNESS}
              color={HOLO_HDR}        // Sci-fi Lab 全息青（HDR，供 Bloom 拾取边缘光）
              screenspace={false}     // World-space line width (consistent thickness)
              transparent
              opacity={OUTLINE_OPACITY}
              angle={Math.PI}         // Full-angle edge detection
            />
          )}
        </mesh>
      )}

      {/* 传送带运动方向可视化（含 conveyorBelt 组件时；随 RigidBody 位姿跟随） */}
      {conveyorBelt && collider?.shape === 'cuboid' && (
        <ConveyorBeltVisual
          speed={conveyorBelt.speed}
          halfWidth={collider.params.halfWidth ?? 1}
          halfDepth={collider.params.halfDepth ?? 1}
          halfHeight={collider.params.halfHeight ?? 0.15}
          color={material.color}
          onClick={handleClick}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
        />
      )}
    </RigidBody>
  );
}

// entity 在编辑时只替换被修改的那一个，其余实体引用不变 → 父级 re-render 可跳过未变实体
export default memo(
  EntityRenderer,
  (a, b) => a.entity === b.entity && a.isSelected === b.isSelected && a.onSelect === b.onSelect,
);
