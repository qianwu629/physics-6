/**
 * 画布交互:放置(直轨/圆弧/传送带/导轨/木板/滑块/场区/弹簧/轻绳/摆/引力中心)、选择、端点拖拽、平移缩放。
 * 状态机保持扁平:idle → placing(拖画) / draggingEndpoint / panning / 两步连接(from 已定);
 * 滑块工具每次点击新增一个物体(链上或自由粒子);Esc 复位。
 */
import type { ArcDSL, ConveyorDSL, FieldDSL, FieldRegionDSL, RailDSL, TrackDSL } from '../engine/dsl';
import type { Vec2 } from '../engine/types';
import { circuitNodeNames, circuitNodePos, nextNodeName, setCircuitNode } from './circuitLayout';
import {
  arcContinuation,
  collectEndpoints,
  distToSegment,
  fieldAt,
  nearestStructure,
  objectEditPos,
  snapEndpoint,
  structureKinematics,
} from './geom';
import { nextElementId, nextObjectId } from './ops';
import type { Ghost } from './render';
import type { App } from './state';
import type { Selection } from './state';
import type { Viewport } from './viewport';

type DragState =
  | { kind: 'idle' }
  | { kind: 'panning'; lastX: number; lastY: number }
  | { kind: 'drawLine'; from: Vec2; current: Vec2 }
  | { kind: 'drawField'; from: Vec2; current: Vec2; magnetic: boolean }
  | { kind: 'drawMedium'; from: Vec2; current: Vec2 }
  | { kind: 'drawLight'; from: Vec2; current: Vec2 }
  | { kind: 'dragEndpoint'; structId: string; end: 'from' | 'to' }
  | { kind: 'springFrom'; a: string }
  | { kind: 'ropeFrom'; a: string }
  | { kind: 'pendulumFrom'; obj: string };

export class Placement {
  private drag: DragState = { kind: 'idle' };
  private ghost: Ghost = null;

  constructor(
    private readonly app: App,
    private readonly vp: Viewport,
    private readonly canvas: HTMLCanvasElement,
  ) {
    canvas.addEventListener('mousedown', (e) => this.onDown(e));
    canvas.addEventListener('mousemove', (e) => this.onMove(e));
    window.addEventListener('mouseup', (e) => this.onUp(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.cancel();
    });
  }

  getGhost(): Ghost {
    return this.ghost;
  }

  cancel(): void {
    this.drag = { kind: 'idle' };
    this.ghost = null;
    this.app.setTool('select');
  }

  private worldPos(e: MouseEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return this.vp.toWorld(e.clientX - rect.left, e.clientY - rect.top);
  }

  private snapTol(): number {
    return 12 / this.vp.scale;
  }

  /** 物体当前位置(引擎态优先,编译失败退化 DSL 初始位形) */
  private objectPos(objId: string): Vec2 | null {
    const st = this.app.state;
    return st.engine?.state.objects.get(objId)?.pos ?? objectEditPos(st.dsl, objId);
  }

  /** 命中物体(任意,按距离最近),返回物体 id */
  private hitObject(p: Vec2): string | null {
    let best: string | null = null;
    let bestD = this.snapTol();
    for (const init of this.app.state.dsl.init) {
      const pos = this.objectPos(init.obj);
      if (!pos) continue;
      const d = Math.hypot(pos[0] - p[0], pos[1] - p[1]);
      if (d <= bestD) {
        best = init.obj;
        bestD = d;
      }
    }
    return best;
  }

  /** 命中链上初始化的物体(绳端点限定) */
  private hitChainObject(p: Vec2): string | null {
    const id = this.hitObject(p);
    if (!id) return null;
    const init = this.app.state.dsl.init.find((i) => i.obj === id);
    return init && 'on' in init ? id : null;
  }

  // ---------- 鼠标 ----------

  private onDown(e: MouseEvent): void {
    if (e.button !== 0) return;
    const p = this.worldPos(e);
    const tool = this.app.state.tool;

    if (tool === 'select') {
      // 选中直线结构的端点手柄 → 拖拽端点
      const sel = this.app.state.selection;
      if (sel?.kind === 'structure') {
        const st = this.app.state.dsl.structures.find((x) => x.id === sel.id);
        if (st && st.type !== 'arc') {
          for (const key of ['from', 'to'] as const) {
            if (Math.hypot(st[key][0] - p[0], st[key][1] - p[1]) <= this.snapTol()) {
              this.drag = { kind: 'dragEndpoint', structId: st.id, end: key };
              return;
            }
          }
        }
      }
      // 命中测试:物体 > 引力中心/摆支点 > 连接件 > 木板 > 结构 > 场区
      const hit = this.hitTest(p);
      if (hit) {
        this.app.setSelection(hit);
        return;
      }
      // 空白:平移
      this.drag = { kind: 'panning', lastX: e.clientX, lastY: e.clientY };
      return;
    }

    if (tool === 'track' || tool === 'conveyor' || tool === 'rails') {
      const snap = snapEndpoint(collectEndpoints(this.app.state.dsl), p, this.snapTol());
      const from: Vec2 = snap ? [...snap.pos] : p;
      this.drag = { kind: 'drawLine', from, current: from };
      return;
    }

    if (tool === 'fieldE' || tool === 'fieldB') {
      // 场区拖画:按下点为矩形一角(或圆心),松手点定对角(或半径)
      this.drag = { kind: 'drawField', from: p, current: p, magnetic: tool === 'fieldB' };
      return;
    }

    if (tool === 'medium') {
      // 介质区拖画(同场区交互)
      this.drag = { kind: 'drawMedium', from: p, current: p };
      return;
    }

    if (tool === 'light') {
      // 光源:按下定位,拖出方向
      this.drag = { kind: 'drawLight', from: p, current: p };
      return;
    }

    if (tool === 'resistor' || tool === 'source' || tool === 'ammeter' || tool === 'voltmeter' || tool === 'switch') {
      // 电路支路:拖线(0.5 m 网格吸附),端点即节点
      const snap: Vec2 = [Math.round(p[0] * 2) / 2, Math.round(p[1] * 2) / 2];
      this.drag = { kind: 'drawLine', from: snap, current: snap };
      return;
    }

    if (tool === 'arc') {
      this.placeArc(p, e.shiftKey);
      return;
    }

    if (tool === 'board') {
      this.placeBoard(p);
      return;
    }

    if (tool === 'slider') {
      this.placeSlider(p);
      return;
    }

    if (tool === 'gravity') {
      this.placeGravityCenter(p);
      return;
    }

    if (tool === 'spring') {
      this.springClick(p);
      return;
    }

    if (tool === 'rope') {
      this.ropeClick(p);
      return;
    }

    if (tool === 'pendulum') {
      this.pendulumClick(p);
    }
  }

  private onMove(e: MouseEvent): void {
    const p = this.worldPos(e);
    const tool = this.app.state.tool;

    if (this.drag.kind === 'panning') {
      this.vp.panBy(e.clientX - this.drag.lastX, e.clientY - this.drag.lastY);
      this.drag.lastX = e.clientX;
      this.drag.lastY = e.clientY;
      return;
    }

    if (this.drag.kind === 'drawLine') {
      const circuitTool = tool === 'resistor' || tool === 'source' || tool === 'ammeter' || tool === 'voltmeter' || tool === 'switch';
      if (circuitTool) {
        // 电路:0.5 m 网格吸附
        this.drag.current = [Math.round(p[0] * 2) / 2, Math.round(p[1] * 2) / 2];
      } else {
        const snap = snapEndpoint(collectEndpoints(this.app.state.dsl), p, this.snapTol());
        this.drag.current = snap ? [...snap.pos] : p;
      }
      this.ghost = {
        kind: 'line',
        from: this.drag.from,
        to: this.drag.current,
        conveyor: tool === 'conveyor',
        rails: tool === 'rails',
      };
      return;
    }

    if (this.drag.kind === 'drawField') {
      this.drag.current = p;
      this.ghost = {
        kind: 'field',
        from: this.drag.from,
        to: p,
        magnetic: this.drag.magnetic,
        circle: e.shiftKey,
      };
      return;
    }

    if (this.drag.kind === 'drawMedium') {
      this.drag.current = p;
      this.ghost = { kind: 'medium', from: this.drag.from, to: p, circle: e.shiftKey };
      return;
    }

    if (this.drag.kind === 'drawLight') {
      this.drag.current = p;
      this.ghost = { kind: 'light', from: this.drag.from, to: p };
      return;
    }

    if (this.drag.kind === 'dragEndpoint') {
      const { structId, end } = this.drag;
      const snap = snapEndpoint(collectEndpoints(this.app.state.dsl), p, this.snapTol());
      const target: Vec2 = snap ? [...snap.pos] : p;
      this.app.mutate((d) => {
        const st = d.structures.find((x) => x.id === structId);
        if (st && st.type !== 'arc') st[end] = target;
      });
      return;
    }

    // 两步连接件的第二步预览(起点物体 → 光标)
    if (this.drag.kind === 'springFrom') {
      const pa = this.objectPos(this.drag.a);
      const hit = this.hitObject(p);
      const hp = hit && hit !== this.drag.a ? this.objectPos(hit) : null;
      this.ghost = pa ? { kind: 'link', from: pa, to: hp ?? p, style: 'spring' } : null;
      return;
    }
    if (this.drag.kind === 'ropeFrom') {
      const pa = this.objectPos(this.drag.a);
      this.ghost = pa ? { kind: 'link', from: pa, to: p, style: 'rope' } : null;
      return;
    }
    if (this.drag.kind === 'pendulumFrom') {
      const pb = this.objectPos(this.drag.obj);
      this.ghost = pb ? { kind: 'link', from: pb, to: p, style: 'pendulum' } : null;
      return;
    }

    // 悬停虚影
    if (tool === 'arc') {
      this.ghost = this.arcGhost(p, e.shiftKey);
    } else if (tool === 'board') {
      const ground = this.app.state.dsl.env?.ground ?? 0;
      const snap = snapEndpoint(collectEndpoints(this.app.state.dsl), p, this.snapTol());
      this.ghost = { kind: 'board', at: snap ? [...snap.pos] : [p[0], ground], length: 0.6 };
    } else if (tool === 'slider') {
      const hit = nearestStructure(this.app.state.dsl, p);
      // 靠近结构 → 吸附到链上;空白处 → 预览自由粒子落点
      this.ghost =
        hit && hit.d <= this.snapTol()
          ? { kind: 'slider', point: hit.point, free: false }
          : { kind: 'slider', point: p, free: true };
    } else if (tool === 'gravity') {
      this.ghost = null;
    } else if (tool === 'track' || tool === 'conveyor' || tool === 'fieldE' || tool === 'fieldB' || tool === 'rails') {
      this.ghost = null;
    }
  }

  private onUp(e: MouseEvent): void {
    if (this.drag.kind === 'drawLine') {
      const { from, current } = this.drag;
      const tool = this.app.state.tool;
      this.drag = { kind: 'idle' };
      this.ghost = null;
      if (Math.hypot(current[0] - from[0], current[1] - from[1]) < 0.02) return; // 太短忽略
      if (tool === 'rails') this.createRails(from, current);
      else if (tool === 'resistor' || tool === 'source' || tool === 'ammeter' || tool === 'voltmeter' || tool === 'switch')
        this.createBranch(tool, from, current);
      else this.createLine(tool === 'conveyor', from, current);
      return;
    }
    if (this.drag.kind === 'drawField') {
      const { from, current, magnetic } = this.drag;
      this.drag = { kind: 'idle' };
      this.ghost = null;
      if (Math.hypot(current[0] - from[0], current[1] - from[1]) < 0.02) return; // 太小忽略
      // 默认矩形(对角两点);按住 Shift 松手 → 圆形(圆心→边缘)
      this.createField(magnetic, from, current, e.shiftKey);
      return;
    }
    if (this.drag.kind === 'drawMedium') {
      const { from, current } = this.drag;
      this.drag = { kind: 'idle' };
      this.ghost = null;
      if (Math.hypot(current[0] - from[0], current[1] - from[1]) < 0.02) return;
      this.createMedium(from, current, e.shiftKey);
      return;
    }
    if (this.drag.kind === 'drawLight') {
      const { from, current } = this.drag;
      this.drag = { kind: 'idle' };
      this.ghost = null;
      this.createLight(from, current);
      return;
    }
    if (this.drag.kind !== 'idle') {
      this.drag = { kind: 'idle' };
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    this.vp.zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
  }

  // ---------- 命中测试 ----------

  private hitTest(p: Vec2): Selection {
    const dsl = this.app.state.dsl;
    // 物体(引擎位置;编译失败时退化初始位形)
    const obj = this.hitObject(p);
    if (obj) return { kind: 'slider', id: obj };
    // 引力中心
    for (const c of dsl.gravity?.centers ?? []) {
      if (Math.hypot(c.pos[0] - p[0], c.pos[1] - p[1]) <= this.snapTol()) return { kind: 'gravity', id: c.id! };
    }
    // 摆(支点/摆线)
    for (const pd of dsl.pendulums ?? []) {
      if (Math.hypot(pd.pivot[0] - p[0], pd.pivot[1] - p[1]) <= this.snapTol()) return { kind: 'pendulum', id: pd.id };
      const bob = this.objectPos(pd.obj);
      if (bob && distToSegment(p, pd.pivot, bob) <= this.snapTol()) return { kind: 'pendulum', id: pd.id };
    }
    // 弹簧(连线)
    for (const sp of dsl.springs ?? []) {
      const pa = this.objectPos(sp.a);
      const pb = sp.b ? this.objectPos(sp.b) : (sp.anchor ?? null);
      if (pa && pb && distToSegment(p, pa, pb) <= this.snapTol()) return { kind: 'spring', id: sp.id };
    }
    // 绳(两侧线段)
    for (const r of dsl.ropes ?? []) {
      const pa = this.objectPos(r.a);
      const pb = this.objectPos(r.b);
      if (pa && distToSegment(p, pa, r.pulleyA) <= this.snapTol()) return { kind: 'rope', id: r.id };
      if (pb && distToSegment(p, pb, r.pulleyB) <= this.snapTol()) return { kind: 'rope', id: r.id };
    }
    // 光源点
    for (const [i, ray] of (dsl.optics?.rays ?? []).entries()) {
      if (Math.hypot(ray.from[0] - p[0], ray.from[1] - p[1]) <= this.snapTol()) return { kind: 'ray', index: i };
    }
    // 电路支路(节点间线段)
    for (const b of dsl.circuit?.branches ?? []) {
      const pa = circuitNodePos(dsl, b.from);
      const pb = circuitNodePos(dsl, b.to);
      if (distToSegment(p, pa, pb) <= this.snapTol()) return { kind: 'branch', id: b.id };
    }
    // 光学介质(点在区内)
    for (const m of dsl.optics?.media ?? []) {
      const r = m.region;
      if (r.shape === 'rect') {
        const [x0, x1] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
        const [y0, y1] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)];
        if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1) return { kind: 'medium', id: m.id };
      } else if (Math.hypot(p[0] - r.center[0], p[1] - r.center[1]) <= r.r) {
        return { kind: 'medium', id: m.id };
      }
    }
    // 木板
    const cp = dsl.couplings?.[0];
    if (cp) {
      const [bx, by] = cp.boardAt;
      if (p[0] >= bx - 0.02 && p[0] <= bx + cp.boardLength + 0.02 && p[1] <= by + 0.05 && p[1] >= by - 0.12) {
        return { kind: 'board', id: cp.bottom };
      }
    }
    // 结构
    const hit = nearestStructure(dsl, p);
    if (hit && hit.d <= this.snapTol()) return { kind: 'structure', id: hit.structId };
    // 场区(点在区内即命中)
    const f = fieldAt(dsl, p);
    if (f) return { kind: 'field', id: f.id };
    return null;
  }

  // ---------- 放置动作 ----------

  private createLine(conveyor: boolean, from: Vec2, to: Vec2): void {
    this.app.mutate((d) => {
      const ids = new Set(d.structures.map((s) => s.id));
      if (conveyor) {
        const st: ConveyorDSL = { type: 'conveyor', id: nextElementId('C', ids), from, to, mu: 0.4, belt: 1 };
        d.structures.push(st);
        this.app.setSelection({ kind: 'structure', id: st.id });
      } else {
        const st: TrackDSL = { type: 'track', id: nextElementId('T', ids), from, to, mu: 0 };
        d.structures.push(st);
        this.app.setSelection({ kind: 'structure', id: st.id });
      }
    });
  }

  private createRails(from: Vec2, to: Vec2): void {
    this.app.mutate((d) => {
      const ids = new Set(d.structures.map((s) => s.id));
      const st: RailDSL = {
        type: 'rails',
        id: nextElementId('rail', ids),
        from,
        to,
        mu: 0,
        B: 1,
        L: 1,
        circuit: { R: 1 },
      };
      d.structures.push(st);
      this.app.setSelection({ kind: 'structure', id: st.id });
    });
  }

  /** 介质区拖画落笔:circle = 圆心 from + 边缘 current;否则矩形对角(同场区交互) */
  private createMedium(from: Vec2, to: Vec2, circle: boolean): void {
    this.app.mutate((d) => {
      d.optics = d.optics ?? {};
      d.optics.media = d.optics.media ?? [];
      const ids = new Set(d.optics.media.map((m) => m.id));
      const id = nextElementId('m', ids);
      const q = (v: number) => Math.round(v * 1e4) / 1e4;
      const region: FieldRegionDSL = circle
        ? { shape: 'circle', center: [q(from[0]), q(from[1])], r: q(Math.hypot(to[0] - from[0], to[1] - from[1])) }
        : { shape: 'rect', x0: q(from[0]), y0: q(from[1]), x1: q(to[0]), y1: q(to[1]) };
      d.optics.media.push({ id, region, n: 1.5 });
      this.app.setSelection({ kind: 'medium', id });
    });
  }

  /** 光源:from 定位,angle = 拖拽方向(无拖拽时默认 +x) */
  private createLight(from: Vec2, to: Vec2): void {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const angle = Math.hypot(dx, dy) < 0.02 ? 0 : Math.atan2(dy, dx);
    this.app.mutate((d) => {
      d.optics = d.optics ?? {};
      d.optics.rays = d.optics.rays ?? [];
      d.optics.rays.push({
        from: [Math.round(from[0] * 1e4) / 1e4, Math.round(from[1] * 1e4) / 1e4],
        angle: Math.round(angle * 1e4) / 1e4,
      });
      this.app.setSelection({ kind: 'ray', index: d.optics.rays.length - 1 });
    });
  }

  /** 电路支路:端点吸附既有节点(布局坐标近者)或新建节点(n0/n1…) */
  private ensureNode(d: Parameters<typeof setCircuitNode>[0], p: Vec2): string {
    for (const name of circuitNodeNames(d)) {
      const pos = circuitNodePos(d, name);
      if (Math.hypot(pos[0] - p[0], pos[1] - p[1]) <= this.snapTol()) return name;
    }
    const name = nextNodeName(d);
    setCircuitNode(d, name, p);
    return name;
  }

  private createBranch(tool: 'resistor' | 'source' | 'ammeter' | 'voltmeter' | 'switch', from: Vec2, to: Vec2): void {
    this.app.mutate((d) => {
      d.circuit = d.circuit ?? { branches: [] };
      const ids = new Set(d.circuit.branches.map((b) => b.id));
      const fromName = this.ensureNode(d, from);
      const toName = this.ensureNode(d, to);
      if (fromName === toName) return;
      if (tool === 'resistor') {
        const id = nextElementId('R', ids);
        d.circuit.branches.push({ id, kind: 'R', from: fromName, to: toName, R: 2 });
        this.app.setSelection({ kind: 'branch', id });
      } else if (tool === 'source') {
        const id = nextElementId('E', ids);
        d.circuit.branches.push({ id, kind: 'source', from: fromName, to: toName, emf: 6, r: 0 });
        this.app.setSelection({ kind: 'branch', id });
      } else if (tool === 'ammeter' || tool === 'voltmeter') {
        const id = nextElementId(tool === 'ammeter' ? 'A' : 'V', ids);
        d.circuit.branches.push({ id, kind: 'meter', from: fromName, to: toName, ideal: tool });
        this.app.setSelection({ kind: 'branch', id });
      } else {
        const id = nextElementId('S', ids);
        d.circuit.branches.push({ id, kind: 'switch', from: fromName, to: toName, closed: true });
        this.app.setSelection({ kind: 'branch', id });
      }
    });
  }

  /** 场区拖画落笔:circle = 圆心 from + 边缘 current;否则矩形对角 */
  private createField(magnetic: boolean, from: Vec2, to: Vec2, circle: boolean): void {
    this.app.mutate((d) => {
      d.fields = d.fields ?? [];
      const ids = new Set(d.fields.map((f) => f.id));
      const region: FieldRegionDSL = circle
        ? {
            shape: 'circle',
            center: [Math.round(from[0] * 1e4) / 1e4, Math.round(from[1] * 1e4) / 1e4],
            r: Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) * 1e4) / 1e4,
          }
        : {
            shape: 'rect',
            x0: Math.round(from[0] * 1e4) / 1e4,
            y0: Math.round(from[1] * 1e4) / 1e4,
            x1: Math.round(to[0] * 1e4) / 1e4,
            y1: Math.round(to[1] * 1e4) / 1e4,
          };
      const f: FieldDSL = magnetic
        ? { type: 'field', id: nextElementId('B', ids), kind: 'B', region, B: 1 }
        : { type: 'field', id: nextElementId('E', ids), kind: 'E', region, E: [1, 0] };
      d.fields.push(f);
      this.app.setSelection({ kind: 'field', id: f.id });
    });
  }

  private arcGhost(p: Vec2, flip: boolean): Ghost {
    const snap = snapEndpoint(collectEndpoints(this.app.state.dsl), p, this.snapTol());
    const extent = (flip ? -1 : 1) * Math.PI;
    if (snap) {
      const { center, a0, a1 } = arcContinuation(snap, 0.4, extent);
      return { kind: 'arc', center, r: 0.4, a0, a1 };
    }
    // 自由放置:以 p 为圆心的上半圆(左→右)
    return { kind: 'arc', center: p, r: 0.4, a0: Math.PI, a1: 0 };
  }

  private placeArc(p: Vec2, flip: boolean): void {
    const ghost = this.arcGhost(p, flip);
    if (ghost?.kind !== 'arc') return;
    this.app.mutate((d) => {
      const ids = new Set(d.structures.map((s) => s.id));
      const st: ArcDSL = {
        type: 'arc',
        id: nextElementId('A', ids),
        center: ghost.center,
        r: ghost.r,
        a0: ghost.a0,
        a1: ghost.a1,
        mode: 'pipe',
        mu: 0,
      };
      d.structures.push(st);
      this.app.setSelection({ kind: 'structure', id: st.id });
    });
  }

  private placeBoard(p: Vec2): void {
    const dsl = this.app.state.dsl;
    const ground = dsl.env?.ground ?? 0;
    const snap = snapEndpoint(collectEndpoints(dsl), p, this.snapTol());
    const at: Vec2 = snap ? [...snap.pos] : [p[0], ground];
    this.app.mutate((d) => {
      // 已存在木板 → 移动位置
      if (d.couplings?.[0]) {
        d.couplings[0].boardAt = at;
        return;
      }
      const sliderId = d.init.find((i) => 'on' in i)?.obj;
      if (!sliderId) return; // 无链上滑块时先放滑块
      if (!d.objects.some((o) => o.id === 'board')) {
        d.objects.push({ id: 'board', m: 0.2 });
      }
      d.couplings = [
        {
          type: 'stack',
          top: sliderId,
          bottom: 'board',
          mu: 0.4,
          ground: { mu: 0.1 },
          boardLength: 0.6,
          boardAt: at,
        },
      ];
    });
    if (this.app.state.dsl.couplings?.[0]) this.app.setSelection({ kind: 'board', id: 'board' });
  }

  /** 滑块工具:每次点击新增一个物体(点轨道 = 链上滑块,点空白 = 自由粒子) */
  private placeSlider(p: Vec2): void {
    const hit = nearestStructure(this.app.state.dsl, p);
    const free = !hit || hit.d > this.snapTol() * 2;
    let newId = '';
    this.app.mutate((d) => {
      newId = nextObjectId(d, free ? 'particle' : 'slider');
      d.objects.push({ id: newId, m: 1 });
      if (free) {
        d.init.push({ obj: newId, at: [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4], vel: [1, 0] });
      } else {
        d.init.push({ obj: newId, on: hit!.structId, s: Math.round(hit!.s * 1e4) / 1e4, v: 0 });
      }
    });
    if (newId) this.app.setSelection({ kind: 'slider', id: newId });
  }

  /** 引力中心:单击放置(自动建 gravity 节),面板改 M */
  private placeGravityCenter(p: Vec2): void {
    this.app.mutate((d) => {
      d.gravity = d.gravity ?? {};
      d.gravity.centers = d.gravity.centers ?? [];
      const ids = new Set(d.gravity.centers.map((c) => c.id!));
      const id = nextElementId('c', ids);
      d.gravity.centers.push({
        id,
        pos: [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4],
        M: 10,
      });
      this.app.setSelection({ kind: 'gravity', id });
    });
  }

  /** 弹簧:第一击端 a(物体),第二击端 b(物体)或空白(锚点) */
  private springClick(p: Vec2): void {
    if (this.drag.kind !== 'springFrom') {
      const a = this.hitObject(p);
      if (!a) return;
      this.drag = { kind: 'springFrom', a };
      return;
    }
    const a = this.drag.a;
    const b = this.hitObject(p);
    const anchor = b === null || b === a ? p : null;
    this.app.mutate((d) => {
      d.springs = d.springs ?? [];
      const ids = new Set(d.springs.map((s) => s.id));
      const id = nextElementId('sp', ids);
      if (anchor) {
        d.springs.push({
          id,
          a,
          anchor: [Math.round(anchor[0] * 1e4) / 1e4, Math.round(anchor[1] * 1e4) / 1e4],
          k: 10,
          L0: 0.5,
        });
      } else {
        d.springs.push({ id, a, b: b!, k: 10, L0: 0.5 });
      }
      this.app.setSelection({ kind: 'spring', id });
    });
    this.drag = { kind: 'idle' };
    this.ghost = null;
  }

  /** 轻绳:依次点两个链上物体;滑轮默认沿各自轨道切向外推 1 m(保证共线),L = 初始 ℓ 和 */
  private ropeClick(p: Vec2): void {
    if (this.drag.kind !== 'ropeFrom') {
      const a = this.hitChainObject(p);
      if (!a) return;
      this.drag = { kind: 'ropeFrom', a };
      return;
    }
    const a = this.drag.a;
    const b = this.hitChainObject(p);
    if (!b || b === a) return; // 继续等待有效第二端
    this.app.mutate((d) => {
      const pulley = (objId: string): Vec2 => {
        const init = d.init.find((i) => i.obj === objId);
        const st = init && 'on' in init ? d.structures.find((x) => x.id === init.on) : null;
        if (!init || !('on' in init) || !st) return [0, 0];
        const k = structureKinematics(st, init.s);
        return [k.pos[0] + k.tangent[0], k.pos[1] + k.tangent[1]];
      };
      const pa = pulley(a);
      const pb = pulley(b);
      const pa0 = objectEditPos(d, a)!;
      const pb0 = objectEditPos(d, b)!;
      const L = Math.hypot(pa[0] - pa0[0], pa[1] - pa0[1]) + Math.hypot(pb[0] - pb0[0], pb[1] - pb0[1]);
      d.ropes = d.ropes ?? [];
      const ids = new Set(d.ropes.map((r) => r.id));
      const id = nextElementId('rope', ids);
      d.ropes.push({
        id,
        a,
        b,
        pulleyA: [Math.round(pa[0] * 1e4) / 1e4, Math.round(pa[1] * 1e4) / 1e4],
        pulleyB: [Math.round(pb[0] * 1e4) / 1e4, Math.round(pb[1] * 1e4) / 1e4],
        L: Math.round(L * 1e4) / 1e4,
      });
      this.app.setSelection({ kind: 'rope', id });
    });
    this.drag = { kind: 'idle' };
    this.ghost = null;
  }

  /** 摆:第一击自由粒子物体,第二击支点;L = 两点距离 */
  private pendulumClick(p: Vec2): void {
    if (this.drag.kind !== 'pendulumFrom') {
      const id = this.hitObject(p);
      if (!id) return;
      const init = this.app.state.dsl.init.find((i) => i.obj === id);
      if (!init || !('at' in init)) return; // 摆物体须自由初始化
      this.drag = { kind: 'pendulumFrom', obj: id };
      return;
    }
    const obj = this.drag.obj;
    this.app.mutate((d) => {
      const bob = objectEditPos(d, obj);
      if (!bob) return;
      const L = Math.hypot(p[0] - bob[0], p[1] - bob[1]);
      if (L < 1e-6) return;
      d.pendulums = d.pendulums ?? [];
      const ids = new Set(d.pendulums.map((x) => x.id));
      const id = nextElementId('pend', ids);
      d.pendulums.push({
        id,
        obj,
        pivot: [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4],
        L: Math.round(L * 1e4) / 1e4,
        kind: 'rope',
      });
      this.app.setSelection({ kind: 'pendulum', id });
    });
    this.drag = { kind: 'idle' };
    this.ghost = null;
  }
}
