/**
 * 状态向量布局表(编译期按场景动态生成,替代旧的固定 15 维布局)。
 *
 * 分配规则:
 *   每个运动物体(mobile):位置槽 [q, fx, fy] + 速度槽 [u, fvx, fvy]
 *     q/u  — 链上广义坐标(链体制);stack 体制时 q 语义为绝对 x;
 *     fx/fy/fvx/fvy — 抛体坐标(其余体制为派生冗余,积分冻结,进入 flight 时经
 *     pack 从 derive 后的 pos/vel 激活,与旧布局同机制)。
 *   木板(board):位置槽 [xb] + 速度槽 [vb]。
 *   全部位置槽在前,速度槽同序紧随其后(nPos = 位置槽总数,兼容半隐式欧拉),
 *   aux 槽(累计耗热/功/电路状态等)殿后。
 *
 * 旧场景(1 滑块 + 可选 1 木板 + 7 基础 aux)产出的槽位序与旧固定布局逐位一致,
 * 既有轨迹/账目不受影响。
 */
export interface ObjectSlots {
  id: string;
  role: 'mobile' | 'board';
  /** 位置槽位索引:mobile = [q, fx, fy];board = [xb] */
  pos: number[];
  /** 速度槽位索引:mobile = [u, fvx, fvy];board = [vb] */
  vel: number[];
}

export interface Layout {
  readonly size: number;
  readonly nPos: number;
  readonly objects: readonly ObjectSlots[];
  readonly byId: ReadonlyMap<string, ObjectSlots>;
  /** aux 槽位键(数组序即槽位序) */
  readonly auxKeys: readonly string[];
  readonly auxIndex: ReadonlyMap<string, number>;
}

/**
 * 基础 aux 槽位(旧布局尾部七槽,所有场景恒定携带):
 * 轨道/传送带/板间/地面摩擦耗热、传送带电机注入功(−WM 入账)、
 * 落地耗热、电场做功(−WF 入账)。后续模块经 extraAux 追加。
 */
export const AUX_BASE_KEYS = [
  'heat:track',
  'heat:belt',
  'heat:stack',
  'heat:ground',
  'work:motor',
  'heat:land',
  'work:field',
] as const;

export function buildLayout(
  mobileIds: readonly string[],
  boardId: string | null,
  extraAux: readonly string[] = [],
): Layout {
  const objects: ObjectSlots[] = [];
  let p = 0;
  for (const id of mobileIds) {
    objects.push({ id, role: 'mobile', pos: [p, p + 1, p + 2], vel: [] });
    p += 3;
  }
  if (boardId !== null) {
    objects.push({ id: boardId, role: 'board', pos: [p], vel: [] });
    p += 1;
  }
  const nPos = p;
  let v = nPos;
  for (const o of objects) {
    const n = o.pos.length;
    o.vel = Array.from({ length: n }, (_, i) => v + i);
    v += n;
  }
  const auxKeys = [...AUX_BASE_KEYS, ...extraAux];
  const auxIndex = new Map(auxKeys.map((k, i) => [k, v + i] as const));
  return {
    size: v + auxKeys.length,
    nPos,
    objects,
    byId: new Map(objects.map((o) => [o.id, o])),
    auxKeys,
    auxIndex,
  };
}
