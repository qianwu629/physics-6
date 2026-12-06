/**
 * 轨道链(设计文档 §5「连接点拼接」)。
 *
 * 编译期把端点相连(位置容差内)的段按邻接关系串成有序链,
 * 物体在链上只有一个全局弧长坐标 q;段间平滑连接只传速率,无能量损失。
 *
 * 方向处理:链的 +q 方向 = 起始段的原生方向;后续段按连接关系决定正反向
 * (flip)。flip 时切向取反、法向不变(法向是几何属性)。
 */
import { type Kinem, type Segment } from './segments';
import type { Vec2 } from './types';

export interface OrientedSeg {
  seg: Segment;
  /** true = 沿该段原生反方向遍历 */
  flip: boolean;
  /** 该段在链上的全局 q 起点 */
  offset: number;
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Chain {
  readonly segs: OrientedSeg[];
  readonly length: number;

  constructor(list: Array<{ seg: Segment; flip: boolean }>) {
    // 允许空链(纯自由粒子场景没有轨道):length = 0,kinematics/ends 不可调用
    let offset = 0;
    this.segs = list.map(({ seg, flip }) => {
      const o = { seg, flip, offset };
      offset += seg.length;
      return o;
    });
    this.length = offset;
  }

  /** 全局 q → 运动学 + 所在段。q 会被夹取到 [0, length](试积可略越界,事件负责精确切分)。 */
  kinematics(q: number): Kinem & { index: number; localS: number } {
    if (this.segs.length === 0) throw new Error('空链无运动学(自由粒子场景不经过链)');
    const qc = Math.min(Math.max(q, 0), this.length);
    let index = this.segs.length - 1;
    for (let i = 0; i < this.segs.length; i++) {
      const o = this.segs[i];
      if (qc < o.offset + o.seg.length || i === this.segs.length - 1) {
        index = i;
        break;
      }
    }
    const o = this.segs[index];
    const localRaw = qc - o.offset;
    const localS = o.flip ? o.seg.length - localRaw : localRaw;
    const k = o.seg.nativeKin(localS);
    return {
      pos: k.pos,
      tangent: o.flip ? [-k.tangent[0], -k.tangent[1]] : k.tangent,
      normal: k.normal, // 法向几何属性,不翻转
      index,
      localS,
    };
  }

  /** 内部接缝的全局 q(升序) */
  joints(): number[] {
    return this.segs.slice(1).map((o) => o.offset);
  }

  /** 两端点位置 [起点, 终点] */
  ends(): [Vec2, Vec2] {
    return [this.kinematics(0).pos, this.kinematics(this.length).pos];
  }
}

/**
 * 从结构集合中构建包含 startId 的链。
 * 邻接 = 两端点距离 < tol;分叉(一个端点接两段以上)抛出中文错误。
 * 返回链与被链使用的结构 id 集合。
 */
export function buildChain(
  all: Segment[],
  startId: string,
  tol = 1e-3,
): { chain: Chain; used: Set<string> } {
  const byId = new Map(all.map((s) => [s.id, s]));
  const start = byId.get(startId);
  if (!start) throw new Error(`init 引用的结构「${startId}」不存在`);

  /** 在候选池中找与点 p 相连的段及其接入端(0=该段起点接入,1=终点接入) */
  const findAttach = (p: Vec2, exclude: Set<string>): { seg: Segment; end: 0 | 1 } | null => {
    let hit: { seg: Segment; end: 0 | 1 } | null = null;
    for (const seg of all) {
      if (exclude.has(seg.id)) continue;
      for (const end of [0, 1] as const) {
        if (dist(seg.endpoints[end], p) <= tol) {
          if (hit) throw new Error(`结构「${seg.id}」与「${hit.seg.id}」在同一位置分叉,暂不支持分叉轨道`);
          hit = { seg, end };
        }
      }
    }
    return hit;
  };

  // 从起始段向「终点方向」延伸
  const forward: Array<{ seg: Segment; flip: boolean }> = [{ seg: start, flip: false }];
  const used = new Set<string>([start.id]);
  let tail = start.endpoints[1];
  for (;;) {
    const hit = findAttach(tail, used);
    if (!hit) break;
    // 接入端是起点 → 正向;接入端是终点 → 反向
    const flip = hit.end === 1;
    forward.push({ seg: hit.seg, flip });
    used.add(hit.seg.id);
    tail = hit.seg.endpoints[flip ? 0 : 1];
  }

  // 从起始段向「起点方向」延伸
  const backward: Array<{ seg: Segment; flip: boolean }> = [];
  let head = start.endpoints[0];
  for (;;) {
    const hit = findAttach(head, used);
    if (!hit) break;
    // 该段终点接入链头 → 正向;起点接入 → 反向(沿链方向先走该段终点→起点)
    const flip = hit.end === 0;
    backward.push({ seg: hit.seg, flip });
    used.add(hit.seg.id);
    head = hit.seg.endpoints[flip ? 1 : 0];
  }

  return { chain: new Chain([...backward.reverse(), ...forward]), used };
}
