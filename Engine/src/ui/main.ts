/** 主入口:装配各模块、rAF 主循环、顶栏传输控制与快捷键。 */
import { Hud } from './hud';
import { JsonView } from './jsonview';
import { circuitNodeNames, circuitNodePos } from './circuitLayout';
import { deleteObject } from './ops';
import { Panel } from './panel';
import { Placement } from './placement';
import { PRESETS } from './presets';
import { Renderer } from './render';
import { App } from './state';
import './style.css';
import { Viewport } from './viewport';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const stage = document.getElementById('stage')!;
const banner = document.getElementById('banner')!;

const app = new App();
const vp = new Viewport();
const renderer = new Renderer(canvas, vp);
const placement = new Placement(app, vp, canvas);
const panel = new Panel(app);
const hud = new Hud(app);
const jsonView = new JsonView(app);

// ---------- 尺寸 ----------
function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const first = canvas.width === 0;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  if (first) vp.centerOn(w, h);
}
new ResizeObserver(resize).observe(stage);
resize();
fitView();

// ---------- 顶栏 ----------

const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
const btnStep = document.getElementById('btn-step') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
const selSpeed = document.getElementById('sel-speed') as HTMLSelectElement;
const chkVel = document.getElementById('chk-vel') as HTMLInputElement;
const chkTrail = document.getElementById('chk-trail') as HTMLInputElement;
const selPreset = document.getElementById('sel-preset') as HTMLSelectElement;

btnPlay.addEventListener('click', () => app.setRunning(!app.state.running));
btnStep.addEventListener('click', () => app.stepOnce(0.02));
btnReset.addEventListener('click', () => app.resetSim());
selSpeed.addEventListener('change', () => {
  app.state.speed = Number(selSpeed.value);
});
chkVel.addEventListener('change', () => {
  app.state.showVelocity = chkVel.checked;
});
chkTrail.addEventListener('change', () => {
  app.state.showTrail = chkTrail.checked;
});

PRESETS.forEach((p, i) => {
  const op = document.createElement('option');
  op.value = String(i);
  op.textContent = p.name;
  selPreset.appendChild(op);
});
selPreset.addEventListener('change', () => {
  const i = Number(selPreset.value);
  if (Number.isInteger(i) && PRESETS[i]) app.replace(PRESETS[i].dsl);
  selPreset.value = '';
});

// ---------- 元件工具栏 ----------

document.querySelectorAll<HTMLButtonElement>('#palette .tool').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tool = btn.dataset.tool!;
    app.setTool(app.state.tool === tool ? 'select' : (tool as never));
  });
});

// ---------- 快捷键 ----------

window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;
  if (e.key === ' ') {
    e.preventDefault();
    app.setRunning(!app.state.running);
  } else if (e.key === 'r' || e.key === 'R') {
    app.resetSim();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && app.state.selection) {
    const sel = app.state.selection;
    app.mutate((d) => {
      if (sel.kind === 'structure') {
        d.structures = d.structures.filter((x) => x.id !== sel.id);
        d.init = d.init.filter((i) => 'at' in i || i.on !== sel.id);
      } else if (sel.kind === 'board') {
        d.couplings = [];
        d.objects = d.objects.filter((o) => o.id !== sel.id);
      } else if (sel.kind === 'slider') {
        deleteObject(d, sel.id);
      } else if (sel.kind === 'field') {
        d.fields = (d.fields ?? []).filter((f) => f.id !== sel.id);
      } else if (sel.kind === 'spring') {
        d.springs = (d.springs ?? []).filter((x) => x.id !== sel.id);
      } else if (sel.kind === 'rope') {
        d.ropes = (d.ropes ?? []).filter((x) => x.id !== sel.id);
      } else if (sel.kind === 'pendulum') {
        d.pendulums = (d.pendulums ?? []).filter((x) => x.id !== sel.id);
      } else if (sel.kind === 'gravity') {
        if (d.gravity?.centers) d.gravity.centers = d.gravity.centers.filter((x) => x.id !== sel.id);
      } else if (sel.kind === 'medium') {
        if (d.optics?.media) d.optics.media = d.optics.media.filter((x) => x.id !== sel.id);
      } else if (sel.kind === 'ray') {
        if (d.optics?.rays) d.optics.rays = d.optics.rays.filter((_, i) => i !== sel.index);
      } else if (sel.kind === 'branch') {
        if (d.circuit) d.circuit.branches = d.circuit.branches.filter((x) => x.id !== sel.id);
      }
    });
    app.setSelection(null);
  }
});

// ---------- 状态订阅 ----------

/** 场景包围盒(结构采样点 + 木板 + 场区 + 自由粒子初始位置 + 连接件锚点/滑轮/摆圆/引力中心 + 地面) */
function sceneBounds(): { minX: number; minY: number; maxX: number; maxY: number } {
  const dsl = app.state.dsl;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const eat = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const st of dsl.structures) {
    if (st.type === 'arc') {
      const a0 = st.a0 ?? Math.PI;
      const a1 = st.a1 ?? 0;
      for (let i = 0; i <= 32; i++) {
        const th = a0 + ((a1 - a0) * i) / 32;
        eat(st.center[0] + st.r * Math.cos(th), st.center[1] + st.r * Math.sin(th));
      }
    } else {
      eat(st.from[0], st.from[1]);
      eat(st.to[0], st.to[1]);
    }
  }
  for (const f of dsl.fields ?? []) {
    if (f.region.shape === 'rect') {
      eat(f.region.x0, f.region.y0);
      eat(f.region.x1, f.region.y1);
    } else {
      eat(f.region.center[0] - f.region.r, f.region.center[1] - f.region.r);
      eat(f.region.center[0] + f.region.r, f.region.center[1] + f.region.r);
    }
  }
  for (const i of dsl.init) {
    if ('at' in i) eat(i.at[0], i.at[1]);
  }
  for (const sp of dsl.springs ?? []) {
    if (sp.anchor) eat(sp.anchor[0], sp.anchor[1]);
  }
  for (const r of dsl.ropes ?? []) {
    eat(r.pulleyA[0], r.pulleyA[1]);
    eat(r.pulleyB[0], r.pulleyB[1]);
  }
  for (const p of dsl.pendulums ?? []) {
    eat(p.pivot[0] - p.L, p.pivot[1] - p.L);
    eat(p.pivot[0] + p.L, p.pivot[1] + p.L);
  }
  for (const c of dsl.gravity?.centers ?? []) {
    eat(c.pos[0], c.pos[1]);
  }
  // 光学:介质区 + 光源点
  for (const m of dsl.optics?.media ?? []) {
    if (m.region.shape === 'rect') {
      eat(m.region.x0, m.region.y0);
      eat(m.region.x1, m.region.y1);
    } else {
      eat(m.region.center[0] - m.region.r, m.region.center[1] - m.region.r);
      eat(m.region.center[0] + m.region.r, m.region.center[1] + m.region.r);
    }
  }
  for (const r of dsl.optics?.rays ?? []) {
    eat(r.from[0], r.from[1]);
  }
  // 电路:节点网格坐标
  for (const name of circuitNodeNames(dsl)) {
    const p = circuitNodePos(dsl, name);
    eat(p[0], p[1]);
  }
  const cp = dsl.couplings?.[0];
  if (cp) {
    eat(cp.boardAt[0], cp.boardAt[1]);
    eat(cp.boardAt[0] + cp.boardLength, cp.boardAt[1]);
  }
  // 地面线:仅当它落在内容附近时纳入(场场景常把 ground 放到 -100 作「不落地」哨兵,不能拉飞视图)
  const ground = dsl.env?.ground ?? 0;
  if (!Number.isFinite(minY) || (ground >= minY - 2 && ground <= maxY + 2)) eat(0, ground);
  if (!Number.isFinite(minX)) {
    minX = -1;
    minY = -1;
    maxX = 2;
    maxY = 1;
  }
  return { minX, minY, maxX, maxY };
}

function fitView(): void {
  const b = sceneBounds();
  vp.fitBounds(b.minX, b.minY, b.maxX, b.maxY, stage.clientWidth, stage.clientHeight);
}

// replace(预设/导入)会更换 dsl 对象 → 适应视图;mutate 原位修改 → 保持视角
let lastDsl = app.state.dsl;

app.onChange(() => {
  if (app.state.dsl !== lastDsl) {
    lastDsl = app.state.dsl;
    fitView();
  }
  panel.render();
  hud.update();
  jsonView.sync();
  const errs = app.errors();
  if (errs.length > 0) {
    banner.textContent = errs.join(';');
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
  btnPlay.disabled = !app.state.engine;
  btnPlay.textContent = app.state.running ? '⏸ 暂停' : '▶ 播放';
  document.querySelectorAll<HTMLButtonElement>('#palette .tool').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === app.state.tool);
  });
});
panel.render();

// ---------- 主循环 ----------

/** 终态判定(自动暂停):与 simulate 同语义(done/stick;未启动木板 idle 也算) */
const isTerminal = (mode: string | undefined): boolean =>
  mode === 'done' || mode === 'stick' || mode === 'idle';

let last = performance.now();
let frameCount = 0;
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const st = app.state;
  if (st.engine && st.running) {
    st.engine.speed = st.speed;
    st.engine.advance(dt);
    // 每 2 帧采样一次轨迹,每物体上限 4000 点;全部物体到终态自动停
    frameCount++;
    if (frameCount % 2 === 0) {
      for (const [id, b] of st.engine.state.objects) {
        let tr = st.trails.get(id);
        if (!tr) {
          tr = [];
          st.trails.set(id, tr);
        }
        tr.push([b.pos[0], b.pos[1]]);
        if (tr.length > 4000) tr.splice(0, tr.length - 4000);
      }
    }
    let allTerminal = true;
    for (const [, b] of st.engine.state.objects) {
      if (!isTerminal(b.mode)) {
        allTerminal = false;
        break;
      }
    }
    if (allTerminal && st.engine.state.objects.size > 0) st.running = false;
    hud.update();
    btnPlay.textContent = st.running ? '⏸ 暂停' : '▶ 播放';
  }
  renderer.draw({
    dsl: st.dsl,
    engine: st.engine,
    boardId: st.compiled?.boardId ?? null,
    selection: st.selection,
    ghost: placement.getGhost(),
    showVelocity: st.showVelocity,
    showTrail: st.showTrail,
    trails: st.trails,
    sub: st.sub,
  });
  requestAnimationFrame(frame);
}
hud.update();
requestAnimationFrame(frame);

// 调试/自动化测试句柄
(window as unknown as Record<string, unknown>).__physis = { app, vp };
