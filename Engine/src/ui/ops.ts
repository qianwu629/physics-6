/**
 * 场景编辑操作:多物体级联删除、唯一 id 生成。
 * 从 panel(删除按钮)与 main(Delete 键)共用。
 */
import type { SceneDSL } from '../engine/dsl';

/** 删除物体并级联清理其 init 与全部耦合引用(springs/ropes/pendulums/collisions/kicks/couplings) */
export function deleteObject(dsl: SceneDSL, objId: string): void {
  dsl.objects = dsl.objects.filter((o) => o.id !== objId);
  dsl.init = dsl.init.filter((i) => i.obj !== objId);
  if (dsl.springs) dsl.springs = dsl.springs.filter((s) => s.a !== objId && s.b !== objId);
  if (dsl.ropes) dsl.ropes = dsl.ropes.filter((r) => r.a !== objId && r.b !== objId);
  if (dsl.pendulums) dsl.pendulums = dsl.pendulums.filter((p) => p.obj !== objId);
  if (dsl.collisions) dsl.collisions = dsl.collisions.filter((c) => c.a !== objId && c.b !== objId);
  if (dsl.kicks) dsl.kicks = dsl.kicks.filter((k) => k.obj !== objId);
  if (dsl.couplings?.[0]?.top === objId) dsl.couplings = [];
}

/** 生成唯一物体 id:优先裸名(slider/particle),其后 slider2、slider3… */
export function nextObjectId(dsl: SceneDSL, prefix: string): string {
  const ids = new Set(dsl.objects.map((o) => o.id));
  if (!ids.has(prefix)) return prefix;
  for (let k = 2; ; k++) {
    const id = `${prefix}${k}`;
    if (!ids.has(id)) return id;
  }
}

/** 通用唯一 id(弹簧/绳/摆/引力中心/导轨等):prefix1、prefix2… */
export function nextElementId(prefix: string, existing: Set<string>): string {
  for (let k = 1; ; k++) {
    const id = `${prefix}${k}`;
    if (!existing.has(id)) return id;
  }
}
