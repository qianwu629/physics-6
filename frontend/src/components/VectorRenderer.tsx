import { useCallback, useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  Group,
  Vector3,
  Quaternion,
  CylinderGeometry,
  ConeGeometry,
  MeshBasicMaterial,
  Mesh,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  LinearFilter,
} from 'three';
import { useSimulationStore } from '../store';
import { useVisualizationStore } from '../store/visualizationStore';
import { useQualityPreset } from '../store/graphicsStore';
import { useRigidBodyRefRegistry } from './RigidBodyRefContext';
import { scaleForceToLength, scaleVelocityToLength } from '../utils/vectorScale';
import { getRecentContactForce } from './contactForceStore';
import { computeTotalForce } from '../ecs/forceFieldCalc';
import type { ConstraintComponent, VectorComponent, ForceFieldComponent } from '../ecs/types';

const COLORS = {
  gravity:  '#888888',
  spring:   '#22c55e',
  contact:  '#ef4444',
  drag:     '#eab308',
  field:    '#a855f7',
  net:      '#ffffff',
  velocity: '#29d3e8',  // Sci-fi Lab 全息青
} as const;

const DEFAULT_UP = new Vector3(0, 1, 0);
// 复用的临时对象：避免每箭头每帧 new Vector3/Quaternion
const _dir = new Vector3();
const _quat = new Quaternion();
// 标签纹理上传节流（10Hz 以内，数值肉眼无感）
const LABEL_INTERVAL_MS = 100;

// ── 数值标注 sprite（箭头旁实时显示大小）──

interface TextSpriteHandle {
  sprite: Sprite;
  setText: (t: string) => void;
  dispose: () => void;
}

function makeTextSprite(): TextSpriteHandle {
  const canvas = document.createElement('canvas');
  // 小纹理即可：标签在屏幕上很小，256×64 → 128×32 省一半上传带宽
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  const material = new SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new Sprite(material);
  sprite.scale.set(0.9, 0.225, 1);

  const setText = (t: string) => {
    ctx.clearRect(0, 0, 128, 32);
    ctx.fillStyle = 'rgba(5, 5, 17, 0.72)';
    ctx.beginPath();
    ctx.roundRect(0, 0, 128, 32, 6);
    ctx.fill();
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#e8f4ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, 64, 17);
    texture.needsUpdate = true;
  };

  return {
    sprite,
    setText,
    dispose: () => {
      texture.dispose();
      material.dispose();
    },
  };
}

type ForceType = keyof typeof COLORS;

interface ForceEntry {
  type: ForceType;
  direction: [number, number, number];
  magnitude: number;
}

interface ArrowAssets {
  shaftGeo: CylinderGeometry;
  headGeo: ConeGeometry;
  shaftMat: MeshBasicMaterial;
  headMat: MeshBasicMaterial;
}

// 箭头几何/材质按 (颜色, 轴径, 头径) 共享：场景中只有少数几种力类型，
// 缓存有界（≤ 力类型数），不再为每支箭头重复创建 GPU 资源。
const ARROW_ASSET_CACHE = new Map<string, ArrowAssets>();

function getArrowAssets(color: string, shaftRadius: number, headRadius: number): ArrowAssets {
  const key = `${color}|${shaftRadius}|${headRadius}`;
  let assets = ARROW_ASSET_CACHE.get(key);
  if (!assets) {
    assets = {
      shaftGeo: new CylinderGeometry(shaftRadius, shaftRadius, 1, 8),
      headGeo: new ConeGeometry(headRadius, 1, 12),
      shaftMat: new MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
      headMat: new MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
    };
    ARROW_ASSET_CACHE.set(key, assets);
  }
  return assets;
}

function createArrowGroup(color: string, shaftRadius: number, headRadius: number): Group {
  const assets = getArrowAssets(color, shaftRadius, headRadius);
  const group = new Group();
  group.add(new Mesh(assets.shaftGeo, assets.shaftMat));
  group.add(new Mesh(assets.headGeo, assets.headMat));
  return group;
}

function updateArrowGroup(
  group: Group,
  origin: [number, number, number],
  direction: [number, number, number],
  _shaftRadius: number,
  _headRadius: number,
  length: number,
  label?: string
) {
  if (length < 0.001) {
    group.visible = false;
    return;
  }
  group.visible = true;
  group.position.set(origin[0], origin[1], origin[2]);

  // 复用 scratch 向量/四元数，避免每箭头每帧分配
  _dir.set(direction[0], direction[1], direction[2]).normalize();
  _quat.setFromUnitVectors(DEFAULT_UP, _dir);
  group.quaternion.copy(_quat);

  const shaftLength = length * 0.75;
  const headLength = length * 0.25;

  const shaft = group.children[0] as Mesh;
  const head = group.children[1] as Mesh;

  if (shaft && head) {
    shaft.scale.y = shaftLength;
    shaft.position.set(0, shaftLength / 2, 0);
    head.position.set(0, shaftLength + headLength / 2, 0);
    head.scale.y = headLength;
  }

  // 数值标注：第 3 个 child 为 label sprite（惰性创建，billboard 面向相机）
  let labelSprite = group.children[2] as Sprite | undefined;
  if (label) {
    if (!labelSprite) {
      const handle = makeTextSprite();
      group.userData.labelHandle = handle;
      labelSprite = handle.sprite;
      group.add(labelSprite);
    }
    labelSprite.visible = true;
    labelSprite.position.set(0, length + 0.18, 0);
    // 文本变化才重绘，且限制到 10Hz：避免每帧 canvas 重绘 + 纹理上传
    const now = performance.now();
    const lastAt = (group.userData.lastLabelAt as number | undefined) ?? 0;
    if (group.userData.lastLabel !== label && now - lastAt >= LABEL_INTERVAL_MS) {
      group.userData.lastLabel = label;
      group.userData.lastLabelAt = now;
      (group.userData.labelHandle as TextSpriteHandle).setText(label);
    }
  } else if (labelSprite) {
    labelSprite.visible = false;
  }
}

export function VectorRenderer() {
  const selectedId = useSimulationStore((s) => s.selectedEntityId);
  const isRunning = useSimulationStore((s) => s.isRunning);
  const showVelocityVectors = useVisualizationStore((s) => s.showVelocityVectors);
  const showForceVectors = useVisualizationStore((s) => s.showForceVectors);
  const vectorDisplayMode = useVisualizationStore((s) => s.vectorDisplayMode);
  const arrowScale = useVisualizationStore((s) => s.arrowScale);
  const labelsEnabled = useQualityPreset().vectorLabels;
  const { getRef } = useRigidBodyRefRegistry();

  const rootGroupRef = useRef<Group>(null);

  // 每实体按力类型持有箭头组：类型集合变化时复用已有组，避免每帧重建
  const arrowGroupsRef = useRef<Map<string, Map<ForceType, Group>>>(new Map());
  const arrowDataRef = useRef<
    Map<
      string,
      {
        velocity: { dir: [number, number, number]; len: number; speed: number } | null;
        forces: ForceEntry[];
      }
    >
  >(new Map());

  // ── 100Hz 固定刷新（脱离渲染帧率）──
  // 低帧率场景下若只在 useFrame 里重算，箭头数据会跟着掉到 30/60Hz；
  // 用 10ms 定时器保证数据刷新目标 100Hz，渲染仍按屏幕帧率消费最新数据。
  const recalcArrowData = useCallback(() => {
    if (!rootGroupRef.current) return;

    // 读取最新 store 快照，避免定时器闭包过期
    const simState = useSimulationStore.getState();
    const entities = simState.entities;
    const environment = simState.environment;
    const selectedId = simState.selectedEntityId;
    const { showVelocityVectors, showForceVectors, vectorDisplayMode } =
      useVisualizationStore.getState();

    arrowDataRef.current.clear();
    if (!showVelocityVectors && !showForceVectors) return; // 两类矢量都关闭时不计算

    const gravityVec = new Vector3(
      environment.gravity[0],
      environment.gravity[1],
      environment.gravity[2]
    );
    const gravityStrength = gravityVec.length();
    const gravityDir = gravityStrength > 0 ? gravityVec.clone().normalize() : new Vector3(0, -1, 0);
    const dragCoeff = environment.drag;

    const springForceMap = new Map<string, ForceEntry[]>();
    const forceFields: ForceFieldComponent[] = [];
    for (const [, entity] of entities) {
      const ff = entity.components.get('forceField') as ForceFieldComponent | undefined;
      if (ff) forceFields.push(ff);
    }

    if (showForceVectors) {
      for (const [, entity] of entities) {
        const constraintComp = entity.components.get('constraint') as
          | ConstraintComponent
          | undefined;
        if (!constraintComp?.params) continue;
        // 矢量力可视化仅针对弹簧（restLength/stiffness 为 spring 专属）
        if (constraintComp.kind !== 'spring') continue;

        const bodyARef = getRef(constraintComp.entityAId);
        const bodyBRef = getRef(constraintComp.entityBId);
        if (!bodyARef?.current || !bodyBRef?.current) continue;

        const posA = bodyARef.current.translation();
        const posB = bodyBRef.current.translation();
        const springDirVec = new Vector3(
          posB.x - posA.x,
          posB.y - posA.y,
          posB.z - posA.z
        );
        const currentLength = springDirVec.length();
        if (currentLength < 0.0001) continue;

        springDirVec.normalize();
        const displacement = currentLength - constraintComp.params.restLength;
        const springMag =
          constraintComp.params.stiffness * Math.abs(displacement);

        const forceA: ForceEntry = {
          type: 'spring',
          direction: [springDirVec.x, springDirVec.y, springDirVec.z],
          magnitude: springMag,
        };
        const forceB: ForceEntry = {
          type: 'spring',
          direction: [-springDirVec.x, -springDirVec.y, -springDirVec.z],
          magnitude: springMag,
        };

        if (!springForceMap.has(constraintComp.entityAId)) {
          springForceMap.set(constraintComp.entityAId, []);
        }
        springForceMap.get(constraintComp.entityAId)!.push(forceA);

        if (!springForceMap.has(constraintComp.entityBId)) {
          springForceMap.set(constraintComp.entityBId, []);
        }
        springForceMap.get(constraintComp.entityBId)!.push(forceB);
      }
    }

    for (const [entityId, entity] of entities) {
      const vecComp = entity.components.get('vector') as
        | VectorComponent
        | undefined;

      const rbRef = getRef(entityId);
      if (!rbRef || !rbRef.current) continue;

      if (vectorDisplayMode === 'selected' && entityId !== selectedId) continue;

      const vel = rbRef.current.linvel();
      const speed = Math.sqrt(vel.x ** 2 + vel.y ** 2 + vel.z ** 2);
      const mass = rbRef.current.mass();

      const forces: ForceEntry[] = [];

      if (showForceVectors && gravityStrength > 0 && mass > 0) {
        forces.push({
          type: 'gravity',
          direction: [gravityDir.x, gravityDir.y, gravityDir.z],
          magnitude: mass * gravityStrength,
        });
      }

      if (showForceVectors && dragCoeff > 0 && speed > 0.01) {
        forces.push({
          type: 'drag',
          direction: [-vel.x / speed, -vel.y / speed, -vel.z / speed],
          magnitude: dragCoeff * speed,
        });
      }

      if (showForceVectors) {
        const springForces = springForceMap.get(entityId);
        if (springForces) {
          forces.push(...springForces);
        }
      }

      if (showForceVectors) {
        const cf = getRecentContactForce(entityId);
        if (cf && cf.length() > 0.01) {
          forces.push({
            type: 'contact',
            direction: [cf.x, cf.y, cf.z],
            magnitude: cf.length(),
          });
        }
      }

      if (showForceVectors && forceFields.length > 0) {
        const pos = rbRef.current.translation();
        const vel = rbRef.current.linvel();
        const bodyComp = entity.components.get('rigidBody') as { charge?: number } | undefined;
        const bodyCharge = bodyComp?.charge ?? 0;
        const totalFieldForce = computeTotalForce(
          forceFields,
          { x: pos.x, y: pos.y, z: pos.z },
          { x: vel.x, y: vel.y, z: vel.z },
          bodyCharge
        );
        const fieldMag = Math.sqrt(
          totalFieldForce.x ** 2 + totalFieldForce.y ** 2 + totalFieldForce.z ** 2
        );
        if (fieldMag > 0.01) {
          forces.push({
            type: 'field',
            direction: [
              totalFieldForce.x / fieldMag,
              totalFieldForce.y / fieldMag,
              totalFieldForce.z / fieldMag,
            ],
            magnitude: fieldMag,
          });
        }
      }

      let netForce: ForceEntry | null = null;
      if (showForceVectors && forces.length > 0) {
        const net = new Vector3(0, 0, 0);
        for (const f of forces) {
          net.x += f.direction[0] * f.magnitude;
          net.y += f.direction[1] * f.magnitude;
          net.z += f.direction[2] * f.magnitude;
        }
        const netMag = net.length();
        if (netMag > 0.01) {
          net.normalize();
          netForce = {
            type: 'net',
            direction: [net.x, net.y, net.z],
            magnitude: netMag,
          };
        }
      }

      let velocity: { dir: [number, number, number]; len: number; speed: number } | null = null;
      if (showVelocityVectors && vecComp?.showVelocity !== false && speed > 0.01) {
        velocity = {
          dir: [vel.x / speed, vel.y / speed, vel.z / speed],
          len: scaleVelocityToLength(speed),
          speed,
        };
      }

      if (velocity || forces.length > 0 || netForce) {
        const entry = { velocity, forces };
        if (netForce) entry.forces.push(netForce);
        arrowDataRef.current.set(entityId, entry);
      } else {
        arrowDataRef.current.delete(entityId);
      }
    }
  }, [getRef]);

  // 100Hz 定时刷新（10ms）；暂停时只刷新一次，不再空转
  useEffect(() => {
    recalcArrowData(); // 立即刷新一次，避免首帧空数据 / 暂停编辑后仍显示最新箭头
    if (!isRunning) return;
    const timer = window.setInterval(recalcArrowData, 1000 / 100);
    return () => window.clearInterval(timer);
  }, [isRunning, recalcArrowData]);

  useFrame(() => {
    if (!rootGroupRef.current) return;

    const entities = useSimulationStore.getState().entities;
    const activeIds = new Set<string>();

    for (const [entityId, entity] of entities) {
      const vecComp = entity.components.get('vector') as VectorComponent | undefined;
      if (vectorDisplayMode === 'selected' && entityId !== selectedId) continue;

      const rbRef = getRef(entityId);
      if (!rbRef?.current) continue;

      const data = arrowDataRef.current.get(entityId);
      if (!data) continue;

      activeIds.add(entityId);
      const pos = rbRef.current.translation();
      const origin: [number, number, number] = [pos.x, pos.y, pos.z];

      // 实时速度（方向/大小不依赖 100Hz 缓存）
      const velocityShown = showVelocityVectors && vecComp?.showVelocity !== false;
      let velocity = data.velocity;
      if (velocityShown) {
        const vel = rbRef.current.linvel();
        const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
        velocity =
          speed > 0.01
            ? {
                dir: [vel.x / speed, vel.y / speed, vel.z / speed],
                len: scaleVelocityToLength(speed),
                speed,
              }
            : null;
      }

      // 接触力就地更新（避免每帧 map/filter 生成新数组）
      const forces = data.forces;
      if (showForceVectors && vecComp?.showForces !== false) {
        const cf = getRecentContactForce(entityId);
        const contactIdx = forces.findIndex((f) => f.type === 'contact');
        if (cf && cf.length() > 0.01) {
          const contactEntry: ForceEntry = {
            type: 'contact',
            direction: [cf.x, cf.y, cf.z],
            magnitude: cf.length(),
          };
          if (contactIdx >= 0) forces[contactIdx] = contactEntry;
          else forces.push(contactEntry);
        } else if (contactIdx >= 0) {
          forces.splice(contactIdx, 1);
        }
      }

      // 箭头组按力类型复用（类型进入/退出只隐藏/复用，不反复创建）
      let groups = arrowGroupsRef.current.get(entityId);
      if (!groups) {
        groups = new Map();
        arrowGroupsRef.current.set(entityId, groups);
      }
      const used = new Set<ForceType>();

      if (velocity && velocityShown) {
        used.add('velocity');
        let g = groups.get('velocity');
        if (!g) {
          g = createArrowGroup(COLORS.velocity, 0.015, 0.045);
          rootGroupRef.current!.add(g);
          groups.set('velocity', g);
        }
        updateArrowGroup(
          g,
          origin,
          velocity.dir,
          0.015,
          0.045,
          velocity.len * arrowScale,
          labelsEnabled ? `${velocity.speed.toFixed(1)} m/s` : undefined,
        );
      }

      if (showForceVectors && vecComp?.showForces !== false) {
        for (const force of forces) {
          const net = force.type === 'net';
          const shaftR = net ? 0.025 : 0.015;
          const headR = net ? 0.07 : 0.045;
          used.add(force.type);
          let g = groups.get(force.type);
          if (!g) {
            g = createArrowGroup(COLORS[force.type], shaftR, headR);
            rootGroupRef.current!.add(g);
            groups.set(force.type, g);
          }
          updateArrowGroup(
            g,
            origin,
            force.direction,
            shaftR,
            headR,
            scaleForceToLength(force.magnitude) * arrowScale,
            labelsEnabled ? `${force.magnitude.toFixed(1)} N` : undefined,
          );
        }
      }

      // 本帧未使用的箭头隐藏（保留资源，类型回来时复用）
      groups.forEach((g, key) => {
        if (!used.has(key)) g.visible = false;
      });
    }

    // 清理已删除实体（共享几何/材质不释放，只释放每组的标签纹理）
    arrowGroupsRef.current.forEach((groups, id) => {
      if (activeIds.has(id)) return;
      groups.forEach((g) => {
        const handle = g.userData.labelHandle as TextSpriteHandle | undefined;
        handle?.dispose();
        g.removeFromParent();
      });
      arrowGroupsRef.current.delete(id);
    });
  });

  return <group ref={rootGroupRef} />;
}
