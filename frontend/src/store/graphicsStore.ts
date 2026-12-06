/**
 * graphicsStore — 画质分档与自适应降档
 *
 * 目标设备: Intel i3-10100 + UHD 630 + 1080p。核显的主要瓶颈是填充率:
 * 后处理 MSAA/Bloom、阴影采样、DPR、PBR 片元成本。
 *
 * 策略:
 * - 首次启动按 WebGL renderer 字符串做保守检测（Intel 核显 / 移动 GPU → low）；
 * - 运行时只自动「降档」（FPS 持续低于阈值），不自动升档，避免反复重编译抖动；
 * - 用户可在环境面板手动覆盖并持久化。
 *
 * 注意: 物理语义与画质无关，任何档位都不改变 Rapier 的步进/碰撞参数。
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityPreset {
  /** Canvas dpr（数字=固定比例；数组=夹取范围） */
  dpr: number | [number, number];
  composer: {
    bloom: boolean;
    bloomLevels: number;
    bloomIntensity: number;
  };
  environment: {
    enabled: boolean;
    resolution: number;
    intensity: number;
  };
  shadows: {
    enabled: boolean;
    type: 'soft' | 'percentage' | 'basic';
    mapSize: number;
  };
  surface: {
    physical: boolean;
    clearcoat: number;
    iridescence: number;
  };
  ground: 'standard' | 'lambert';
  outlines: boolean;
  stars: number;
  gridFadeDistance: number;
  /** 矢量箭头数值标签（sprite）是否显示 */
  vectorLabels: boolean;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  high: {
    dpr: [1, 1.5],
    composer: { bloom: true, bloomLevels: 8, bloomIntensity: 0.85 },
    environment: { enabled: true, resolution: 256, intensity: 0.45 },
    shadows: { enabled: true, type: 'soft', mapSize: 2048 },
    surface: { physical: true, clearcoat: 0.55, iridescence: 0.18 },
    ground: 'standard',
    outlines: true,
    stars: 3000,
    gridFadeDistance: 120,
    vectorLabels: true,
  },
  medium: {
    dpr: [1, 1.2],
    composer: { bloom: true, bloomLevels: 5, bloomIntensity: 0.7 },
    environment: { enabled: true, resolution: 128, intensity: 0.3 },
    shadows: { enabled: true, type: 'percentage', mapSize: 1024 },
    surface: { physical: true, clearcoat: 0.25, iridescence: 0 },
    ground: 'standard',
    outlines: true,
    stars: 2000,
    gridFadeDistance: 90,
    vectorLabels: true,
  },
  low: {
    // 固定 0.8：1080p dpr=1 时也能真正降低内部渲染分辨率
    dpr: 0.8,
    composer: { bloom: false, bloomLevels: 3, bloomIntensity: 0 },
    environment: { enabled: false, resolution: 64, intensity: 0 },
    shadows: { enabled: true, type: 'basic', mapSize: 1024 },
    surface: { physical: false, clearcoat: 0, iridescence: 0 },
    ground: 'lambert',
    outlines: false,
    stars: 1000,
    gridFadeDistance: 70,
    vectorLabels: false,
  },
};

/** 保守的初始档位检测（只在首次启动/无持久化时使用） */
export function detectQualityTier(): QualityTier {
  if (typeof window === 'undefined') return 'high';
  // jsdom/测试环境没有 WebGL；用 high 保持既有测试断言（Environment/Bloom）
  if (/jsdom/i.test(navigator.userAgent)) return 'high';
  // e2e 自动化：固定 high，保证截图基线可复现；可用 ?quality=low 覆盖
  if (navigator.webdriver && !new URLSearchParams(location.search).get('quality')) return 'high';

  // URL 手动覆盖：?quality=high|medium|low
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced === 'high' || forced === 'medium' || forced === 'low') return forced;

  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'high'; // 无 WebGL 时应用无法渲染，交给上层错误处理
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    // 用完立即释放临时 context，避免占用浏览器有限的 WebGL context 配额
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    // 软件光栅化（SwiftShader/llvmpipe）与移动 GPU / Intel 核显：直接低档
    if (/swiftshader|llvmpipe|software rasterizer/i.test(renderer)) return 'low';
    if (/UHD|HD Graphics|Iris|Intel.*Graphics|Mali|Adreno|PowerVR/i.test(renderer)) return 'low';
    if (/RTX|GeForce GTX|Radeon RX|Apple M|Arc\(TM\)/i.test(renderer)) return 'high';
  } catch {
    // 忽略：回退到 CPU 核数判断
  }

  const cores = navigator.hardwareConcurrency ?? 4;
  return cores <= 4 ? 'low' : 'medium';
}

function lowerTier(tier: QualityTier): QualityTier {
  return tier === 'high' ? 'medium' : 'low';
}

interface GraphicsState {
  tier: QualityTier;
  /** true = 允许 FPS 持续低时自动降档（只降不升） */
  auto: boolean;
  setTier: (tier: QualityTier) => void;
  setAuto: (auto: boolean) => void;
  autoDowngrade: () => void;
}

export const useGraphicsStore = create<GraphicsState>()(
  persist(
    (set, get) => ({
      tier: detectQualityTier(),
      auto: true,
      setTier: (tier) => set({ tier }),
      setAuto: (auto) => set({ auto }),
      autoDowngrade: () => {
        const { tier, auto } = get();
        if (!auto || tier === 'low') return;
        set({ tier: lowerTier(tier) });
      },
    }),
    { name: 'physis-graphics' },
  ),
);

export function useQualityPreset(): QualityPreset {
  return QUALITY_PRESETS[useGraphicsStore((s) => s.tier)];
}
