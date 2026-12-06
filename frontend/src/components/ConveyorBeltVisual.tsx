/**
 * ConveyorBeltVisual — 真实感传送带可视化
 *
 * 结构（全部是纯视觉，物理驱动仍由 ConveyorBeltSystem/conveyorCalc 负责）：
 * - 带面：深色橡胶底 + 发光挡条（程序化 DataTexture，作为 map + emissiveMap）
 * - 两端滚筒：金属圆柱，随带速同步旋转（InstancedMesh ×2）
 * - 两侧侧梁/护栏：深色金属框（InstancedMesh ×2）
 *
 * 运动表现：
 * - 带面纹理由 texture.offset.x 随 speed 积分滚动（局部 +X 为带速方向）
 * - 滚筒绕局部 +Z 旋转，ω = -speed / r（顶部线速度与带面同向）
 * - 暂停（!isRunning）或 speed=0 时冻结
 *
 * 尺寸约定：halfWidth = 局部 X（运动方向）半长，halfDepth = 局部 Z（带宽）半宽。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useSimulationStore } from '../store';
import { HOLO_HDR_TRANSLUCENT } from './visualTheme';
import {
  CLEATS_PER_TILE,
  beltRepeatX,
  beltScrollOffset,
  beltVisualDims,
  rollerAngleDelta,
} from './conveyorVisualMath';

const TEX_SIZE = 128;
const CLEAT_PX = TEX_SIZE / CLEATS_PER_TILE; // 32

// ── 程序化像素数据（模块级共享，纯 CPU，测试/SSR 安全） ──

function buildBeltAlbedoData(): Uint8Array {
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const i = (y * TEX_SIZE + x) * 4;
      // 深色橡胶底 + 轻微纵向织纹
      const weave = y % 8 < 4 ? 3 : -3;
      let r = 27 + weave;
      let g = 37 + weave;
      let b = 43 + weave;
      const phase = x % CLEAT_PX;
      if (phase < 7) {
        // 挡条凹槽
        r = 12;
        g = 17;
        b = 21;
      } else if (phase < 9) {
        // 挡条高光唇边
        r = 46;
        g = 62;
        b = 72;
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

function buildBeltEmissiveData(): Uint8Array {
  // 黑底：只有挡条像素发光，避免整块带面越过 Bloom 阈值
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const i = (y * TEX_SIZE + x) * 4;
      const phase = x % CLEAT_PX;
      let v = 0;
      if (phase >= 10 && phase <= 18) {
        const t = 1 - Math.abs(phase - 14) / 4; // 中心最亮
        v = Math.round(40 + 215 * Math.max(0, t));
      }
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}

function buildRollerData(): Uint8Array {
  // 黑底 + 轴向亮纹：滚筒转动时肉眼可见
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const i = (y * TEX_SIZE + x) * 4;
      let v = 0;
      if (x % 16 < 3) v = Math.floor(x / 16) % 2 === 0 ? 220 : 90;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}

const BELT_ALBEDO_DATA = buildBeltAlbedoData();
const BELT_EMISSIVE_DATA = buildBeltEmissiveData();
const ROLLER_DATA = buildRollerData();

// ── 模块级共享资源（有界单例，故意不随实体卸载 dispose） ──
// 单位几何：尺寸变化只改实例矩阵/纹理 repeat，不重建 geometry。
const UNIT_DECK = new THREE.PlaneGeometry(1, 1);
UNIT_DECK.rotateX(-Math.PI / 2); // 法线 +Z → +Y，UV u 仍沿局部 +X
const UNIT_ROLLER = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false);
UNIT_ROLLER.rotateX(Math.PI / 2); // 轴 +Y → +Z
const UNIT_RAIL = new THREE.BoxGeometry(1, 1, 1);

function configureTexture(tex: THREE.Texture, anisotropy = 1) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
}

const ROLLER_TEXTURE = new THREE.DataTexture(ROLLER_DATA, TEX_SIZE, TEX_SIZE);
configureTexture(ROLLER_TEXTURE, 4);

const ROLLER_MATERIAL = new THREE.MeshStandardMaterial({
  color: '#4b5a64',
  metalness: 0.9,
  roughness: 0.32,
  emissive: HOLO_HDR_TRANSLUCENT,
  emissiveMap: ROLLER_TEXTURE,
  emissiveIntensity: 0.9,
});

interface ConveyorBeltVisualProps {
  speed: number;      // 带速 (m/s)，负值 = 局部 −X
  halfWidth: number;  // 带半长（运动方向）
  halfDepth: number;  // 带宽半宽（局部 Z）
  halfHeight: number; // 带半高（顶面 = +halfHeight）
  color?: string;     // 实体颜色（用于侧梁/橡胶底染色，保留颜色识别）
  onClick?: (e: any) => void;
  onPointerOver?: (e: any) => void;
  onPointerOut?: (e: any) => void;
}

export default function ConveyorBeltVisual({
  speed,
  halfWidth,
  halfDepth,
  halfHeight,
  color = '#202b33',
  onClick,
  onPointerOver,
  onPointerOut,
}: ConveyorBeltVisualProps) {
  const isRunning = useSimulationStore((s) => s.isRunning);
  const gl = useThree((s) => s.gl);

  const valid =
    Number.isFinite(halfWidth) &&
    halfWidth > 0 &&
    Number.isFinite(halfHeight) &&
    halfHeight > 0 &&
    Number.isFinite(halfDepth) &&
    halfDepth > 0;

  const hw = valid ? halfWidth : 1e-3;
  const hh = valid ? halfHeight : 1e-3;
  const hd = valid ? halfDepth : 1e-3;

  const dims = useMemo(() => beltVisualDims(hw, hh, hd), [hw, hh, hd]);
  const { rollerR, railT, railH, eps, decorate } = dims;
  const repeatX = useMemo(() => beltRepeatX(hw * 2), [hw]);

  const albedoRef = useRef<THREE.DataTexture | null>(null);
  const emissiveRef = useRef<THREE.DataTexture | null>(null);
  const rollerRef = useRef<THREE.InstancedMesh | null>(null);
  const railRef = useRef<THREE.InstancedMesh | null>(null);
  const travelRef = useRef(0); // 带面累计位移 (m)
  const angleRef = useRef(0); // 滚筒累计角 (rad)
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // 每条带的两个 DataTexture 独立配置（repeat/offset 不能共享）。
  // 依赖 valid/repeatX：invalid→valid 或尺寸变化后 refs 才出现，必须重新配置。
  useLayoutEffect(() => {
    const maxAniso = Math.min(8, gl?.capabilities?.getMaxAnisotropy?.() ?? 1);
    for (const tex of [albedoRef.current, emissiveRef.current]) {
      if (!tex) continue;
      configureTexture(tex, maxAniso);
      tex.repeat.set(repeatX, 1);
    }
  }, [gl, valid, repeatX]);

  // 侧梁材质按实体颜色染色（保留传送带颜色识别），随颜色变化重建并释放
  const frameMaterial = useMemo(() => {
    const c = new THREE.Color(color);
    return new THREE.MeshStandardMaterial({
      color: c,
      metalness: 0.72,
      roughness: 0.42,
      emissive: c,
      emissiveIntensity: 0.12,
    });
  }, [color]);
  useEffect(() => () => frameMaterial.dispose(), [frameMaterial]);

  // 橡胶底只做轻微染色（大部分保持深色，避免盖住挡条）
  const deckTint = useMemo(() => {
    const c = new THREE.Color(color);
    c.lerp(new THREE.Color(1, 1, 1), 0.82);
    return c;
  }, [color]);

  // 滚筒：两端各一个实例；顶部与带面相切
  const writeRollers = useCallback(() => {
    const mesh = rollerRef.current;
    if (!mesh || !decorate) return;
    // 滚筒完全收在带长之内，避免两段传送带拼接时端部滚筒互相穿插
    const cx = hw - rollerR;
    const cy = hh - rollerR;
    const len = hd * 1.84;
    for (let i = 0; i < 2; i++) {
      dummy.position.set(i === 0 ? -cx : cx, cy, 0);
      dummy.rotation.set(0, 0, angleRef.current);
      dummy.scale.set(rollerR, rollerR, len);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [decorate, hw, hh, hd, rollerR, dummy]);

  // 侧梁：从 -hh 延伸到 +hh+railH，兼作护栏与机架
  const writeRails = useCallback(() => {
    const mesh = railRef.current;
    if (!mesh || !decorate) return;
    const embed = Math.min(railT * 0.25, 0.002); // 内面嵌入 1-2mm，避免共面 z-fighting
    const z = hd + railT / 2 - embed;
    const y = railH / 2;
    const len = hw * 2;
    const height = hh * 2 + railH;
    for (let i = 0; i < 2; i++) {
      dummy.position.set(0, y, i === 0 ? -z : z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(len, height, railT);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [decorate, hd, hw, hh, railT, railH, rollerR, dummy]);

  useLayoutEffect(() => {
    writeRails();
  }, [writeRails]);

  useLayoutEffect(() => {
    const mesh = rollerRef.current;
    if (mesh) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    writeRollers();
  }, [writeRollers]);

  useFrame((_, delta) => {
    if (!valid || !Number.isFinite(speed) || !isRunning || speed === 0) return;
    const dt = Math.min(delta, 0.05); // 切后台回来防跳变
    travelRef.current += speed * dt;
    const ox = beltScrollOffset(travelRef.current, hw * 2, repeatX);
    if (albedoRef.current) albedoRef.current.offset.x = ox;
    if (emissiveRef.current) emissiveRef.current.offset.x = ox;
    if (decorate) {
      // 角度保持有界，避免长时间运行后数值不可读
      const TWO_PI = Math.PI * 2;
      angleRef.current = (angleRef.current + rollerAngleDelta(speed, rollerR, dt)) % TWO_PI;
      writeRollers();
    }
  });

  if (!valid) return null;

  return (
    <group>
      {/* 带面：单位平面 + 缩放；两个 DataTexture 由 R3F 声明式管理生命周期 */}
      <mesh
        geometry={UNIT_DECK}
        position={[0, hh + eps, 0]}
        scale={[hw * 2, 1, hd * 2]}
        receiveShadow
      >
        <meshStandardMaterial
          color={deckTint}
          emissive={HOLO_HDR_TRANSLUCENT}
          emissiveIntensity={1}
          roughness={0.86}
          metalness={0.06}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        >
          <dataTexture attach="map" args={[BELT_ALBEDO_DATA, TEX_SIZE, TEX_SIZE]} ref={albedoRef} />
          <dataTexture
            attach="emissiveMap"
            args={[BELT_EMISSIVE_DATA, TEX_SIZE, TEX_SIZE]}
            ref={emissiveRef}
          />
        </meshStandardMaterial>
      </mesh>

      {decorate && (
        <>
          <instancedMesh
            ref={rollerRef}
            args={[UNIT_ROLLER, ROLLER_MATERIAL, 2]}
            frustumCulled={false}
            castShadow
          />
          <instancedMesh
            ref={railRef}
            args={[UNIT_RAIL, frameMaterial, 2]}
            frustumCulled={false}
            castShadow
            receiveShadow
          />
        </>
      )}

      {/* 交互代理：覆盖带面/滚筒/侧梁的整体范围。
          滚筒与侧梁伸出 collider 盒之外，仅靠背后的 box mesh 会漏点击；
          visible=false 的 mesh 仍参与 raycast，可稳定接收选中/hover 事件。 */}
      <mesh
        visible={false}
        position={[0, railH / 2, 0]}
        onClick={onClick}
        onPointerOver={onPointerOver}
        onPointerOut={onPointerOut}
      >
        <boxGeometry args={[hw * 2 + rollerR * 0.2, hh * 2 + railH, hd * 2 + railT * 2]} />
      </mesh>
    </group>
  );
}
