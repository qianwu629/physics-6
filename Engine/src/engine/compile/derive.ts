/**
 * 派生:由向量槽位刷新各物体的 pos/vel/structure(每种体制各自解释)。
 * unpack 末尾与事件跃迁后调用。
 */
import type { BasicSimState } from '../types';
import type { Ctx, MobileCtx } from './ctx';

function deriveMobile(ctx: Ctx, mc: MobileCtx, s: BasicSimState): void {
  const b = s.objects.get(mc.id)!;
  const mode = b.mode!;
  if (mode === 'slide' || mode === 'stick' || mode === 'comoving' || mode === 'lockSlide') {
    const k = mc.chain.kinematics(b.s!);
    b.pos = [k.pos[0], k.pos[1]];
    b.vel = [k.tangent[0] * b.v!, k.tangent[1] * b.v!];
    b.structure = mc.chain.segs[k.index].seg.id;
  } else if (mode === 'stack' || mode === 'stackStick' || mode === 'boardOnly') {
    // stack 体制:q 语义为滑块绝对 x(仅 board.topId 物体可进入)
    const board = ctx.board!.info;
    b.pos = [b.s!, board.y];
    b.vel = [b.v!, 0];
    b.structure = board.id;
    const bb = s.objects.get(board.id)!;
    bb.pos = [bb.s!, board.y];
    bb.vel = [bb.v!, 0];
  } else if (mode === 'pendulum') {
    // 摆体制:q = φ(竖直向下起算,逆时针为正),u = ω;pos/vel 由摆长约束派生
    const p = ctx.pendulums.find((pd) => pd.objId === mc.id)!;
    const phi = b.s!;
    const omL = b.v! * p.L;
    b.pos = [p.pivot[0] + p.L * Math.sin(phi), p.pivot[1] - p.L * Math.cos(phi)];
    b.vel = [Math.cos(phi) * omL, Math.sin(phi) * omL];
    b.structure = `pendulum:${p.id}`;
  }
  // flight / done:pos、vel 即向量槽位本身,无需派生
}

export function derive(ctx: Ctx, s: BasicSimState): void {
  for (const mc of ctx.mobiles) deriveMobile(ctx, mc, s);
}
