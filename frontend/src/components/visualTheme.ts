/**
 * visualTheme — Sci-fi Lab 三维视觉常量（单一事实来源）
 *
 * 发光/描边/材质层次统一从这里取值，避免各渲染器参数漂移。
 * 注意：HDR 颜色分量 > 1，用于越过 Bloom luminanceThreshold=1；
 * three 在 linear working space 中不会 clamp 颜色分量，>1 的部分会进入 HDR buffer 供 Bloom 拾取。
 */
import { Color } from 'three';

/** Sci-fi Lab 全息青（UI / 描边 / 网格强调色） */
export const HOLO_CYAN = '#29d3e8';

/**
 * 选中描边用的 HDR 青白（同时用于需要在 Bloom 下发光的高亮几何）。
 * Rec709 线性亮度 ≈ 1.2×0.2126 + 2.6×0.7152 + 2.9×0.0722 ≈ 2.35 > 1：
 * - 越过 Bloom luminanceThreshold=1，产生边缘辉光；
 * - 比 #29d3e8 更亮、偏白，避免与同色系的青色网格融在一起而"隐形"。
 * 只给描边等细几何使用：整块表面用 HDR 会被 ACES 推向白色、丢失本体色。
 */
export const HOLO_HDR = new Color(1.2, 2.6, 2.9);

/**
 * 透明材质 / 传送带挡条等用的 HDR 青：alpha 混合会乘 opacity，
 * 0.75 不透明度下混合后线性亮度仍 ≈ 1.4 > 1，保证辉光可见。
 */
export const HOLO_HDR_TRANSLUCENT = new Color(0.09, 2.3, 2.9);

/** 常态自发光强度：保留受光面/背光面的明暗层次 */
export const IDLE_EMISSIVE = 0.15;

/** hover 自发光强度：轻微提亮作为可点击反馈 */
export const HOVER_EMISSIVE = 0.28;

/** 选中描边线宽（world-space） */
export const OUTLINE_THICKNESS = 0.28;

/** 选中描边不透明度 */
export const OUTLINE_OPACITY = 0.8;
