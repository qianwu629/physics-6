/** HUD:状态监视(逐物体)/ 能量账(动态条目)/ 事件记录(考点)。DOM 更新,~每帧由主循环调用。 */
import type { Ctx } from '../engine/compile';
import type { BasicSimState } from '../engine/types';
import type { App } from './state';

const MODE_TEXT: Record<string, string> = {
  slide: '轨道上滑动',
  stick: '静止(粘滞)',
  comoving: '与传送带共速',
  stack: '板上相对滑动',
  stackStick: '板共速整体',
  boardOnly: '木板独停中',
  flight: '抛体飞行',
  done: '已终止',
  idle: '待命中',
  active: '木板滑动中',
  lockSlide: '粘连(链上组合体)',
  lockFlight: '粘连(自由组合体)',
  pendulum: '摆动',
};

const fmt = (v: number, digits = 3) => {
  if (!Number.isFinite(v)) return '—';
  return Math.abs(v) < 1e-10 ? '0' : v.toFixed(digits);
};

/** 事件记录的中文展示;返回 [时间, 文本] 列表。ctx 供变长记录(导轨稳态)查杆数 */
export function formatRecords(state: BasicSimState, ctx?: Ctx | null): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  const take = (key: string, arity: number, fmtFn: (vals: number[]) => string) => {
    const arr = state.extra.get(key);
    if (!arr) return;
    for (let i = 0; i + arity <= arr.length; i += arity) {
      const vals = arr.slice(i, i + arity);
      out.push([vals[0], fmtFn(vals)]);
    }
  };
  take('rec:arcTop:BCD', 3, ([, u, n]) => `管道顶点:v = ${fmt(u)} m/s,支持力 N = ${fmt(n)} N`);
  take('rec:stop', 4, ([, , x, y]) => `停住,位置 (${fmt(x)}, ${fmt(y)})`);
  take('rec:comoving', 2, ([, belt]) => `与传送带共速 ${fmt(belt)} m/s`);
  take('rec:stackEnter', 2, ([, u]) => `滑上木板,v = ${fmt(u)} m/s`);
  take('rec:stackComoving', 2, ([, v]) => `板共速 v = ${fmt(v)} m/s`);
  take('rec:boardDone', 3, ([, , disp]) => `木板停止,位移 ${fmt(disp)} m`);
  take('rec:slideOff', 3, ([, x, u]) => `滑出木板右端,x = ${fmt(x)},v = ${fmt(u)} m/s`);
  take('rec:exit', 3, ([, , u]) => `离开轨道末端,v = ${fmt(u)} m/s`);
  take('rec:land', 3, ([, x]) => `落地,x = ${fmt(x)} m`);
  // 通用记录(动态键名,按前缀)
  for (const [key, arr] of state.extra) {
    if (key.startsWith('rec:detach:')) {
      const id = key.slice('rec:detach:'.length);
      for (let i = 0; i + 5 <= arr.length; i += 5) {
        out.push([arr[i], `脱轨 ${id} (${fmt(arr[i + 1])}, ${fmt(arr[i + 2])}),v = ${fmt(Math.hypot(arr[i + 3], arr[i + 4]))} m/s`]);
      }
    }
    if (key.startsWith('rec:arcTop:') && key !== 'rec:arcTop:BCD') {
      const id = key.slice('rec:arcTop:'.length);
      for (let i = 0; i + 3 <= arr.length; i += 3) {
        out.push([arr[i], `圆弧 ${id} 顶点:v = ${fmt(arr[i + 1])} m/s,N = ${fmt(arr[i + 2])} N`]);
      }
    }
    // 场区边界穿越:[t, x, y, vx, vy, entering]
    if (key.startsWith('rec:field:')) {
      const id = key.slice('rec:field:'.length);
      for (let i = 0; i + 6 <= arr.length; i += 6) {
        const entering = arr[i + 5] === 1;
        out.push([
          arr[i],
          `${entering ? '进入' : '离开'} 场区${id},位置 (${fmt(arr[i + 1])}, ${fmt(arr[i + 2])}),v = (${fmt(arr[i + 3])}, ${fmt(arr[i + 4])}) m/s`,
        ]);
      }
    }
    // 碰撞:[t, u1, u2, v1, v2, heat]
    if (key.startsWith('rec:collision:')) {
      const pair = key.slice('rec:collision:'.length);
      for (let i = 0; i + 6 <= arr.length; i += 6) {
        out.push([
          arr[i],
          `碰撞 ${pair}:(${fmt(arr[i + 1])}, ${fmt(arr[i + 2])}) → (${fmt(arr[i + 3])}, ${fmt(arr[i + 4])}) m/s,耗热 ${fmt(arr[i + 5])} J`,
        ]);
      }
    }
    // 弹簧极值:[t, stretch, vRel](最大压缩/伸长,相对速度过零 = 共速点)
    if (key.startsWith('rec:springExtremum:')) {
      const id = key.slice('rec:springExtremum:'.length);
      for (let i = 0; i + 3 <= arr.length; i += 3) {
        const s = arr[i + 1];
        out.push([
          arr[i],
          `弹簧 ${id} ${s >= 0 ? '最大伸长' : '最大压缩'}:形变 ${fmt(s)} m,v_rel = ${fmt(arr[i + 2], 2)} m/s`,
        ]);
      }
    }
    // 绳松弛:[t]
    if (key.startsWith('rec:ropeSlack:')) {
      const id = key.slice('rec:ropeSlack:'.length);
      for (const t of arr) out.push([t, `绳 ${id} 松弛`]);
    }
    // 绳绷紧冲量:[t, va, vb, v1a, v1b, heat, J]
    if (key.startsWith('rec:ropeSnap:')) {
      const id = key.slice('rec:ropeSnap:'.length);
      for (let i = 0; i + 7 <= arr.length; i += 7) {
        out.push([
          arr[i],
          `绳 ${id} 绷紧:(${fmt(arr[i + 1])}, ${fmt(arr[i + 2])}) → (${fmt(arr[i + 3])}, ${fmt(arr[i + 4])}) m/s,耗热 ${fmt(arr[i + 5])} J`,
        ]);
      }
    }
    // 摆松弛:[t, x, y, vx, vy]
    if (key.startsWith('rec:pendSlack:')) {
      const id = key.slice('rec:pendSlack:'.length);
      for (let i = 0; i + 5 <= arr.length; i += 5) {
        out.push([arr[i], `摆 ${id} 绳松弛转抛体,位置 (${fmt(arr[i + 1])}, ${fmt(arr[i + 2])})`]);
      }
    }
    // 摆绷紧:[t, v_r, v_t]
    if (key.startsWith('rec:pendCatch:')) {
      const id = key.slice('rec:pendCatch:'.length);
      for (let i = 0; i + 3 <= arr.length; i += 3) {
        out.push([arr[i], `摆 ${id} 绷紧:径向 ${fmt(arr[i + 1])} m/s 湮灭,切向 ${fmt(arr[i + 2])} m/s`]);
      }
    }
    // 摆顶点/底点:[t, v, T]
    if (key.startsWith('rec:pendTop:')) {
      const id = key.slice('rec:pendTop:'.length);
      for (let i = 0; i + 3 <= arr.length; i += 3) {
        out.push([arr[i], `摆 ${id} 过顶点:v = ${fmt(arr[i + 1])} m/s,T = ${fmt(arr[i + 2])} N`]);
      }
    }
    if (key.startsWith('rec:pendBottom:')) {
      const id = key.slice('rec:pendBottom:'.length);
      for (let i = 0; i + 3 <= arr.length; i += 3) {
        out.push([arr[i], `摆 ${id} 过底点:v = ${fmt(arr[i + 1])} m/s,T = ${fmt(arr[i + 2])} N`]);
      }
    }
    // 变轨冲量:[t, vx, vy, vx', vy']
    if (key.startsWith('rec:kick:')) {
      const id = key.slice('rec:kick:'.length);
      for (let i = 0; i + 5 <= arr.length; i += 5) {
        out.push([
          arr[i],
          `变轨 ${id}:v (${fmt(arr[i + 1])}, ${fmt(arr[i + 2])}) → (${fmt(arr[i + 3])}, ${fmt(arr[i + 4])}) m/s`,
        ]);
      }
    }
    // 导轨稳态:[t, 各杆速度…](变长,杆数查 ctx)
    if (key.startsWith('rec:steady:')) {
      const id = key.slice('rec:steady:'.length);
      const rods = ctx?.circuits.find((c) => c.id === id)?.rods.length ?? 1;
      const arity = 1 + rods;
      for (let i = 0; i + arity <= arr.length; i += arity) {
        const speeds = arr
          .slice(i + 1, i + arity)
          .map((v) => fmt(v))
          .join(', ');
        out.push([arr[i], `导轨 ${id} 稳态:杆速 (${speeds}) m/s`]);
      }
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  return out;
}

/** 固定能量条目中文名;动态键(spring:/gravPotential:/…)走前缀匹配 */
const ENERGY_LABELS: Record<string, string> = {
  kinetic: '动能',
  potential: '势能',
  heatTrack: '轨道耗热',
  heatBelt: '传送带耗热',
  heatStack: '板间耗热',
  heatGround: '地面耗热',
  heatLand: '落地耗热',
  motorWork: '电机功',
  fieldWork: '电场做功',
  heatCollision: '碰撞耗热',
  heatRopeSnap: '绷紧耗热',
  kickWork: '变轨功',
};

const ENERGY_PREFIX: Array<[string, string]> = [
  ['spring:', '弹性势能'],
  ['gravPotential:', '引力势能'],
  ['jouleHeat:', '焦耳热'],
  ['capacitor:', '电容储能'],
];

/** 能量条目键(world:xxx)→ 中文标签 */
function energyLabel(key: string): string {
  if (ENERGY_LABELS[key]) return ENERGY_LABELS[key];
  for (const [prefix, label] of ENERGY_PREFIX) {
    if (key.startsWith(prefix)) return `${label}(${key.slice(prefix.length)})`;
  }
  return key;
}

export class Hud {
  private readonly statusEl = document.getElementById('hud-status')!;
  private readonly energyEl = document.getElementById('hud-energy')!;
  private readonly recordsEl = document.getElementById('hud-records')!;
  private readonly subEl: HTMLElement;

  constructor(private readonly app: App) {
    // 子系统信息盒(光学光程/时间等),动态挂到 HUD 列尾
    this.subEl = document.createElement('div');
    this.subEl.className = 'hud-box';
    this.subEl.style.display = 'none';
    document.getElementById('hud')!.appendChild(this.subEl);
  }

  update(): void {
    const st = this.app.state;
    const engine = st.engine;

    // ---- 状态(逐物体) ----
    if (!engine || !st.compiled) {
      this.statusEl.innerHTML = '<h3>状态</h3><div class="row"><span>场景未就绪</span></div>';
    } else {
      const rows: string[] = [`<div class="row"><span>用时</span><span>${fmt(engine.simTime, 2)} s</span></div>`];
      for (const [id, b] of engine.state.objects) {
        const speed = Math.hypot(b.vel[0], b.vel[1]);
        rows.push(
          `<div class="row"><span>${id}</span><span>${MODE_TEXT[b.mode ?? ''] ?? b.mode ?? ''} | ${fmt(speed)} m/s</span></div>`,
        );
      }
      this.statusEl.innerHTML = `<h3>状态监视</h3>${rows.join('')}`;
    }

    // ---- 能量账(动态条目:固定表 + 前缀) ----
    if (!engine) {
      this.energyEl.innerHTML = '<h3>能量账</h3><div class="row"><span>—</span></div>';
    } else {
      const e = engine.energy;
      const rows: string[] = [];
      for (const key of Object.keys(e.terms)) {
        const v = e.terms[key];
        if (v === undefined || Math.abs(v) < 1e-9) continue;
        rows.push(`<div class="row"><span>${energyLabel(key.replace(/^world:/, ''))}</span><span>${fmt(v)} J</span></div>`);
      }
      rows.push(`<div class="row"><span>总账</span><span>${fmt(e.total)} J</span></div>`);
      const bad = Math.abs(e.relResidual) >= 1e-6;
      rows.push(
        `<div class="row${bad ? ' warn' : ''}"><span>守恒残差</span><span>${e.relResidual.toExponential(1)}</span></div>`,
      );
      this.energyEl.innerHTML = `<h3>能量账</h3>${rows.join('')}`;
    }

    // ---- 事件记录 ----
    if (!engine) {
      this.recordsEl.innerHTML = '';
      this.recordsEl.style.display = 'none';
    } else {
      const recs = formatRecords(engine.state, st.compiled?.ctx ?? null);
      if (recs.length === 0) {
        this.recordsEl.style.display = 'none';
      } else {
        this.recordsEl.style.display = '';
        this.recordsEl.innerHTML = `<h3>事件记录</h3>${recs
          .map(([t, text]) => `<div class="row"><span>t=${fmt(t, 2)}s</span><span>${text}</span></div>`)
          .join('')}`;
      }
    }

    // ---- 子系统信息(光学:每光线光程/时间) ----
    const optics = st.sub.optics;
    if (optics && 'result' in optics && optics.result.length > 0) {
      const rows = optics.result.map(
        (r, i) =>
          `<div class="row"><span>光线${i + 1}</span><span>光程 ${fmt(r.opticalPath, 3)} m · t = ${r.time.toExponential(2)} s</span></div>`,
      );
      this.subEl.innerHTML = `<h3>几何光学</h3>${rows.join('')}`;
      this.subEl.style.display = '';
    } else {
      this.subEl.style.display = 'none';
    }
  }
}
