/** Canvas 渲染:网格/地面/场区/结构/导轨/木板/多物体/弹簧/绳/摆/引力中心/轨迹/速度矢量/选中高亮/放置虚影 */
import type { FieldDSL, OpticsMediumDSL, SceneDSL, StructureDSL } from '../engine/dsl';
import type { BasicSimState, Vec2 } from '../engine/types';
import type { Engine } from '../engine/engine';
import { circuitNodePos } from './circuitLayout';
import { objectEditPos } from './geom';
import { objectColor, type Selection, type SubResults } from './state';
import type { Viewport } from './viewport';

export type Ghost =
  | { kind: 'line'; from: Vec2; to: Vec2; conveyor: boolean; rails?: boolean }
  | { kind: 'arc'; center: Vec2; r: number; a0: number; a1: number }
  | { kind: 'board'; at: Vec2; length: number }
  | { kind: 'slider'; point: Vec2; free: boolean }
  | { kind: 'field'; from: Vec2; to: Vec2; magnetic: boolean; circle: boolean }
  | { kind: 'link'; from: Vec2; to: Vec2; style: 'spring' | 'rope' | 'pendulum' }
  | { kind: 'medium'; from: Vec2; to: Vec2; circle: boolean }
  | { kind: 'light'; from: Vec2; to: Vec2 }
  | null;

const C = {
  grid: '#222733',
  gridMajor: '#333b4d',
  axisX: '#8a4b4b',
  axisY: '#4b8a5e',
  ground: '#3d4c42',
  track: '#9aa4b8',
  conveyor: '#e8a54b',
  arcPipe: '#6cc7ff',
  arcInner: '#7de08a',
  arcOuter: '#c79bff',
  board: '#b08954',
  slider: '#5ec1ff',
  select: '#ffffff',
  trail: 'rgba(94, 193, 255, 0.55)',
  velocity: '#ffd75e',
  ghost: 'rgba(255,255,255,0.6)',
  text: '#8a90a0',
  fieldEFill: 'rgba(232, 165, 75, 0.10)',
  fieldE: '#e8a54b',
  fieldBFill: 'rgba(108, 199, 255, 0.10)',
  fieldB: '#6cc7ff',
  spring: '#7de08a',
  rope: '#d8c07a',
  pendulum: '#c79bff',
  gravity: '#ff8a5e',
  rails: '#8ad0c7',
  mediumFill: 'rgba(140, 200, 255, 0.13)',
  medium: '#9fd4ff',
  ray: '#ffe97a',
  rayGlow: 'rgba(255, 233, 122, 0.22)',
  wire: '#c8d0e0',
  branch: '#ffd75e',
  node: '#8a90a0',
  thermalBg: 'rgba(20, 22, 27, 0.92)',
  thermalCurve: '#5ec1ff',
};

export interface RenderInput {
  dsl: SceneDSL;
  engine: Engine<BasicSimState> | null;
  boardId: string | null;
  selection: Selection;
  ghost: Ghost;
  showVelocity: boolean;
  showTrail: boolean;
  trails: Map<string, Vec2[]>;
  /** 子系统求解缓存(光学轨迹/电路读数/热学曲线) */
  sub: SubResults;
}

export class Renderer {
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly vp: Viewport,
  ) {}

  draw(input: RenderInput): void {
    const ctx = this.canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.width / dpr;
    const h = this.canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#14161b';
    ctx.fillRect(0, 0, w, h);

    this.drawGrid(ctx, w, h);
    this.drawGround(ctx, input.dsl.env?.ground ?? 0, w);
    // 场区/光学介质在轨道下层
    for (const f of input.dsl.fields ?? []) this.drawField(ctx, f, input.selection);
    for (const m of input.dsl.optics?.media ?? []) this.drawMedium(ctx, m, input.selection);
    for (const st of input.dsl.structures) this.drawStructure(ctx, st, input.selection);
    this.drawBoards(ctx, input);
    // 连接件在物体下层
    this.drawPendulums(ctx, input);
    this.drawRopes(ctx, input);
    this.drawSprings(ctx, input);
    this.drawGravity(ctx, input);
    this.drawObjects(ctx, input);
    // 光学光线与电路在物体上层
    this.drawRays(ctx, input);
    this.drawCircuit(ctx, input);
    if (input.showTrail) this.drawTrails(ctx, input);
    if (input.ghost) this.drawGhost(ctx, input.ghost);
    // 热学 P-V 子视图(屏幕像素坐标,最上层)
    this.drawThermal(ctx, input, w);
  }

  /** 物体当前位置:引擎态优先;编辑态(编译失败)退化为 DSL 初始位形 */
  private objectPos(input: RenderInput, objId: string): Vec2 | null {
    const b = input.engine?.state.objects.get(objId);
    if (b) return b.pos;
    return objectEditPos(input.dsl, objId);
  }

  // ---------- 背景 ----------

  private drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const vp = this.vp;
    const [x0, y1] = vp.toWorld(0, h);
    const [x1, y0] = vp.toWorld(w, 0);
    const minor = vp.scale > 150 ? 0.2 : 1;
    ctx.lineWidth = 1;
    for (const [step, color] of [
      [minor, C.grid],
      [1, C.gridMajor],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let k = Math.ceil(x0 / step); k * step <= x1; k++) {
        if (step < 1 && k % 5 === 0) continue;
        const [sx] = vp.toScreen(k * step, 0);
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
      }
      for (let k = Math.ceil(y0 / step); k * step <= y1; k++) {
        if (step < 1 && k % 5 === 0) continue;
        const [, sy] = vp.toScreen(0, k * step);
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
      }
      ctx.stroke();
    }
    // 坐标轴
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.axisX;
    const [ax0, ay] = vp.toScreen(x0, 0);
    const [ax1] = vp.toScreen(x1, 0);
    ctx.beginPath();
    ctx.moveTo(ax0, ay);
    ctx.lineTo(ax1, ay);
    ctx.stroke();
    ctx.strokeStyle = C.axisY;
    const [ax, ay0] = vp.toScreen(0, y0);
    const [, ay1] = vp.toScreen(0, y1);
    ctx.beginPath();
    ctx.moveTo(ax, ay0);
    ctx.lineTo(ax, ay1);
    ctx.stroke();
  }

  private drawGround(ctx: CanvasRenderingContext2D, gy: number, w: number): void {
    const [, sy] = this.vp.toScreen(0, gy);
    ctx.strokeStyle = C.ground;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, sy + 2);
    ctx.lineTo(w, sy + 2);
    ctx.stroke();
    // 斜线阴影
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -4; x < w + 20; x += 14) {
      ctx.moveTo(x, sy + 3);
      ctx.lineTo(x - 8, sy + 12);
    }
    ctx.stroke();
  }

  // ---------- 场区 ----------

  /** 场区轮廓路径(填充/描边/选中高亮复用);返回 id 标签的屏幕位置 */
  private fieldPath(ctx: CanvasRenderingContext2D, f: FieldDSL): Vec2 {
    ctx.beginPath();
    if (f.region.shape === 'rect') {
      const r = f.region;
      const [x0, x1] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
      const [y0, y1] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)];
      const [sx0, sy0] = this.vp.toScreen(x0, y0);
      const [sx1, sy1] = this.vp.toScreen(x1, y1);
      ctx.rect(sx0, sy1, sx1 - sx0, sy0 - sy1);
      return [sx0 + 4, sy1 + 14];
    }
    const { center, r } = f.region;
    const [scx, scy] = this.vp.toScreen(center[0], center[1]);
    ctx.arc(scx, scy, r * this.vp.scale, 0, Math.PI * 2);
    return [scx - 6, scy - r * this.vp.scale - 5];
  }

  /** 场区内部点阵取样(随区域大小等比取样,数量有界 ~30 以内) */
  private fieldLattice(f: FieldDSL): Vec2[] {
    const pts: Vec2[] = [];
    if (f.region.shape === 'rect') {
      const r = f.region;
      const [x0, x1] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
      const [y0, y1] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)];
      const w = x1 - x0;
      const h = y1 - y0;
      const step = Math.max(w, h) / 5;
      const nx = Math.max(1, Math.round(w / step));
      const ny = Math.max(1, Math.round(h / step));
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          pts.push([x0 + (w * (i + 0.5)) / nx, y0 + (h * (j + 0.5)) / ny]);
        }
      }
    } else {
      const { center, r } = f.region;
      const step = r / 2.5;
      const n = Math.max(1, Math.ceil(r / step));
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          const x = center[0] + i * step;
          const y = center[1] + j * step;
          if (Math.hypot(x - center[0], y - center[1]) <= r * 0.85) pts.push([x, y]);
        }
      }
    }
    return pts;
  }

  /** E 区点阵:每个取样点画一支沿 E 矢量方向的小箭头 */
  private drawFieldArrows(ctx: CanvasRenderingContext2D, pts: Vec2[], E: Vec2, color: string): void {
    const mag = Math.hypot(E[0], E[1]);
    if (mag < 1e-12) return;
    const dx = E[0] / mag;
    const dy = -E[1] / mag; // 世界 y 向上 → 屏幕 y 向下
    const size = 7;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.8;
    for (const p of pts) {
      const [sx, sy] = this.vp.toScreen(p[0], p[1]);
      const x1 = sx + dx * size;
      const y1 = sy + dy * size;
      ctx.beginPath();
      ctx.moveTo(sx - dx * size, sy - dy * size);
      ctx.lineTo(x1, y1);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - (dx * 0.55 - dy * 0.35) * size, y1 - (dy * 0.55 + dx * 0.35) * size);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - (dx * 0.55 + dy * 0.35) * size, y1 - (dy * 0.55 - dx * 0.35) * size);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** B 区点阵:B > 0 垂直纸面向外 ⊙,B < 0 向里 ⊗ */
  private drawFieldDots(ctx: CanvasRenderingContext2D, pts: Vec2[], B: number, color: string): void {
    const r = 4;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.8;
    for (const p of pts) {
      const [sx, sy] = this.vp.toScreen(p[0], p[1]);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.stroke();
      if (B >= 0) {
        ctx.beginPath();
        ctx.arc(sx, sy, 1.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const k = r * 0.7;
        ctx.beginPath();
        ctx.moveTo(sx - k, sy - k);
        ctx.lineTo(sx + k, sy + k);
        ctx.moveTo(sx - k, sy + k);
        ctx.lineTo(sx + k, sy - k);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** 场区:E 半透明暖色填充 + 箭头点阵;B 半透明冷色填充 + ⊙/⊗ 点阵;附 id 标签 */
  private drawField(ctx: CanvasRenderingContext2D, f: FieldDSL, selection: Selection): void {
    const color = f.kind === 'E' ? C.fieldE : C.fieldB;
    ctx.fillStyle = f.kind === 'E' ? C.fieldEFill : C.fieldBFill;
    const labelPos = this.fieldPath(ctx, f);
    ctx.fill();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    const pts = this.fieldLattice(f);
    if (f.kind === 'E') this.drawFieldArrows(ctx, pts, f.E ?? [0, 0], color);
    else this.drawFieldDots(ctx, pts, f.B ?? 0, color);
    ctx.fillStyle = color;
    ctx.font = '12px sans-serif';
    ctx.fillText(f.time ? `${f.id} ~` : f.id, labelPos[0], labelPos[1]);
    if (selection?.kind === 'field' && selection.id === f.id) {
      this.fieldPath(ctx, f);
      ctx.strokeStyle = C.select;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // ---------- 结构 ----------

  private strokePolyline(ctx: CanvasRenderingContext2D, pts: Vec2[], color: string, width: number): void {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [sx, sy] = this.vp.toScreen(p[0], p[1]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.stroke();
  }

  private sampleStructure(st: StructureDSL): Vec2[] {
    if (st.type === 'arc') {
      const a0 = st.a0 ?? Math.PI;
      const a1 = st.a1 ?? 0;
      const n = 64;
      const pts: Vec2[] = [];
      for (let i = 0; i <= n; i++) {
        const th = a0 + ((a1 - a0) * i) / n;
        pts.push([st.center[0] + st.r * Math.cos(th), st.center[1] + st.r * Math.sin(th)]);
      }
      return pts;
    }
    return [st.from, st.to];
  }

  private drawStructure(ctx: CanvasRenderingContext2D, st: StructureDSL, selection: Selection): void {
    const selected = selection?.kind === 'structure' && selection.id === st.id;
    const pts = this.sampleStructure(st);
    const color =
      st.type === 'conveyor'
        ? C.conveyor
        : st.type === 'arc'
          ? st.mode === 'inner'
            ? C.arcInner
            : st.mode === 'outer'
              ? C.arcOuter
              : C.arcPipe
          : st.type === 'rails'
            ? C.rails
            : C.track;

    if (st.type === 'arc' && (st.mode ?? 'pipe') === 'pipe') {
      // 管道:内外两条弧
      const off = 3 / this.vp.scale;
      this.strokePolyline(ctx, this.offsetArc(st, off), color, 1.5);
      this.strokePolyline(ctx, this.offsetArc(st, -off), color, 1.5);
    } else if (st.type === 'rails') {
      // 导轨:双线 + 磁场 ⊙/⊗ 标记
      this.strokePolyline(ctx, this.offsetLine(st, 0.03), color, 1.5);
      this.strokePolyline(ctx, this.offsetLine(st, -0.03), color, 1.5);
      this.drawRailHatch(ctx, st);
    } else {
      this.strokePolyline(ctx, pts, color, st.type === 'conveyor' ? 4 : 3);
    }
    if (st.type === 'conveyor') this.drawBeltArrows(ctx, st);
    if (selected) {
      this.strokePolyline(ctx, pts, C.select, 1);
      this.drawHandles(ctx, st);
    }
  }

  /** 直段沿法向偏移(导轨双线) */
  private offsetLine(st: StructureDSL & { type: 'rails' }, off: number): Vec2[] {
    const dx = st.to[0] - st.from[0];
    const dy = st.to[1] - st.from[1];
    const len = Math.hypot(dx, dy);
    const n: Vec2 = [-dy / len, dx / len];
    return [
      [st.from[0] + n[0] * off, st.from[1] + n[1] * off],
      [st.to[0] + n[0] * off, st.to[1] + n[1] * off],
    ];
  }

  /** 导轨磁场标记:沿线均布 ⊙(B>0 向外)/ ⊗(B<0 向里) */
  private drawRailHatch(ctx: CanvasRenderingContext2D, st: StructureDSL & { type: 'rails' }): void {
    const dx = st.to[0] - st.from[0];
    const dy = st.to[1] - st.from[1];
    const len = Math.hypot(dx, dy);
    const count = Math.max(2, Math.floor(len / 0.5));
    ctx.strokeStyle = C.rails;
    ctx.fillStyle = C.rails;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.75;
    for (let i = 0; i <= count; i++) {
      const x = st.from[0] + (dx * i) / count;
      const y = st.from[1] + (dy * i) / count;
      const [sx, sy] = this.vp.toScreen(x, y);
      ctx.beginPath();
      ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
      ctx.stroke();
      if (st.B >= 0) {
        ctx.beginPath();
        ctx.arc(sx, sy, 1, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(sx - 2, sy - 2);
        ctx.lineTo(sx + 2, sy + 2);
        ctx.moveTo(sx - 2, sy + 2);
        ctx.lineTo(sx + 2, sy - 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private offsetArc(st: StructureDSL & { type: 'arc' }, off: number): Vec2[] {
    const a0 = st.a0 ?? Math.PI;
    const a1 = st.a1 ?? 0;
    const n = 64;
    const pts: Vec2[] = [];
    for (let i = 0; i <= n; i++) {
      const th = a0 + ((a1 - a0) * i) / n;
      pts.push([st.center[0] + (st.r + off) * Math.cos(th), st.center[1] + (st.r + off) * Math.sin(th)]);
    }
    return pts;
  }

  /** 传送带方向箭头(沿带面,按带速符号) */
  private drawBeltArrows(ctx: CanvasRenderingContext2D, st: StructureDSL & { type: 'conveyor' }): void {
    const dx = st.to[0] - st.from[0];
    const dy = st.to[1] - st.from[1];
    const len = Math.hypot(dx, dy);
    const dir = Math.sign(st.belt) || 1;
    const t: Vec2 = [(dir * dx) / len, (dir * dy) / len];
    const n: Vec2 = [-t[1], t[0]];
    const count = Math.max(2, Math.floor(len / 0.25));
    ctx.strokeStyle = C.conveyor;
    ctx.lineWidth = 1.5;
    const size = Math.min(7, this.vp.scale * 0.06);
    for (let i = 1; i < count; i++) {
      const x = st.from[0] + (dx * i) / count + n[0] * 0.035;
      const y = st.from[1] + (dy * i) / count + n[1] * 0.035;
      const [sx, sy] = this.vp.toScreen(x, y);
      ctx.beginPath();
      ctx.moveTo(sx - t[0] * size - t[1] * size * 0.6, sy + t[1] * size - t[0] * size * 0.6);
      ctx.lineTo(sx, sy);
      ctx.lineTo(sx - t[0] * size + t[1] * size * 0.6, sy + t[1] * size + t[0] * size * 0.6);
      ctx.stroke();
    }
  }

  /** 选中直线结构的端点手柄 */
  private drawHandles(ctx: CanvasRenderingContext2D, st: StructureDSL): void {
    if (st.type === 'arc') return;
    ctx.fillStyle = C.select;
    for (const p of [st.from, st.to]) {
      const [sx, sy] = this.vp.toScreen(p[0], p[1]);
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- 木板 / 多物体 ----------

  private drawBoards(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    const coupling = input.dsl.couplings?.[0];
    if (!coupling) return;
    const eng = input.engine;
    // 模拟中的木板位置:stack 体制后左端随 xb 平移
    let x0 = coupling.boardAt[0];
    if (eng) {
      const bb = eng.state.objects.get(coupling.bottom);
      if (bb && bb.mode !== 'idle') x0 = bb.s!;
    }
    const y = coupling.boardAt[1];
    const thick = 0.08;
    const [sx, sy] = this.vp.toScreen(x0, y);
    const wpx = coupling.boardLength * this.vp.scale;
    const hpx = thick * this.vp.scale;
    ctx.fillStyle = C.board;
    ctx.fillRect(sx, sy, wpx, hpx);
    if (input.selection?.kind === 'board') {
      ctx.strokeStyle = C.select;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx, sy, wpx, hpx);
    }
  }

  /** 全部运动物体(木板除外):链上滑块画方块,自由粒子/摆球画圆点;调色板按 objects 顺序 */
  private drawObjects(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    for (const obj of input.dsl.objects) {
      if (obj.id === input.boardId) continue;
      const pos = this.objectPos(input, obj.id);
      if (!pos) continue;
      const b = input.engine?.state.objects.get(obj.id);
      const vel = b ? b.vel : (input.dsl.init.find((i) => i.obj === obj.id && 'at' in i) as { vel: Vec2 } | undefined)?.vel ?? [0, 0];
      const init = input.dsl.init.find((i) => i.obj === obj.id);
      const round = !init || 'at' in init; // 自由粒子/摆球:圆点;链上:方块
      const color = objectColor(input.dsl, obj.id, input.boardId);
      const half = 0.06 * this.vp.scale;
      const [sx, sy] = this.vp.toScreen(pos[0], pos[1]);
      const selected = input.selection?.kind === 'slider' && input.selection.id === obj.id;
      if (round) {
        ctx.beginPath();
        ctx.arc(sx, sy, half, 0, Math.PI * 2);
        if (input.engine) {
          ctx.fillStyle = color;
          ctx.fill();
        } else {
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
        if (selected) {
          ctx.strokeStyle = C.select;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sx, sy, half + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(sx - half, sy - 2 * half, 2 * half, 2 * half);
        if (selected) {
          ctx.strokeStyle = C.select;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(sx - half - 2, sy - 2 * half - 2, 2 * half + 4, 2 * half + 4);
        }
      }
      // 速度矢量
      if (input.showVelocity) {
        const vmag = Math.hypot(vel[0], vel[1]);
        if (vmag > 1e-6) {
          const k = 0.25; // 矢量缩放:m/s → m
          const [ex, ey] = this.vp.toScreen(pos[0] + vel[0] * k, pos[1] + vel[1] * k);
          const oy = round ? sy : sy - half;
          ctx.strokeStyle = C.velocity;
          ctx.fillStyle = C.velocity;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx, oy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          const ang = Math.atan2(ey - oy, ex - sx);
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - 8 * Math.cos(ang - 0.4), ey - 8 * Math.sin(ang - 0.4));
          ctx.lineTo(ex - 8 * Math.cos(ang + 0.4), ey - 8 * Math.sin(ang + 0.4));
          ctx.fill();
        }
      }
    }
  }

  private drawTrails(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    for (const [id, pts] of input.trails) {
      if (pts.length < 2) continue;
      this.strokePolyline(ctx, pts, objectColor(input.dsl, id, input.boardId) + '8c', 1.5);
    }
  }

  // ---------- 连接件:弹簧 / 轻绳 / 摆 / 引力中心 ----------

  /** 锯齿弹簧折线(两端点间中段 zigzag) */
  private springPolyline(a: Vec2, b: Vec2): Vec2[] {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return [a, b];
    const t: Vec2 = [dx / len, dy / len];
    const nrm: Vec2 = [-t[1], t[0]];
    const amp = Math.min(0.06, len * 0.12);
    const pts: Vec2[] = [a];
    const coils = 8;
    const s0 = 0.15;
    const s1 = 0.85;
    for (let i = 0; i <= coils * 2; i++) {
      const f = s0 + ((s1 - s0) * i) / (coils * 2);
      const off = i === 0 || i === coils * 2 ? 0 : (i % 2 === 0 ? -amp : amp);
      pts.push([a[0] + dx * f + nrm[0] * off, a[1] + dy * f + nrm[1] * off]);
    }
    pts.push(b);
    return pts;
  }

  private drawSpringLine(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, selected: boolean): void {
    this.strokePolyline(ctx, this.springPolyline(a, b), selected ? C.select : C.spring, selected ? 2.5 : 1.8);
  }

  private drawSprings(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    for (const sp of input.dsl.springs ?? []) {
      const pa = this.objectPos(input, sp.a);
      const pb = sp.b ? this.objectPos(input, sp.b) : sp.anchor!;
      if (!pa || !pb) continue;
      this.drawSpringLine(ctx, pa, pb, input.selection?.kind === 'spring' && input.selection.id === sp.id);
      // 固定端锚点标记
      if (!sp.b && sp.anchor) {
        const [sx, sy] = this.vp.toScreen(sp.anchor[0], sp.anchor[1]);
        ctx.strokeStyle = C.spring;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx - 4, sy - 4);
        ctx.lineTo(sx + 4, sy + 4);
        ctx.moveTo(sx - 4, sy + 4);
        ctx.lineTo(sx + 4, sy - 4);
        ctx.stroke();
      }
    }
  }

  private drawRopes(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    for (const r of input.dsl.ropes ?? []) {
      const pa = this.objectPos(input, r.a);
      const pb = this.objectPos(input, r.b);
      const selected = input.selection?.kind === 'rope' && input.selection.id === r.id;
      const color = selected ? C.select : C.rope;
      ctx.strokeStyle = color;
      ctx.lineWidth = selected ? 2.5 : 1.5;
      if (pa) this.strokePolyline(ctx, [pa, r.pulleyA], color, selected ? 2.5 : 1.5);
      if (pb) this.strokePolyline(ctx, [pb, r.pulleyB], color, selected ? 2.5 : 1.5);
      for (const pulley of [r.pulleyA, r.pulleyB]) {
        const [sx, sy] = this.vp.toScreen(pulley[0], pulley[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx, sy, 1.4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }

  private drawPendulums(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    for (const p of input.dsl.pendulums ?? []) {
      const bob = this.objectPos(input, p.obj);
      const selected = input.selection?.kind === 'pendulum' && input.selection.id === p.id;
      const color = selected ? C.select : C.pendulum;
      // 虚线圆轨道
      const [scx, scy] = this.vp.toScreen(p.pivot[0], p.pivot[1]);
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(scx, scy, p.L * this.vp.scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // 支点
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(scx, scy, 3, 0, Math.PI * 2);
      ctx.fill();
      // 绳(细)/杆(粗)
      if (bob) {
        this.strokePolyline(ctx, [p.pivot, bob], color, p.kind === 'rod' ? 3.5 : 1.5);
      }
    }
  }

  private drawGravity(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    for (const c of input.dsl.gravity?.centers ?? []) {
      const selected = input.selection?.kind === 'gravity' && input.selection.id === c.id;
      const color = selected ? C.select : C.gravity;
      const [sx, sy] = this.vp.toScreen(c.pos[0], c.pos[1]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = color;
      ctx.font = '12px sans-serif';
      ctx.fillText(`M=${c.M}`, sx + 15, sy - 10);
    }
  }

  // ---------- 几何光学 ----------

  /** 介质区:半透明浅色填充 + n 标注(点在区内即命中,由 placement 处理) */
  private drawMedium(ctx: CanvasRenderingContext2D, m: OpticsMediumDSL, selection: Selection): void {
    const selected = selection?.kind === 'medium' && selection.id === m.id;
    ctx.beginPath();
    let labelPos: Vec2;
    if (m.region.shape === 'rect') {
      const r = m.region;
      const [x0, x1] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
      const [y0, y1] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)];
      const [sx0, sy0] = this.vp.toScreen(x0, y0);
      const [sx1, sy1] = this.vp.toScreen(x1, y1);
      ctx.rect(sx0, sy1, sx1 - sx0, sy0 - sy1);
      labelPos = [sx0 + 4, sy1 + 14];
    } else {
      const { center, r } = m.region;
      const [scx, scy] = this.vp.toScreen(center[0], center[1]);
      ctx.arc(scx, scy, r * this.vp.scale, 0, Math.PI * 2);
      labelPos = [scx - 8, scy - r * this.vp.scale - 6];
    }
    ctx.fillStyle = C.mediumFill;
    ctx.fill();
    ctx.strokeStyle = selected ? C.select : C.medium;
    ctx.lineWidth = selected ? 2 : 1.2;
    ctx.stroke();
    ctx.fillStyle = C.medium;
    ctx.font = '12px sans-serif';
    ctx.fillText(`n=${m.n}`, labelPos[0], labelPos[1]);
  }

  /** 光源与光线:光源点 + 方向箭头;光线折线(发光感:宽晕 + 亮芯);界面事件标注 */
  private drawRays(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    const dsl = input.dsl;
    const results = input.sub.optics && 'result' in input.sub.optics ? input.sub.optics.result : null;
    for (const [i, ray] of (dsl.optics?.rays ?? []).entries()) {
      const selected = input.selection?.kind === 'ray' && input.selection.index === i;
      // 光源点 + 方向箭头
      const [sx, sy] = this.vp.toScreen(ray.from[0], ray.from[1]);
      ctx.fillStyle = C.ray;
      ctx.beginPath();
      ctx.arc(sx, sy, selected ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      const dir: Vec2 = [Math.cos(ray.angle), Math.sin(ray.angle)];
      const [ex, ey] = this.vp.toScreen(ray.from[0] + dir[0] * 0.3, ray.from[1] + dir[1] * 0.3);
      ctx.strokeStyle = C.ray;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      // 追踪折线
      const result = results?.[i];
      if (!result) continue;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      result.points.forEach((p, k) => {
        const [px, py] = this.vp.toScreen(p[0], p[1]);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = C.rayGlow;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = C.ray;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // 界面事件:法线虚线 + 角度标注 + 全反射标记
      ctx.font = '10px sans-serif';
      for (const ev of result.events) {
        const [qx, qy] = this.vp.toScreen(ev.point[0], ev.point[1]);
        const nLen = 0.22;
        const [nx, ny] = this.vp.toScreen(ev.point[0] + ev.normal[0] * nLen, ev.point[1] + ev.normal[1] * nLen);
        const [nx2, ny2] = this.vp.toScreen(ev.point[0] - ev.normal[0] * nLen, ev.point[1] - ev.normal[1] * nLen);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = C.medium;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx2, ny2);
        ctx.stroke();
        ctx.restore();
        const iDeg = ((ev.angleIn * 180) / Math.PI).toFixed(1);
        const oDeg = ((ev.angleOut * 180) / Math.PI).toFixed(1);
        ctx.fillStyle = C.text;
        ctx.fillText(`i=${iDeg}°`, qx + 6, qy - 6);
        ctx.fillText(ev.kind === 'tir' ? `全反射` : `r=${oDeg}°`, qx + 6, qy + 8);
      }
    }
  }

  // ---------- 直流电路(网格示意图) ----------

  private drawCircuit(ctx: CanvasRenderingContext2D, input: RenderInput): void {
    const circuit = input.dsl.circuit;
    if (!circuit || circuit.branches.length === 0) return;
    const sol = input.sub.circuit && 'result' in input.sub.circuit ? input.sub.circuit.result : null;
    ctx.lineCap = 'round';
    for (const b of circuit.branches) {
      const pa = circuitNodePos(input.dsl, b.from);
      const pb = circuitNodePos(input.dsl, b.to);
      const [ax, ay] = this.vp.toScreen(pa[0], pa[1]);
      const [bx, by] = this.vp.toScreen(pb[0], pb[1]);
      const selected = input.selection?.kind === 'branch' && input.selection.id === b.id;
      const wireColor = selected ? C.select : C.wire;
      // 导线:两端到符号两侧
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const ux = dx / len;
      const uy = dy / len;
      const half = Math.min(14, len * 0.2); // 符号半宽(px)
      const lx = mx - ux * half;
      const ly = my - uy * half;
      const rx = mx + ux * half;
      const ry = my + uy * half;
      ctx.strokeStyle = wireColor;
      ctx.lineWidth = selected ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(lx, ly);
      ctx.moveTo(rx, ry);
      ctx.lineTo(bx, by);
      ctx.stroke();
      // 支路符号
      ctx.strokeStyle = selected ? C.select : C.branch;
      ctx.fillStyle = selected ? C.select : C.branch;
      ctx.lineWidth = 1.8;
      const nx = -uy;
      const ny = ux; // 支路法向(px)
      if (b.kind === 'R') {
        // 矩形电阻框(沿支路方向)
        const wl = Math.min(9, half * 0.6);
        ctx.beginPath();
        ctx.moveTo(lx + nx * wl, ly + ny * wl);
        ctx.lineTo(rx + nx * wl, ry + ny * wl);
        ctx.lineTo(rx - nx * wl, ry - ny * wl);
        ctx.lineTo(lx - nx * wl, ly - ny * wl);
        ctx.closePath();
        ctx.stroke();
      } else if (b.kind === 'source') {
        // 长短平行线(垂直支路;长=正极 to 侧)
        ctx.beginPath();
        ctx.moveTo(mx + ux * 2 + nx * 9, my + uy * 2 + ny * 9);
        ctx.lineTo(mx + ux * 2 - nx * 9, my + uy * 2 - ny * 9);
        ctx.moveTo(mx - ux * 2 + nx * 5, my - uy * 2 + ny * 5);
        ctx.lineTo(mx - ux * 2 - nx * 5, my - uy * 2 - ny * 5);
        ctx.stroke();
      } else if (b.kind === 'meter') {
        ctx.beginPath();
        ctx.arc(mx, my, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = '9px sans-serif';
        ctx.fillText(b.ideal === 'ammeter' ? 'A' : 'V', mx - 3, my + 3);
      } else if (b.kind === 'switch') {
        // 电键:闭合 = 直连;断开 = 撬起杠杆
        ctx.beginPath();
        if (b.closed) {
          ctx.moveTo(lx, ly);
          ctx.lineTo(rx, ry);
        } else {
          ctx.moveTo(lx, ly);
          ctx.lineTo(mx + ux * 2 - nx * 8, my + uy * 2 - ny * 8);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(lx, ly, 1.6, 0, Math.PI * 2);
        ctx.arc(rx, ry, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      // 支路读数:电流(功率)
      if (sol) {
        const I = sol.branchI[b.id];
        if (I !== undefined) {
          ctx.fillStyle = C.branch;
          ctx.font = '10px sans-serif';
          const pw = sol.powers[b.id] ?? 0;
          ctx.fillText(`${b.id} ${Math.abs(I).toFixed(2)}A ${pw.toFixed(1)}W`, mx + nx * 12, my + ny * 12);
        }
      }
    }
    // 节点电压标注
    if (sol) {
      ctx.fillStyle = C.node;
      ctx.font = '10px sans-serif';
      for (const [name, v] of Object.entries(sol.nodeV)) {
        const p = circuitNodePos(input.dsl, name);
        const [sx, sy] = this.vp.toScreen(p[0], p[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(`${name} ${v.toFixed(2)}V`, sx + 5, sy - 5);
      }
    }
  }

  // ---------- 热学 P-V 子视图(屏幕像素叠加) ----------

  private drawThermal(ctx: CanvasRenderingContext2D, input: RenderInput, cssW: number): void {
    const th = input.sub.thermal;
    if (!th || !('result' in th)) return;
    const result = th.result;
    if (result.steps.length === 0) return;
    const W = Math.min(360, cssW * 0.4);
    const H = 260;
    const x0 = cssW - W - 12;
    const y0 = 12;
    const padL = 46;
    const padB = 30;
    const padT = 26;
    const padR = 12;
    // 数据范围(V 横 P 纵)
    let vMin = Infinity;
    let vMax = -Infinity;
    let pMin = Infinity;
    let pMax = -Infinity;
    for (const s of result.states) {
      vMin = Math.min(vMin, s.V);
      vMax = Math.max(vMax, s.V);
      pMin = Math.min(pMin, s.P);
      pMax = Math.max(pMax, s.P);
    }
    const vSpan = Math.max(vMax - vMin, 1e-9);
    const pSpan = Math.max(pMax - pMin, 1e-9);
    vMin -= vSpan * 0.08;
    vMax += vSpan * 0.08;
    pMin -= pSpan * 0.1;
    pMax += pSpan * 0.1;
    const px = (V: number) => x0 + padL + ((V - vMin) / (vMax - vMin)) * (W - padL - padR);
    const py = (P: number) => y0 + H - padB - ((P - pMin) / (pMax - pMin)) * (H - padT - padB);
    // 底板
    ctx.fillStyle = C.thermalBg;
    ctx.strokeStyle = C.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x0, y0, W, H, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.font = '11px sans-serif';
    ctx.fillText('P–V 图', x0 + 10, y0 + 16);
    // 轴 + 刻度
    ctx.strokeStyle = C.text;
    ctx.beginPath();
    ctx.moveTo(px(vMin), py(pMin));
    ctx.lineTo(px(vMax), py(pMin));
    ctx.moveTo(px(vMin), py(pMin));
    ctx.lineTo(px(vMin), py(pMax));
    ctx.stroke();
    ctx.font = '9px sans-serif';
    for (let i = 0; i <= 4; i++) {
      const V = vMin + ((vMax - vMin) * i) / 4;
      ctx.fillText(V.toFixed(3), px(V) - 12, y0 + H - padB + 12);
      const P = pMin + ((pMax - pMin) * i) / 4;
      ctx.fillText((P / 1000).toFixed(1) + 'k', x0 + 6, py(P) + 3);
    }
    ctx.fillText('V/m³', x0 + W - 44, y0 + H - 8);
    ctx.fillText('P', x0 + 8, y0 + padT - 6);
    // 过程曲线
    ctx.strokeStyle = C.thermalCurve;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    for (const step of result.steps) {
      ctx.beginPath();
      step.path.forEach(([P, V], k) => {
        if (k === 0) ctx.moveTo(px(V), py(P));
        else ctx.lineTo(px(V), py(P));
      });
      ctx.stroke();
    }
    // 状态点标号 S0/S1…
    ctx.fillStyle = '#ffd75e';
    ctx.font = '10px sans-serif';
    result.states.forEach((s, i) => {
      const sx = px(s.V);
      const sy = py(s.P);
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(`S${i}`, sx + 6, sy - 4);
    });
  }

  // ---------- 放置虚影 ----------

  private drawGhost(ctx: CanvasRenderingContext2D, ghost: Exclude<Ghost, null>): void {
    ctx.save();
    ctx.setLineDash([5, 4]);
    if (ghost.kind === 'line') {
      this.strokePolyline(ctx, [ghost.from, ghost.to], ghost.conveyor ? C.conveyor : ghost.rails ? C.rails : C.ghost, 2);
    } else if (ghost.kind === 'arc') {
      const pts: Vec2[] = [];
      for (let i = 0; i <= 48; i++) {
        const th = ghost.a0 + ((ghost.a1 - ghost.a0) * i) / 48;
        pts.push([ghost.center[0] + ghost.r * Math.cos(th), ghost.center[1] + ghost.r * Math.sin(th)]);
      }
      this.strokePolyline(ctx, pts, C.arcPipe, 2);
    } else if (ghost.kind === 'board') {
      const [sx, sy] = this.vp.toScreen(ghost.at[0], ghost.at[1]);
      ctx.strokeStyle = C.board;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx, sy, ghost.length * this.vp.scale, 0.08 * this.vp.scale);
    } else if (ghost.kind === 'field') {
      // 场区拖画虚影:矩形对角 / Shift 圆形(圆心→边缘)
      ctx.strokeStyle = ghost.magnetic ? C.fieldB : C.fieldE;
      ctx.lineWidth = 1.5;
      if (ghost.circle) {
        const r = Math.hypot(ghost.to[0] - ghost.from[0], ghost.to[1] - ghost.from[1]);
        const [sx, sy] = this.vp.toScreen(ghost.from[0], ghost.from[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, r * this.vp.scale, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const [sx0, sy0] = this.vp.toScreen(ghost.from[0], ghost.from[1]);
        const [sx1, sy1] = this.vp.toScreen(ghost.to[0], ghost.to[1]);
        ctx.strokeRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
      }
    } else if (ghost.kind === 'medium') {
      // 介质区拖画虚影:矩形对角 / Shift 圆形
      ctx.strokeStyle = C.medium;
      ctx.lineWidth = 1.5;
      if (ghost.circle) {
        const r = Math.hypot(ghost.to[0] - ghost.from[0], ghost.to[1] - ghost.from[1]);
        const [sx, sy] = this.vp.toScreen(ghost.from[0], ghost.from[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, r * this.vp.scale, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const [sx0, sy0] = this.vp.toScreen(ghost.from[0], ghost.from[1]);
        const [sx1, sy1] = this.vp.toScreen(ghost.to[0], ghost.to[1]);
        ctx.strokeRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
      }
    } else if (ghost.kind === 'light') {
      // 光源:点 + 方向箭头预览
      const [sx, sy] = this.vp.toScreen(ghost.from[0], ghost.from[1]);
      const [ex, ey] = this.vp.toScreen(ghost.to[0], ghost.to[1]);
      ctx.fillStyle = C.ray;
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = C.ray;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    } else if (ghost.kind === 'link') {
      // 连接件预览:弹簧锯齿 / 绳线段 / 摆线段+虚线圆
      if (ghost.style === 'spring') {
        this.drawSpringLine(ctx, ghost.from, ghost.to, false);
      } else if (ghost.style === 'rope') {
        this.strokePolyline(ctx, [ghost.from, ghost.to], C.rope, 1.5);
        const [sx, sy] = this.vp.toScreen(ghost.to[0], ghost.to[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.strokeStyle = C.rope;
        ctx.stroke();
      } else {
        this.strokePolyline(ctx, [ghost.from, ghost.to], C.pendulum, 1.5);
        const r = Math.hypot(ghost.to[0] - ghost.from[0], ghost.to[1] - ghost.from[1]);
        const [sx, sy] = this.vp.toScreen(ghost.to[0], ghost.to[1]);
        ctx.beginPath();
        ctx.arc(sx, sy, r * this.vp.scale, 0, Math.PI * 2);
        ctx.strokeStyle = C.pendulum;
        ctx.stroke();
      }
    } else {
      const [sx, sy] = this.vp.toScreen(ghost.point[0], ghost.point[1]);
      const half = 0.06 * this.vp.scale;
      ctx.strokeStyle = C.slider;
      ctx.lineWidth = 1.5;
      if (ghost.free) {
        // 自由粒子落点预览:虚线圈
        ctx.beginPath();
        ctx.arc(sx, sy, half, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(sx - half, sy - 2 * half, 2 * half, 2 * half);
      }
    }
    ctx.restore();
  }
}
