import { useRef, useMemo, useCallback, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSpringJoint } from '@react-three/rapier';
import { useSimulationStore } from '../store';
import { useRigidBodyRefRegistry } from './RigidBodyRefContext';
import type { Entity, SpringConstraintComponent } from '../ecs/types';

/** 弹簧几何重建频率上限（20Hz）与最小位移阈值（米） */
const SPRING_UPDATE_INTERVAL = 1 / 20;
const SPRING_MOVE_EPS = 1e-3;

interface SpringRendererProps {
  entity: Entity;
  isSelected: boolean;
  onSelect: (id: string) => void;
}

/**
 * Generate helix points between two positions in world space.
 * Coils are distributed along the direction vector.
 */
function generateHelixPoints(
  posA: THREE.Vector3,
  posB: THREE.Vector3,
  coils: number,
  radius: number,
): THREE.Vector3[] {
  const dir = new THREE.Vector3().subVectors(posB, posA);
  const length = dir.length();
  if (length < 0.001) return [posA.clone(), posB.clone()];

  const points: THREE.Vector3[] = [];
  // 12 segments/圈足够平滑，同时显著降低每帧重建顶点数
  const totalSegments = coils * 12;
  dir.normalize();

  // Create orthonormal basis perpendicular to direction
  let perpX: THREE.Vector3;
  if (Math.abs(dir.x) < 0.9) {
    perpX = new THREE.Vector3(1, 0, 0).cross(dir).normalize();
  } else {
    perpX = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
  }
  const perpY = new THREE.Vector3().crossVectors(dir, perpX).normalize();

  for (let i = 0; i <= totalSegments; i++) {
    const t = i / totalSegments;
    const centerX = posA.x + dir.x * length * t;
    const centerY = posA.y + dir.y * length * t;
    const centerZ = posA.z + dir.z * length * t;

    const angle = t * Math.PI * 2 * coils;
    const offsetX = perpX.x * Math.cos(angle) * radius + perpY.x * Math.sin(angle) * radius;
    const offsetY = perpX.y * Math.cos(angle) * radius + perpY.y * Math.sin(angle) * radius;
    const offsetZ = perpX.z * Math.cos(angle) * radius + perpY.z * Math.sin(angle) * radius;

    points.push(
      new THREE.Vector3(centerX + offsetX, centerY + offsetY, centerZ + offsetZ),
    );
  }

  return points;
}

/**
 * SpringRenderer — 弹簧约束可视化组件
 *
 * 职责:
 * 1. 从 RigidBodyRefContext 获取 entityA/entityB 的物理体引用
 * 2. 创建 Rapier useSpringJoint 约束
 * 3. 每帧生成 helix TubeGeometry 连接两个锚点
 * 4. 选中时高亮（蓝色 tube）
 */
export default function SpringRenderer({ entity, isSelected, onSelect }: SpringRendererProps) {
  const constraintComp = entity.components.get('constraint') as SpringConstraintComponent;
  // 防御：非 spring 约束（fixed/revolute/spherical）不应挂载本组件（Scene3D 按 kind 分发）
  if (constraintComp.kind !== 'spring') return null;
  const { getRef } = useRigidBodyRefRegistry();

  const tubeRef = useRef<THREE.Mesh>(null);
  const isRunning = useSimulationStore((s) => s.isRunning);
  const lastUpdateRef = useRef(0);
  const prevPosRef = useRef({ a: new THREE.Vector3(), b: new THREE.Vector3() });

  // Get rigid body refs for the two endpoints
  const bodyARef = getRef(constraintComp.entityAId);
  const bodyBRef = getRef(constraintComp.entityBId);

  const params = constraintComp.params;

  // ── useSpringJoint: 创建物理约束 ──
  // FIX: useSpringJoint → useImpulseJoint 内部直接访问 body1.current，
  // 若传递 null 则触发 "Cannot read properties of null (reading 'current')".
  // 用 dummyRef 替代 null，保证 .current 访问安全（值为 null，条件判断失败，不会创建 joint）。
  const dummyRef = useRef<any>(null);
  useSpringJoint(
    bodyARef || dummyRef,
    bodyBRef || dummyRef,
    [
      [0, 0, 0], // anchorA — 相对 bodyA 的局部坐标
      [0, 0, 0], // anchorB — 相对 bodyB 的局部坐标
      params.restLength,
      params.stiffness,
      params.damping,
    ],
  );

  // Compute initial geometry for the static mesh
  const initialPoints = useMemo(() => {
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(0, params.restLength, 0);
    return generateHelixPoints(a, b, 8, 0.05);
  }, [params.restLength]);

  const initialCurve = useMemo(() => {
    return new THREE.CatmullRomCurve3(initialPoints);
  }, [initialPoints]);

  // 初始几何只创建一次（原先写在 render 里，每次 re-render 都会泄漏一个 TubeGeometry）
  const initialGeometry = useMemo(
    () => new THREE.TubeGeometry(initialCurve, 64, 0.03, 6, false),
    [initialCurve],
  );
  useEffect(() => () => initialGeometry.dispose(), [initialGeometry]);

  // ── 限频重建 tube 几何：20Hz + 位移阈值 + 暂停冻结 ──
  const geometryRef = useRef<THREE.TubeGeometry | null>(null);

  useFrame((state) => {
    if (!tubeRef.current) return;
    if (!isRunning) return; // 暂停时几何保持上一帧
    const now = state.clock.elapsedTime;
    if (now - lastUpdateRef.current < SPRING_UPDATE_INTERVAL) return;

    const posA = prevPosRef.current.a;
    const posB = prevPosRef.current.b;
    let nextA = posA;
    let nextB = posB;

    // Try to get positions from rigid body refs
    if (bodyARef?.current) {
      const t = bodyARef.current.translation();
      nextA = new THREE.Vector3(t.x, t.y, t.z);
    } else {
      nextA = new THREE.Vector3(0, 0, 0);
    }
    if (bodyBRef?.current) {
      const t = bodyBRef.current.translation();
      nextB = new THREE.Vector3(t.x, t.y, t.z);
    } else {
      nextB = new THREE.Vector3(0, -params.restLength, 0);
    }

    // 位移不足则跳过几何重建
    if (now > 0 && posA.distanceTo(nextA) < SPRING_MOVE_EPS && posB.distanceTo(nextB) < SPRING_MOVE_EPS) {
      return;
    }
    posA.copy(nextA);
    posB.copy(nextB);
    lastUpdateRef.current = now;

    const dist = posA.distanceTo(posB);

    // Dynamic coil count: more coils when compressed, fewer when stretched
    const coils = Math.max(3, Math.min(16, Math.round(8 * (params.restLength / Math.max(dist, 0.1)))));

    const helixPoints = generateHelixPoints(posA, posB, coils, 0.06);
    const curve = new THREE.CatmullRomCurve3(helixPoints);
    const nextGeo = new THREE.TubeGeometry(
      curve,
      Math.min(helixPoints.length * 2, 256),
      0.03,
      6,
      false,
    );

    geometryRef.current?.dispose();
    geometryRef.current = nextGeo;
    tubeRef.current.geometry = nextGeo;
  });
  useEffect(() => () => geometryRef.current?.dispose(), []);

  const handleClick = useCallback(
    (e: any) => {
      e.stopPropagation();
      onSelect(entity.id);
    },
    [entity.id, onSelect],
  );

  return (
    <mesh ref={tubeRef} onClick={handleClick} geometry={initialGeometry}>
      <meshStandardMaterial
        color={isSelected ? '#29d3e8' : '#4a5a6a'}
        roughness={0.5}
        metalness={0.1}
      />
    </mesh>
  );
}
