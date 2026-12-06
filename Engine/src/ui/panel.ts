/** 右侧参数面板:全局环境 + 物体列表 + 选中元件参数 + 删除。输入 change 时经 app.mutate 生效并即时重编译。 */
import type { ArcDSL, ConveyorDSL, FieldDSL, RailDSL, SceneDSL, ThermalProcessDSL, TrackDSL } from '../engine/dsl';
import { deleteObject } from './ops';
import type { App } from './state';

const MODE_LABEL: Record<string, string> = {
  pipe: '管道(双侧约束)',
  inner: '内轨(环内侧)',
  outer: '外轨(球面外侧)',
};

const ONEWAY_LABEL: Record<string, string> = {
  '': '双向(可拉可压)',
  pullOnly: '只拉(拉伸有力)',
  pushOnly: '只推(压缩有力)',
};

export class Panel {
  private readonly root: HTMLElement;

  constructor(private readonly app: App) {
    const el = document.getElementById('panel');
    if (!el) throw new Error('页面结构缺失:#panel');
    this.root = el;
  }

  render(): void {
    const { dsl, selection } = this.app.state;
    this.root.innerHTML = '';
    this.renderEnv(dsl);
    this.renderObjectList(dsl);
    this.renderThermal(dsl);
    this.renderTransformer(dsl);
    this.renderTransmission(dsl);

    if (!selection) {
      this.root.insertAdjacentHTML(
        'beforeend',
        '<div class="pgroup"><h2>未选中</h2><p class="hint">单击画布中的元件查看/修改参数;从左侧工具栏选择元件后在画布上放置。</p></div>',
      );
      return;
    }

    if (selection.kind === 'structure') {
      const st = dsl.structures.find((s) => s.id === selection.id);
      if (st) this.renderStructure(dsl, st);
      return;
    }
    if (selection.kind === 'board') {
      this.renderBoard(dsl);
      return;
    }
    if (selection.kind === 'field') {
      const f = (dsl.fields ?? []).find((x) => x.id === selection.id);
      if (f) this.renderField(dsl, f);
      return;
    }
    if (selection.kind === 'slider') {
      this.renderSlider(dsl, selection.id);
      return;
    }
    if (selection.kind === 'spring') {
      const sp = (dsl.springs ?? []).find((x) => x.id === selection.id);
      if (sp) this.renderSpring(dsl, sp.id);
      return;
    }
    if (selection.kind === 'rope') {
      const r = (dsl.ropes ?? []).find((x) => x.id === selection.id);
      if (r) this.renderRope(dsl, r.id);
      return;
    }
    if (selection.kind === 'pendulum') {
      const p = (dsl.pendulums ?? []).find((x) => x.id === selection.id);
      if (p) this.renderPendulum(dsl, p.id);
      return;
    }
    if (selection.kind === 'gravity') {
      const c = (dsl.gravity?.centers ?? []).find((x) => x.id === selection.id);
      if (c) this.renderGravityCenter(dsl, c.id!);
      return;
    }
    if (selection.kind === 'medium') {
      const m = (dsl.optics?.media ?? []).find((x) => x.id === selection.id);
      if (m) this.renderMedium(dsl, m.id);
      return;
    }
    if (selection.kind === 'ray') {
      const ray = (dsl.optics?.rays ?? [])[selection.index];
      if (ray) this.renderRay(dsl, selection.index);
      return;
    }
    if (selection.kind === 'branch') {
      const b = (dsl.circuit?.branches ?? []).find((x) => x.id === selection.id);
      if (b) this.renderBranch(dsl, b.id);
    }
  }

  // ---------- 全局 ----------

  private renderEnv(dsl: SceneDSL): void {
    const group = this.group('全局环境');
    this.numRow(group, '重力加速度 g', dsl.env?.g ?? 9.8, 'm/s²', 0.1, (v) =>
      this.app.mutate((d) => {
        d.env = { ...d.env, g: v };
      }),
    );
    this.numRow(group, '地面高度', dsl.env?.ground ?? 0, 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        d.env = { ...d.env, ground: v };
      }),
    );
    // 万有引力(引力中心工具自动启用;pairwise = 自由物体两两相吸)
    if (dsl.gravity) {
      this.numRow(group, '引力常数 G', dsl.gravity.G ?? 1, '', 0.5, (v) =>
        this.app.mutate((d) => {
          if (d.gravity && v > 0) d.gravity.G = v;
        }),
      );
      this.checkRow(group, '两两相吸(双星)', dsl.gravity.pairwise === true, (on) =>
        this.app.mutate((d) => {
          if (d.gravity) d.gravity.pairwise = on;
        }),
      );
    } else {
      const row = document.createElement('div');
      row.className = 'prow';
      const btn = document.createElement('button');
      btn.textContent = '启用万有引力';
      btn.addEventListener('click', () =>
        this.app.mutate((d) => {
          d.gravity = { G: 1 };
        }),
      );
      row.appendChild(btn);
      group.appendChild(row);
    }
    // 独立子系统节(热学/变压器/输电)启用按钮
    const enables: Array<[string, () => void]> = [];
    if (!dsl.thermal) {
      enables.push([
        '启用热学过程',
        () =>
          this.app.mutate((d) => {
            d.thermal = { gas: { n: 1 }, initial: { P: 1e5, V: 0.01 }, processes: [{ kind: 'isothermal', V: 0.02 }] };
          }),
      ]);
    }
    if (!dsl.transformer) {
      enables.push([
        '启用变压器',
        () =>
          this.app.mutate((d) => {
            d.transformer = { U1: 220, n1: 2, n2: 1, load: 10 };
          }),
      ]);
    }
    if (!dsl.transmission) {
      enables.push([
        '启用远距输电',
        () =>
          this.app.mutate((d) => {
            d.transmission = { U: 220, nUp: [1, 10], lineR: 5, nDown: [10, 1], load: 20 };
          }),
      ]);
    }
    if (enables.length > 0) {
      const row = document.createElement('div');
      row.className = 'prow';
      for (const [text, fn] of enables) {
        const btn = document.createElement('button');
        btn.textContent = text;
        btn.addEventListener('click', fn);
        row.appendChild(btn);
      }
      group.appendChild(row);
    }
  }

  /** 物体列表(点击选中) */
  private renderObjectList(dsl: SceneDSL): void {
    if (dsl.objects.length === 0) return;
    const group = this.group('物体');
    const boardId = dsl.couplings?.[0]?.bottom ?? null;
    for (const o of dsl.objects) {
      if (o.id === boardId) continue;
      const init = dsl.init.find((i) => i.obj === o.id);
      const row = document.createElement('div');
      row.className = 'prow';
      const btn = document.createElement('button');
      btn.textContent = `${o.id}(${!init ? '无初值' : 'at' in init ? '自由粒子' : '滑块'}, m=${o.m}kg)`;
      btn.addEventListener('click', () => this.app.setSelection({ kind: 'slider', id: o.id }));
      row.appendChild(btn);
      group.appendChild(row);
    }
  }

  // ---------- 结构 ----------

  private renderStructure(_dsl: SceneDSL, st: SceneDSL['structures'][number]): void {
    const title =
      st.type === 'arc'
        ? `圆弧 ${st.id}`
        : st.type === 'conveyor'
          ? `传送带 ${st.id}`
          : st.type === 'rails'
            ? `导轨 ${st.id}`
            : `直轨 ${st.id}`;
    const group = this.group(title);
    this.numRow(group, '摩擦系数 μ', st.mu ?? 0, '', 0.05, (v) =>
      this.app.mutate((d) => {
        const t = d.structures.find((x) => x.id === st.id);
        if (t) t.mu = Math.max(0, v);
      }),
    );

    if (st.type === 'conveyor') {
      this.numRow(group, '带速(±)', st.belt, 'm/s', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as ConveyorDSL | undefined;
          if (t) t.belt = v;
        }),
      );
    }

    if (st.type === 'rails') {
      const rail = st as RailDSL;
      this.numRow(group, '磁感应强度 B', rail.B, 'T', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as RailDSL | undefined;
          if (t && v > 0) t.B = v;
        }),
      );
      this.numRow(group, '导轨间距 L', rail.L, 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as RailDSL | undefined;
          if (t && v > 0) t.L = v;
        }),
      );
      this.numRow(group, '回路电阻 R', rail.circuit.R ?? 0, 'Ω', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as RailDSL | undefined;
          if (t && v >= 0) t.circuit = { ...t.circuit, R: v };
        }),
      );
      this.numRow(group, '回路电容 C', rail.circuit.C ?? 0, 'F', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as RailDSL | undefined;
          if (t && v >= 0) t.circuit = { ...t.circuit, C: v };
        }),
      );
    }

    if (st.type === 'arc') {
      this.numRow(group, '半径 r', st.r, 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as ArcDSL | undefined;
          if (t && v > 0) t.r = v;
        }),
      );
      this.numRow(group, '起始角 a0', ((st.a0 ?? Math.PI) * 180) / Math.PI, '°', 15, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as ArcDSL | undefined;
          if (t) t.a0 = (v * Math.PI) / 180;
        }),
      );
      this.numRow(group, '终止角 a1', ((st.a1 ?? 0) * 180) / Math.PI, '°', 15, (v) =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as ArcDSL | undefined;
          if (t) t.a1 = (v * Math.PI) / 180;
        }),
      );
      const row = document.createElement('div');
      row.className = 'prow';
      row.innerHTML = `<label>约束模式</label>`;
      const sel = document.createElement('select');
      for (const m of ['pipe', 'inner', 'outer'] as const) {
        const op = document.createElement('option');
        op.value = m;
        op.textContent = MODE_LABEL[m];
        if ((st.mode ?? 'pipe') === m) op.selected = true;
        sel.appendChild(op);
      }
      sel.addEventListener('change', () =>
        this.app.mutate((d) => {
          const t = d.structures.find((x) => x.id === st.id) as ArcDSL | undefined;
          if (t) t.mode = sel.value as ArcDSL['mode'];
        }),
      );
      row.appendChild(sel);
      group.appendChild(row);
    } else {
      // 直线类:端点坐标可编辑
      const line = st as TrackDSL | ConveyorDSL;
      const fields: Array<[string, 'from' | 'to', 0 | 1]> = [
        ['起点 x', 'from', 0],
        ['起点 y', 'from', 1],
        ['终点 x', 'to', 0],
        ['终点 y', 'to', 1],
      ];
      for (const [label, key, axis] of fields) {
        this.numRow(group, label, line[key][axis], 'm', 0.1, (v) =>
          this.app.mutate((d) => {
            const t = d.structures.find((x) => x.id === st.id) as TrackDSL | undefined;
            if (t) t[key][axis] = v;
          }),
        );
      }
    }

    this.deleteButton(group, '删除该结构', () =>
      this.app.mutate((d) => {
        d.structures = d.structures.filter((x) => x.id !== st.id);
        // 若滑块初始位置在被删结构上,一并清除初始条件(自由初始化不受影响)
        d.init = d.init.filter((i) => 'at' in i || i.on !== st.id);
      }),
    );
  }

  // ---------- 场区 ----------

  private renderField(_dsl: SceneDSL, f: FieldDSL): void {
    const group = this.group(`场区 ${f.id}`);

    // 场型切换 E ↔ B(保留区域,补默认参数)
    const kindRow = document.createElement('div');
    kindRow.className = 'prow';
    const kindLab = document.createElement('label');
    kindLab.textContent = '场型';
    const kindSel = document.createElement('select');
    for (const [val, text] of [
      ['E', '匀强电场 E'],
      ['B', '匀强磁场 B'],
    ] as const) {
      const op = document.createElement('option');
      op.value = val;
      op.textContent = text;
      if (f.kind === val) op.selected = true;
      kindSel.appendChild(op);
    }
    kindSel.addEventListener('change', () =>
      this.app.mutate((d) => {
        const t = d.fields?.find((x) => x.id === f.id);
        if (!t) return;
        t.kind = kindSel.value as 'E' | 'B';
        if (t.kind === 'E') {
          t.E = t.E ?? [1, 0];
          delete t.B;
        } else {
          t.B = t.B ?? 1;
          delete t.E;
        }
      }),
    );
    kindRow.append(kindLab, kindSel);
    group.appendChild(kindRow);

    if (f.kind === 'E') {
      this.numRow(group, 'Ex', f.E?.[0] ?? 0, 'N/C', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t?.E) t.E[0] = v;
        }),
      );
      this.numRow(group, 'Ey', f.E?.[1] ?? 0, 'N/C', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t?.E) t.E[1] = v;
        }),
      );
    } else {
      this.numRow(group, 'B(正=向外⊙)', f.B ?? 0, 'T', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t) t.B = v;
        }),
      );
    }

    // 波形:恒定 / 正弦 / 方波(交变场)
    const waveRow = document.createElement('div');
    waveRow.className = 'prow';
    const waveLab = document.createElement('label');
    waveLab.textContent = '波形';
    const waveSel = document.createElement('select');
    for (const [val, text] of [
      ['', '恒定'],
      ['sine', '正弦'],
      ['square', '方波'],
    ] as const) {
      const op = document.createElement('option');
      op.value = val;
      op.textContent = text;
      if ((f.time?.kind ?? '') === val) op.selected = true;
      waveSel.appendChild(op);
    }
    waveSel.addEventListener('change', () =>
      this.app.mutate((d) => {
        const t = d.fields?.find((x) => x.id === f.id);
        if (!t) return;
        if (waveSel.value === '') delete t.time;
        else if (waveSel.value === 'sine') t.time = { kind: 'sine', omega: 2 * Math.PI, phase: 0 };
        else t.time = { kind: 'square', period: 2, duty: 0.5 };
      }),
    );
    waveRow.append(waveLab, waveSel);
    group.appendChild(waveRow);
    if (f.time?.kind === 'sine') {
      this.numRow(group, '角频率 ω', f.time.omega, 'rad/s', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t?.time?.kind === 'sine' && v > 0) t.time.omega = v;
        }),
      );
      this.numRow(group, '初相位 φ', f.time.phase ?? 0, 'rad', 0.2, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t?.time?.kind === 'sine') t.time.phase = v;
        }),
      );
    } else if (f.time?.kind === 'square') {
      this.numRow(group, '周期 T', f.time.period, 's', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t?.time?.kind === 'square' && v > 0) t.time.period = v;
        }),
      );
      this.numRow(group, '占空比 duty', f.time.duty ?? 0.5, '', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t?.time?.kind === 'square' && v > 0 && v < 1) t.time.duty = v;
        }),
      );
    }

    // 区域形状切换 rect ↔ circle(几何参数换算:外接/内接)
    const shapeRow = document.createElement('div');
    shapeRow.className = 'prow';
    const shapeLab = document.createElement('label');
    shapeLab.textContent = '区域形状';
    const shapeSel = document.createElement('select');
    for (const [val, text] of [
      ['rect', '矩形'],
      ['circle', '圆形'],
    ] as const) {
      const op = document.createElement('option');
      op.value = val;
      op.textContent = text;
      if (f.region.shape === val) op.selected = true;
      shapeSel.appendChild(op);
    }
    shapeSel.addEventListener('change', () =>
      this.app.mutate((d) => {
        const t = d.fields?.find((x) => x.id === f.id);
        if (!t) return;
        const r = t.region;
        if (shapeSel.value === 'circle' && r.shape === 'rect') {
          // 矩形 → 内接圆
          const cx = (r.x0 + r.x1) / 2;
          const cy = (r.y0 + r.y1) / 2;
          const rr = Math.min(Math.abs(r.x1 - r.x0), Math.abs(r.y1 - r.y0)) / 2;
          if (rr > 0) t.region = { shape: 'circle', center: [cx, cy], r: rr };
        } else if (shapeSel.value === 'rect' && r.shape === 'circle') {
          // 圆 → 外接矩形
          const [cx, cy] = r.center;
          t.region = { shape: 'rect', x0: cx - r.r, y0: cy - r.r, x1: cx + r.r, y1: cy + r.r };
        }
      }),
    );
    shapeRow.append(shapeLab, shapeSel);
    group.appendChild(shapeRow);

    if (f.region.shape === 'rect') {
      const r = f.region;
      const fields: Array<[string, 'x0' | 'y0' | 'x1' | 'y1']> = [
        ['角点1 x', 'x0'],
        ['角点1 y', 'y0'],
        ['角点2 x', 'x1'],
        ['角点2 y', 'y1'],
      ];
      for (const [label, key] of fields) {
        this.numRow(group, label, r[key], 'm', 0.1, (v) =>
          this.app.mutate((d) => {
            const t = d.fields?.find((x) => x.id === f.id);
            if (t && t.region.shape === 'rect') t.region[key] = v;
          }),
        );
      }
    } else {
      const r = f.region;
      this.numRow(group, '圆心 x', r.center[0], 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t && t.region.shape === 'circle') t.region.center[0] = v;
        }),
      );
      this.numRow(group, '圆心 y', r.center[1], 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t && t.region.shape === 'circle') t.region.center[1] = v;
        }),
      );
      this.numRow(group, '半径 r', r.r, 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = d.fields?.find((x) => x.id === f.id);
          if (t && t.region.shape === 'circle' && v > 0) t.region.r = v;
        }),
      );
    }

    this.deleteButton(group, '删除该场区', () =>
      this.app.mutate((d) => {
        d.fields = (d.fields ?? []).filter((x) => x.id !== f.id);
      }),
    );
  }

  // ---------- 木板 ----------

  private renderBoard(dsl: SceneDSL): void {
    const cp = dsl.couplings?.[0];
    if (!cp) return;
    const group = this.group(`木板 ${cp.bottom}`);
    this.numRow(group, '木板质量 M', dsl.objects.find((o) => o.id === cp.bottom)?.m ?? 0.2, 'kg', 0.05, (v) =>
      this.app.mutate((d) => {
        const o = d.objects.find((x) => x.id === cp.bottom);
        if (o && v > 0) o.m = v;
      }),
    );
    this.numRow(group, '板长 l', cp.boardLength, 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const c = d.couplings?.[0];
        if (c && v > 0) c.boardLength = v;
      }),
    );
    this.numRow(group, 'μ(滑块—板)', cp.mu, '', 0.05, (v) =>
      this.app.mutate((d) => {
        const c = d.couplings?.[0];
        if (c) c.mu = Math.max(0, v);
      }),
    );
    this.numRow(group, 'μ(板—地面)', cp.ground.mu, '', 0.05, (v) =>
      this.app.mutate((d) => {
        const c = d.couplings?.[0];
        if (c) c.ground.mu = Math.max(0, v);
      }),
    );
    this.deleteButton(group, '删除木板', () =>
      this.app.mutate((d) => {
        d.couplings = [];
        d.objects = d.objects.filter((o) => o.id !== cp.bottom);
      }),
    );
  }

  // ---------- 物体(滑块 / 自由粒子) ----------

  private renderSlider(dsl: SceneDSL, objId: string): void {
    const init = dsl.init.find((i) => i.obj === objId);
    const obj = dsl.objects.find((o) => o.id === objId);
    if (!obj) return;
    const group = this.group(!init ? `物体 ${obj.id}(无初始条件)` : 'at' in init ? `自由粒子 ${obj.id}` : `滑块 ${obj.id}`);
    this.numRow(group, '质量 m', obj.m, 'kg', 0.05, (v) =>
      this.app.mutate((d) => {
        const o = d.objects.find((x) => x.id === obj.id);
        if (o && v > 0) o.m = v;
      }),
    );
    // 电荷 q(可负;缺省 0 = 中性)
    this.numRow(group, '电荷 q', obj.q ?? 0, 'C', 0.5, (v) =>
      this.app.mutate((d) => {
        const o = d.objects.find((x) => x.id === obj.id);
        if (o) o.q = v;
      }),
    );
    // 题面「不计重力」↔ gravity:false
    this.checkRow(group, '忽略重力', obj.gravity === false, (on) =>
      this.app.mutate((d) => {
        const o = d.objects.find((x) => x.id === obj.id);
        if (o) o.gravity = !on;
      }),
    );
    if (init && 'at' in init) {
      // 自由初始化:初始位置 + 初速度四数
      const fields: Array<[string, 'at' | 'vel', 0 | 1]> = [
        ['初始位置 x', 'at', 0],
        ['初始位置 y', 'at', 1],
        ['初速度 vx', 'vel', 0],
        ['初速度 vy', 'vel', 1],
      ];
      for (const [label, key, axis] of fields) {
        this.numRow(group, label, init[key][axis], key === 'at' ? 'm' : 'm/s', 0.1, (v) =>
          this.app.mutate((d) => {
            const i0 = d.init.find((i) => i.obj === objId);
            if (i0 && 'at' in i0) i0[key][axis] = v;
          }),
        );
      }
    } else if (init) {
      this.numRow(group, '初速度 v₀', init.v, 'm/s', 0.5, (v) =>
        this.app.mutate((d) => {
          const i0 = d.init.find((i) => i.obj === objId);
          if (i0 && !('at' in i0)) i0.v = v;
        }),
      );
      this.numRow(group, '初始弧长 s', init.s, 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const i0 = d.init.find((i) => i.obj === objId);
          if (i0 && !('at' in i0)) i0.s = Math.max(0, v);
        }),
      );
    }
    this.renderCollisionPairs(dsl, objId, group);
    this.deleteButton(group, '移除该物体', () =>
      this.app.mutate((d) => {
        deleteObject(d, objId);
      }),
    );
  }

  /** 碰撞对简易编辑:列出该物体的碰撞对(e 可改/可删),下拉选另一物体添加 */
  private renderCollisionPairs(dsl: SceneDSL, objId: string, group: HTMLElement): void {
    const pairs = (dsl.collisions ?? []).filter((c) => c.a === objId || c.b === objId);
    const others = dsl.objects.filter((o) => o.id !== objId && o.id !== dsl.couplings?.[0]?.bottom);
    if (pairs.length === 0 && others.length === 0) return;
    const sub = document.createElement('div');
    sub.innerHTML = '<h3>碰撞对</h3>';
    for (const c of pairs) {
      const partner = c.a === objId ? c.b : c.a;
      const row = document.createElement('div');
      row.className = 'prow';
      const lab = document.createElement('label');
      lab.textContent = `与 ${partner} 恢复系数 e`;
      const input = document.createElement('input');
      input.type = 'number';
      input.step = '0.1';
      input.min = '0';
      input.max = '1';
      input.value = String(c.e ?? 1);
      input.addEventListener('change', () => {
        const v = Number(input.value);
        if (!Number.isFinite(v)) return;
        this.app.mutate((d) => {
          const t = (d.collisions ?? []).find((x) => x.a === c.a && x.b === c.b);
          if (t && v >= 0 && v <= 1) t.e = v;
        });
      });
      const del = document.createElement('button');
      del.textContent = '×';
      del.title = '删除该碰撞对';
      del.addEventListener('click', () =>
        this.app.mutate((d) => {
          d.collisions = (d.collisions ?? []).filter((x) => !(x.a === c.a && x.b === c.b));
        }),
      );
      row.append(lab, input, del);
      sub.appendChild(row);
    }
    if (others.length > 0) {
      const row = document.createElement('div');
      row.className = 'prow';
      const sel = document.createElement('select');
      for (const o of others) {
        const op = document.createElement('option');
        op.value = o.id;
        op.textContent = o.id;
        sel.appendChild(op);
      }
      const add = document.createElement('button');
      add.textContent = '添加碰撞对';
      add.addEventListener('click', () =>
        this.app.mutate((d) => {
          const partner = sel.value;
          if (!partner) return;
          d.collisions = d.collisions ?? [];
          const exists = d.collisions.some(
            (c) => (c.a === objId && c.b === partner) || (c.a === partner && c.b === objId),
          );
          if (!exists) d.collisions.push({ a: objId, b: partner, e: 1 });
        }),
      );
      row.append(sel, add);
      sub.appendChild(row);
    }
    group.appendChild(sub);
  }

  // ---------- 弹簧 / 轻绳 / 摆 / 引力中心 ----------

  private renderSpring(dsl: SceneDSL, id: string): void {
    const sp = (dsl.springs ?? []).find((x) => x.id === id);
    if (!sp) return;
    const group = this.group(`弹簧 ${id}(${sp.b ? `${sp.a}↔${sp.b}` : `${sp.a}↔锚点`})`);
    this.numRow(group, '劲度 k', sp.k, 'N/m', 5, (v) =>
      this.app.mutate((d) => {
        const t = (d.springs ?? []).find((x) => x.id === id);
        if (t && v > 0) t.k = v;
      }),
    );
    this.numRow(group, '原长 L₀', sp.L0, 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = (d.springs ?? []).find((x) => x.id === id);
        if (t && v >= 0) t.L0 = v;
      }),
    );
    const row = document.createElement('div');
    row.className = 'prow';
    const lab = document.createElement('label');
    lab.textContent = '单向';
    const sel = document.createElement('select');
    for (const val of ['', 'pullOnly', 'pushOnly'] as const) {
      const op = document.createElement('option');
      op.value = val;
      op.textContent = ONEWAY_LABEL[val];
      if ((sp.oneWay ?? '') === val) op.selected = true;
      sel.appendChild(op);
    }
    sel.addEventListener('change', () =>
      this.app.mutate((d) => {
        const t = (d.springs ?? []).find((x) => x.id === id);
        if (!t) return;
        if (sel.value === '') delete t.oneWay;
        else t.oneWay = sel.value as 'pullOnly' | 'pushOnly';
      }),
    );
    row.append(lab, sel);
    group.appendChild(row);
    this.deleteButton(group, '删除该弹簧', () =>
      this.app.mutate((d) => {
        d.springs = (d.springs ?? []).filter((x) => x.id !== id);
      }),
    );
  }

  private renderRope(dsl: SceneDSL, id: string): void {
    const r = (dsl.ropes ?? []).find((x) => x.id === id);
    if (!r) return;
    const group = this.group(`轻绳 ${id}(${r.a}↔${r.b})`);
    this.numRow(group, '绳长 L', r.L, 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = (d.ropes ?? []).find((x) => x.id === id);
        if (t && v > 0) t.L = v;
      }),
    );
    const fields: Array<[string, 'pulleyA' | 'pulleyB', 0 | 1]> = [
      ['滑轮A x', 'pulleyA', 0],
      ['滑轮A y', 'pulleyA', 1],
      ['滑轮B x', 'pulleyB', 0],
      ['滑轮B y', 'pulleyB', 1],
    ];
    for (const [label, key, axis] of fields) {
      this.numRow(group, label, r[key][axis], 'm', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = (d.ropes ?? []).find((x) => x.id === id);
          if (t) t[key][axis] = v;
        }),
      );
    }
    this.deleteButton(group, '删除该轻绳', () =>
      this.app.mutate((d) => {
        d.ropes = (d.ropes ?? []).filter((x) => x.id !== id);
      }),
    );
  }

  private renderPendulum(dsl: SceneDSL, id: string): void {
    const p = (dsl.pendulums ?? []).find((x) => x.id === id);
    if (!p) return;
    const group = this.group(`摆 ${id}(球 ${p.obj})`);
    this.numRow(group, '摆长 L', p.L, 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = (d.pendulums ?? []).find((x) => x.id === id);
        if (t && v > 0) t.L = v;
      }),
    );
    this.numRow(group, '支点 x', p.pivot[0], 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = (d.pendulums ?? []).find((x) => x.id === id);
        if (t) t.pivot[0] = v;
      }),
    );
    this.numRow(group, '支点 y', p.pivot[1], 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = (d.pendulums ?? []).find((x) => x.id === id);
        if (t) t.pivot[1] = v;
      }),
    );
    const row = document.createElement('div');
    row.className = 'prow';
    const lab = document.createElement('label');
    lab.textContent = '类型';
    const sel = document.createElement('select');
    for (const [val, text] of [
      ['rope', '轻绳(只拉)'],
      ['rod', '轻杆(拉压双向)'],
    ] as const) {
      const op = document.createElement('option');
      op.value = val;
      op.textContent = text;
      if ((p.kind ?? 'rope') === val) op.selected = true;
      sel.appendChild(op);
    }
    sel.addEventListener('change', () =>
      this.app.mutate((d) => {
        const t = (d.pendulums ?? []).find((x) => x.id === id);
        if (t) t.kind = sel.value as 'rope' | 'rod';
      }),
    );
    row.append(lab, sel);
    group.appendChild(row);
    this.deleteButton(group, '删除该摆', () =>
      this.app.mutate((d) => {
        d.pendulums = (d.pendulums ?? []).filter((x) => x.id !== id);
      }),
    );
  }

  private renderGravityCenter(dsl: SceneDSL, id: string): void {
    const c = (dsl.gravity?.centers ?? []).find((x) => x.id === id);
    if (!c) return;
    const group = this.group(`引力中心 ${id}`);
    this.numRow(group, '中心质量 M', c.M, '', 5, (v) =>
      this.app.mutate((d) => {
        const t = (d.gravity?.centers ?? []).find((x) => x.id === id);
        if (t && v > 0) t.M = v;
      }),
    );
    this.numRow(group, '位置 x', c.pos[0], 'm', 0.5, (v) =>
      this.app.mutate((d) => {
        const t = (d.gravity?.centers ?? []).find((x) => x.id === id);
        if (t) t.pos[0] = v;
      }),
    );
    this.numRow(group, '位置 y', c.pos[1], 'm', 0.5, (v) =>
      this.app.mutate((d) => {
        const t = (d.gravity?.centers ?? []).find((x) => x.id === id);
        if (t) t.pos[1] = v;
      }),
    );
    this.deleteButton(group, '删除该引力中心', () =>
      this.app.mutate((d) => {
        if (d.gravity?.centers) d.gravity.centers = d.gravity.centers.filter((x) => x.id !== id);
      }),
    );
  }

  // ---------- 介质 / 光源 / 电路支路 ----------

  private renderMedium(dsl: SceneDSL, id: string): void {
    const m = (dsl.optics?.media ?? []).find((x) => x.id === id);
    if (!m) return;
    const group = this.group(`介质区 ${id}`);
    this.numRow(group, '折射率 n', m.n, '', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = (d.optics?.media ?? []).find((x) => x.id === id);
        if (t && v >= 1) t.n = v;
      }),
    );
    this.deleteButton(group, '删除该介质区', () =>
      this.app.mutate((d) => {
        if (d.optics?.media) d.optics.media = d.optics.media.filter((x) => x.id !== id);
      }),
    );
  }

  private renderRay(dsl: SceneDSL, index: number): void {
    const ray = (dsl.optics?.rays ?? [])[index];
    if (!ray) return;
    const group = this.group(`光源 #${index + 1}`);
    this.numRow(group, '起点 x', ray.from[0], 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = d.optics?.rays?.[index];
        if (t) t.from[0] = v;
      }),
    );
    this.numRow(group, '起点 y', ray.from[1], 'm', 0.1, (v) =>
      this.app.mutate((d) => {
        const t = d.optics?.rays?.[index];
        if (t) t.from[1] = v;
      }),
    );
    this.numRow(group, '方向角', (ray.angle * 180) / Math.PI, '°', 5, (v) =>
      this.app.mutate((d) => {
        const t = d.optics?.rays?.[index];
        if (t) t.angle = (v * Math.PI) / 180;
      }),
    );
    this.numRow(group, '最大反射次数', ray.maxDepth ?? 20, '', 5, (v) =>
      this.app.mutate((d) => {
        const t = d.optics?.rays?.[index];
        if (t && Number.isInteger(v) && v >= 1 && v <= 100) t.maxDepth = v;
      }),
    );
    this.deleteButton(group, '删除该光源', () =>
      this.app.mutate((d) => {
        if (d.optics?.rays) d.optics.rays = d.optics.rays.filter((_, i) => i !== index);
      }),
    );
  }

  private renderBranch(dsl: SceneDSL, id: string): void {
    const b = (dsl.circuit?.branches ?? []).find((x) => x.id === id);
    if (!b) return;
    const KIND_LABEL: Record<string, string> = {
      source: '电源',
      R: '电阻',
      meter: '电表',
      switch: '电键',
    };
    const group = this.group(`${KIND_LABEL[b.kind] ?? b.kind} ${id}`);
    // 端点节点名(文本;改名即改拓扑)
    for (const key of ['from', 'to'] as const) {
      const row = document.createElement('div');
      row.className = 'prow';
      const lab = document.createElement('label');
      lab.textContent = key === 'from' ? '起节点' : '末节点';
      const input = document.createElement('input');
      input.type = 'text';
      input.value = b[key];
      input.addEventListener('change', () => {
        const v = input.value.trim();
        if (!v || v === b[key]) return;
        this.app.mutate((d) => {
          const t = (d.circuit?.branches ?? []).find((x) => x.id === id);
          if (t) t[key] = v;
        });
      });
      row.append(lab, input);
      group.appendChild(row);
    }
    if (b.kind === 'R') {
      this.numRow(group, '电阻 R', b.R, 'Ω', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = (d.circuit?.branches ?? []).find((x) => x.id === id);
          if (t?.kind === 'R' && v > 0) t.R = v;
        }),
      );
    } else if (b.kind === 'source') {
      this.numRow(group, '电动势 ε', b.emf, 'V', 0.5, (v) =>
        this.app.mutate((d) => {
          const t = (d.circuit?.branches ?? []).find((x) => x.id === id);
          if (t?.kind === 'source') t.emf = v;
        }),
      );
      this.numRow(group, '内阻 r', b.r, 'Ω', 0.1, (v) =>
        this.app.mutate((d) => {
          const t = (d.circuit?.branches ?? []).find((x) => x.id === id);
          if (t?.kind === 'source' && v >= 0) t.r = v;
        }),
      );
    } else if (b.kind === 'switch') {
      this.checkRow(group, '闭合', b.closed, (on) =>
        this.app.mutate((d) => {
          const t = (d.circuit?.branches ?? []).find((x) => x.id === id);
          if (t?.kind === 'switch') t.closed = on;
        }),
      );
    }
    this.deleteButton(group, '删除该支路', () =>
      this.app.mutate((d) => {
        if (d.circuit) d.circuit.branches = d.circuit.branches.filter((x) => x.id !== id);
      }),
    );
  }

  // ---------- 热学 / 变压器 / 输电(面板驱动) ----------

  private renderThermal(dsl: SceneDSL): void {
    if (!dsl.thermal) return;
    const sub = this.app.state.sub.thermal;
    const group = this.group('热学过程(P–V)');

    const gas = dsl.thermal.gas;
    this.numRow(group, '摩尔数 n', gas.n, 'mol', 0.5, (v) =>
      this.app.mutate((d) => {
        if (d.thermal && v > 0) d.thermal.gas.n = v;
      }),
    );
    this.numRow(group, '比热容比 γ', gas.gamma ?? 5 / 3, '', 0.1, (v) =>
      this.app.mutate((d) => {
        if (d.thermal && v > 1) d.thermal.gas.gamma = v;
      }),
    );
    this.numRow(group, '初态 P₀', dsl.thermal.initial.P, 'Pa', 1e4, (v) =>
      this.app.mutate((d) => {
        if (d.thermal && v > 0) d.thermal.initial.P = v;
      }),
    );
    this.numRow(group, '初态 V₀', dsl.thermal.initial.V, 'm³', 0.005, (v) =>
      this.app.mutate((d) => {
        if (d.thermal && v > 0) d.thermal.initial.V = v;
      }),
    );

    // 过程列表编辑
    const KINDS: Array<[ThermalProcessDSL['kind'], string, Array<'P' | 'V' | 'T'>]> = [
      ['isothermal', '等温', ['V', 'P']],
      ['isobaric', '等压', ['V', 'T']],
      ['isochoric', '等容', ['P', 'T']],
      ['adiabatic', '绝热', ['V', 'P']],
    ];
    dsl.thermal.processes.forEach((proc, i) => {
      const row = document.createElement('div');
      row.className = 'prow';
      const kindSel = document.createElement('select');
      for (const [val, text] of KINDS) {
        const op = document.createElement('option');
        op.value = val;
        op.textContent = text;
        if (proc.kind === val) op.selected = true;
        kindSel.appendChild(op);
      }
      const allowed = (): Array<'P' | 'V' | 'T'> => KINDS.find(([k]) => k === kindSel.value)?.[2] ?? ['V'];
      const targetSel = document.createElement('select');
      const rebuildTargets = () => {
        targetSel.innerHTML = '';
        for (const k of allowed()) {
          const op = document.createElement('option');
          op.value = k;
          op.textContent = `目标 ${k}`;
          if ((proc as unknown as Record<string, unknown>)[k] !== undefined) op.selected = true;
          targetSel.appendChild(op);
        }
      };
      rebuildTargets();
      const val = document.createElement('input');
      val.type = 'number';
      val.step = 'any';
      val.value = String(proc[targetSel.value as 'P' | 'V' | 'T'] ?? 1);
      const commit = () => {
        const v = Number(val.value);
        if (!Number.isFinite(v) || v <= 0) return;
        this.app.mutate((d) => {
          const t = d.thermal?.processes[i];
          if (!t) return;
          d.thermal!.processes[i] = { kind: kindSel.value as ThermalProcessDSL['kind'], [targetSel.value]: v };
        });
      };
      kindSel.addEventListener('change', () => {
        rebuildTargets();
        commit();
      });
      targetSel.addEventListener('change', commit);
      val.addEventListener('change', commit);
      const del = document.createElement('button');
      del.textContent = '×';
      del.addEventListener('click', () =>
        this.app.mutate((d) => {
          d.thermal!.processes = d.thermal!.processes.filter((_, k) => k !== i);
        }),
      );
      row.append(kindSel, targetSel, val, del);
      group.appendChild(row);
    });
    const addRow = document.createElement('div');
    addRow.className = 'prow';
    const addBtn = document.createElement('button');
    addBtn.textContent = '添加过程';
    addBtn.addEventListener('click', () =>
      this.app.mutate((d) => {
        d.thermal!.processes.push({ kind: 'isothermal', V: (d.thermal!.initial.V ?? 0.01) * 2 });
      }),
    );
    addRow.appendChild(addBtn);
    group.appendChild(addRow);

    // 结果:逐步 W/Q/ΔU 与总计
    if (sub && 'result' in sub) {
      const fmtJ = (v: number) => `${v.toExponential(3)} J`;
      sub.result.steps.forEach((s, i) => {
        const row = document.createElement('div');
        row.className = 'prow';
        row.innerHTML = `<label>S${i}→S${i + 1} ${s.kind}</label><span class="unit">W ${fmtJ(s.W)} · Q ${fmtJ(s.Q)} · ΔU ${fmtJ(s.dU)}</span>`;
        group.appendChild(row);
      });
      const tot = document.createElement('div');
      tot.className = 'prow';
      tot.innerHTML = `<label>Σ</label><span class="unit">W ${fmtJ(sub.result.totals.W)} · Q ${fmtJ(sub.result.totals.Q)} · ΔU ${fmtJ(sub.result.totals.dU)}</span>`;
      group.appendChild(tot);
    } else if (sub && 'error' in sub) {
      group.insertAdjacentHTML('beforeend', `<p class="hint">${sub.error}</p>`);
    }
    this.deleteButton(group, '删除热学节', () =>
      this.app.mutate((d) => {
        delete d.thermal;
      }),
    );
  }

  private renderTransformer(dsl: SceneDSL): void {
    if (!dsl.transformer) return;
    const group = this.group('理想变压器');
    const row = (label: string, value: number, unit: string, step: number, set: (t: NonNullable<SceneDSL['transformer']>, v: number) => void) =>
      this.numRow(group, label, value, unit, step, (v) =>
        this.app.mutate((d) => {
          if (d.transformer && v > 0) set(d.transformer, v);
        }),
      );
    row('原边电压 U₁', dsl.transformer.U1, 'V', 10, (t, v) => (t.U1 = v));
    row('原边匝数 n₁', dsl.transformer.n1, '', 10, (t, v) => (t.n1 = v));
    row('副边匝数 n₂', dsl.transformer.n2, '', 10, (t, v) => (t.n2 = v));
    row('负载 R', dsl.transformer.load, 'Ω', 1, (t, v) => (t.load = v));
    row('频率 f', dsl.transformer.f ?? 50, 'Hz', 5, (t, v) => (t.f = v));
    const sub = this.app.state.sub.transformer;
    if (sub && 'result' in sub) {
      const r = sub.result;
      group.insertAdjacentHTML(
        'beforeend',
        `<p class="hint">U₂ = ${r.U2.toFixed(3)} V;I₂ = ${r.I2.toFixed(3)} A;I₁ = ${r.I1.toFixed(3)} A;P = ${r.P.toFixed(2)} W;Um = ${r.Um2.toFixed(2)} V;ω = ${r.omega.toFixed(1)} rad/s</p>`,
      );
    }
    this.deleteButton(group, '删除变压器节', () =>
      this.app.mutate((d) => {
        delete d.transformer;
      }),
    );
  }

  private renderTransmission(dsl: SceneDSL): void {
    if (!dsl.transmission) return;
    const group = this.group('远距离输电');
    const row = (label: string, value: number, step: number, allowZero: boolean, set: (t: NonNullable<SceneDSL['transmission']>, v: number) => void) =>
      this.numRow(group, label, value, '', step, (v) =>
        this.app.mutate((d) => {
          if (d.transmission && (allowZero ? v >= 0 : v > 0)) set(d.transmission, v);
        }),
      );
    row('源电压 U', dsl.transmission.U, 10, false, (t, v) => (t.U = v));
    row('升压 n₁', dsl.transmission.nUp[0], 1, false, (t, v) => (t.nUp[0] = v));
    row('升压 n₂', dsl.transmission.nUp[1], 1, false, (t, v) => (t.nUp[1] = v));
    row('线阻 lineR', dsl.transmission.lineR, 0.5, true, (t, v) => (t.lineR = v));
    row('降压 n₃', dsl.transmission.nDown[0], 1, false, (t, v) => (t.nDown[0] = v));
    row('降压 n₄', dsl.transmission.nDown[1], 1, false, (t, v) => (t.nDown[1] = v));
    row('用户负载', dsl.transmission.load, 1, false, (t, v) => (t.load = v));
    const sub = this.app.state.sub.transmission;
    if (sub && 'result' in sub) {
      const r = sub.result;
      group.insertAdjacentHTML(
        'beforeend',
        `<p class="hint">输送电压 U₂ = ${r.U2.toFixed(1)} V;线流 ${r.Iline.toFixed(3)} A;线损 ${r.Ploss.toFixed(2)} W;用户 U₄ = ${r.U4.toFixed(2)} V;用户功率 ${r.Pload.toFixed(1)} W;效率 η = ${(r.eta * 100).toFixed(2)}%</p>`,
      );
    }
    this.deleteButton(group, '删除输电节', () =>
      this.app.mutate((d) => {
        delete d.transmission;
      }),
    );
  }

  // ---------- 构件 ----------

  private group(title: string): HTMLElement {
    const div = document.createElement('div');
    div.className = 'pgroup';
    div.innerHTML = `<h2>${title}</h2>`;
    this.root.appendChild(div);
    return div;
  }

  private numRow(
    parent: HTMLElement,
    label: string,
    value: number,
    unit: string,
    step: number,
    onChange: (v: number) => void,
  ): void {
    const row = document.createElement('div');
    row.className = 'prow';
    const lab = document.createElement('label');
    lab.textContent = label;
    const input = document.createElement('input');
    input.type = 'number';
    input.step = String(step);
    input.value = String(Math.round(value * 1e6) / 1e6);
    const unitEl = document.createElement('span');
    unitEl.className = 'unit';
    unitEl.textContent = unit;
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) onChange(v);
    });
    row.append(lab, input, unitEl);
    parent.appendChild(row);
  }

  private checkRow(parent: HTMLElement, label: string, checked: boolean, onChange: (on: boolean) => void): void {
    const row = document.createElement('div');
    row.className = 'prow';
    const lab = document.createElement('label');
    lab.textContent = label;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
    row.append(lab, input);
    parent.appendChild(row);
  }

  private deleteButton(parent: HTMLElement, text: string, onClick: () => void): void {
    const btn = document.createElement('button');
    btn.className = 'danger';
    btn.textContent = text;
    btn.addEventListener('click', () => {
      onClick();
      this.app.setSelection(null);
    });
    parent.appendChild(btn);
  }
}
