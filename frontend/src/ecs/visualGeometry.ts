/**
 * visualGeometry — 纯视觉几何工具（不参与碰撞）
 *
 * ExtrudeGeometry / ConvexGeometry 输出的是非索引几何，法线为逐三角形平面法线，
 * 圆弧/车削曲面会呈现硬折面。这里只重算法线并转为索引几何：
 * - 碰撞仍然使用 computeArcWedges / computeDoubleArcWedges / computeHullPoints 的原始顶点集；
 * - 索引几何还能避免 drei <Outlines angle> 对非索引父几何的原地法线改写。
 */
import type { BufferGeometry } from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 平滑夹角小于 crease 的相邻面法线，并把结果转为索引几何。
 *
 * 调用方拥有返回值，负责在几何身份变化/卸载时 dispose；传入的临时几何在此释放。
 * 注意：toCreasedNormals 对非索引输入会原地修改并返回同一对象，
 * 因此必须等 mergeVertices 复制完成后再释放。
 */
export function smoothCreased(geo: BufferGeometry, crease = Math.PI / 3): BufferGeometry {
  const creased = toCreasedNormals(geo, crease);
  const out = mergeVertices(creased);
  if (creased !== geo) geo.dispose();
  creased.dispose();
  return out;
}
