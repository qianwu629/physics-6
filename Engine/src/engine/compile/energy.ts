/**
 * 能量账 world 元件:各条目按物体表汇总(单物体场景与旧值一致)。
 * 条目键保持旧名(kinetic / potential / heatTrack / …),新增模块经 extraTerms 追加。
 */
import type { BasicSimState, Component } from '../types';
import { HEAT_COLLISION } from '../collision';
import { gravityPotentialTerms, WORK_KICK } from '../gravity';
import { HEAT_ROPE_SNAP } from '../rope';
import { springPotential } from '../spring';
import type { Ctx } from './ctx';

export function makeWorld(ctx: Ctx): Component<BasicSimState> {
  const { g, board } = ctx;
  /** 摆物体的摆长表(pendulum 体制速率 = |ω|·L,而非 |u|) */
  const pendL = new Map(ctx.pendulums.map((p) => [p.objId, p.L] as const));
  return {
    id: 'world',
    forces: () => new Map(),
    probes: () => [],
    energyTerms: (s) => {
      let kinetic = 0;
      let potential = 0;
      for (const mc of ctx.mobiles) {
        const b = s.objects.get(mc.id)!;
        const mode = b.mode!;
        const speed2 =
          mode === 'flight' || mode === 'done' || mode === 'lockFlight'
            ? b.vel[0] * b.vel[0] + b.vel[1] * b.vel[1]
            : mode === 'pendulum'
              ? b.v! * b.v! * pendL.get(mc.id)! ** 2
              : b.v! * b.v!;
        kinetic += 0.5 * mc.m * speed2;
        if (mc.hasGravity) potential += mc.m * g * b.pos[1];
      }
      if (board) {
        const bb = s.objects.get(board.info.id)!;
        kinetic += 0.5 * board.info.m * bb.v! * bb.v!;
        potential += board.info.m * g * bb.pos[1];
      }
      const terms: Record<string, number> = {
        kinetic,
        potential,
        heatTrack: s.extra.get('heat:track')![0],
        heatBelt: s.extra.get('heat:belt')![0],
        heatStack: s.extra.get('heat:stack')![0],
        heatGround: s.extra.get('heat:ground')![0],
        heatLand: s.extra.get('heat:land')![0],
        motorWork: -s.extra.get('work:motor')![0],
        fieldWork: -s.extra.get('work:field')![0],
      };
      // 碰撞耗热(无碰撞场景无此槽)
      if (s.extra.has(HEAT_COLLISION)) terms.heatCollision = s.extra.get(HEAT_COLLISION)![0];
      // 绷紧冲量耗热(无绳场景无此槽)
      if (s.extra.has(HEAT_ROPE_SNAP)) terms.heatRopeSnap = s.extra.get(HEAT_ROPE_SNAP)![0];
      // 弹性势能:位置的函数,直接入账(每弹簧一条,无 aux 槽)
      for (const sp of ctx.springs) terms[`spring:${sp.id}`] = springPotential(sp, s);
      // 引力势能:位置的函数(gravPotential:<centerId> / gravPotential:pair,无引力节为空)
      Object.assign(terms, gravityPotentialTerms(ctx, s));
      // 变轨冲量注入功(无冲量场景无此槽)
      if (s.extra.has(WORK_KICK)) terms.kickWork = -s.extra.get(WORK_KICK)![0];
      // 导轨电路:焦耳热(累计量)+ 电容储能 q_C²/(2C)(位置/状态函数)
      for (const rc of ctx.circuits) {
        terms[`jouleHeat:${rc.id}`] = s.extra.get(rc.jouleKey)![0];
        if (rc.C > 0) {
          const q = s.extra.get(rc.qKey)![0];
          terms[`capacitor:${rc.id}`] = (q * q) / (2 * rc.C);
        }
      }
      return terms;
    },
    checkpoints: (s) => {
      const out: Record<string, number> = {};
      for (const [key, arr] of s.extra) {
        if (!key.startsWith('rec:')) continue;
        for (let i = 0; i < arr.length; i++) out[`${key}[${i}]`] = arr[i];
      }
      return out;
    },
  };
}
