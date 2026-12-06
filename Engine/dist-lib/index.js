var Gt = Object.defineProperty;
var Ut = (t, e, o) => e in t ? Gt(t, e, { enumerable: !0, configurable: !0, writable: !0, value: o }) : t[e] = o;
var N = (t, e, o) => Ut(t, typeof e != "symbol" ? e + "" : e, o);
function yt(t, e, o, n, i = 0) {
  const r = o[0] - e[0], c = o[1] - e[1], a = Math.hypot(r, c);
  if (!(a > 0)) throw new Error(`结构 ${t}:起点与终点重合`);
  const s = [r / a, c / a], d = [-s[1], s[0]];
  return {
    id: t,
    kind: "track",
    length: a,
    mu: n,
    belt: i,
    arcMode: "pipe",
    radius: 0,
    a0: 0,
    a1: 0,
    B: 0,
    L: 0,
    R: 0,
    C: 0,
    nativeKin: (l) => ({
      pos: [e[0] + s[0] * l, e[1] + s[1] * l],
      tangent: [s[0], s[1]],
      normal: [d[0], d[1]]
    }),
    endpoints: [e, o]
  };
}
function Ht(t, e, o, n, i) {
  return { ...yt(t, e, o, n, i), kind: "conveyor" };
}
function Nt(t, e, o, n, i, r, c, a) {
  return { ...yt(t, e, o, n, 0), kind: "rails", B: i, L: r, R: c, C: a };
}
function Wt(t, e, o, n, i, r, c) {
  if (!(o > 0)) throw new Error(`结构 ${t}:圆弧半径必须为正`);
  const a = i - n;
  if (a === 0) throw new Error(`结构 ${t}:圆弧起止角相同`);
  const s = Math.sign(a), d = o * Math.abs(a), l = (f) => [e[0] + o * Math.cos(f), e[1] + o * Math.sin(f)];
  return {
    id: t,
    kind: "arc",
    length: d,
    mu: r,
    belt: 0,
    arcMode: c,
    radius: o,
    a0: n,
    a1: i,
    B: 0,
    L: 0,
    R: 0,
    C: 0,
    nativeKin: (f) => {
      const u = n + s * f / o, h = Math.cos(u), g = Math.sin(u);
      return {
        pos: [e[0] + o * h, e[1] + o * g],
        tangent: [-s * g, s * h],
        normal: [-h, -g]
        // 指向圆心
      };
    },
    endpoints: [l(n), l(i)]
  };
}
const _t = (t, e) => Math.hypot(t[0] - e[0], t[1] - e[1]);
class kt {
  constructor(e) {
    N(this, "segs");
    N(this, "length");
    let o = 0;
    this.segs = e.map(({ seg: n, flip: i }) => {
      const r = { seg: n, flip: i, offset: o };
      return o += n.length, r;
    }), this.length = o;
  }
  /** 全局 q → 运动学 + 所在段。q 会被夹取到 [0, length](试积可略越界,事件负责精确切分)。 */
  kinematics(e) {
    if (this.segs.length === 0) throw new Error("空链无运动学(自由粒子场景不经过链)");
    const o = Math.min(Math.max(e, 0), this.length);
    let n = this.segs.length - 1;
    for (let s = 0; s < this.segs.length; s++) {
      const d = this.segs[s];
      if (o < d.offset + d.seg.length || s === this.segs.length - 1) {
        n = s;
        break;
      }
    }
    const i = this.segs[n], r = o - i.offset, c = i.flip ? i.seg.length - r : r, a = i.seg.nativeKin(c);
    return {
      pos: a.pos,
      tangent: i.flip ? [-a.tangent[0], -a.tangent[1]] : a.tangent,
      normal: a.normal,
      // 法向几何属性,不翻转
      index: n,
      localS: c
    };
  }
  /** 内部接缝的全局 q(升序) */
  joints() {
    return this.segs.slice(1).map((e) => e.offset);
  }
  /** 两端点位置 [起点, 终点] */
  ends() {
    return [this.kinematics(0).pos, this.kinematics(this.length).pos];
  }
}
function zt(t, e, o = 1e-3) {
  const i = new Map(t.map((f) => [f.id, f])).get(e);
  if (!i) throw new Error(`init 引用的结构「${e}」不存在`);
  const r = (f, u) => {
    let h = null;
    for (const g of t)
      if (!u.has(g.id)) {
        for (const M of [0, 1])
          if (_t(g.endpoints[M], f) <= o) {
            if (h) throw new Error(`结构「${g.id}」与「${h.seg.id}」在同一位置分叉,暂不支持分叉轨道`);
            h = { seg: g, end: M };
          }
      }
    return h;
  }, c = [{ seg: i, flip: !1 }], a = /* @__PURE__ */ new Set([i.id]);
  let s = i.endpoints[1];
  for (; ; ) {
    const f = r(s, a);
    if (!f) break;
    const u = f.end === 1;
    c.push({ seg: f.seg, flip: u }), a.add(f.seg.id), s = f.seg.endpoints[u ? 0 : 1];
  }
  const d = [];
  let l = i.endpoints[0];
  for (; ; ) {
    const f = r(l, a);
    if (!f) break;
    const u = f.end === 0;
    d.push({ seg: f.seg, flip: u }), a.add(f.seg.id), l = f.seg.endpoints[u ? 1 : 0];
  }
  return { chain: new kt([...d.reverse(), ...c]), used: a };
}
function V(t, e, ...o) {
  const n = t.extra.get(e);
  n ? n.push(...o) : t.extra.set(e, [...o]);
}
function Qt(t) {
  return `regime:sigma:${t}`;
}
const st = "regime:stackSigma";
function _(t, e) {
  return -t * e[1];
}
function z(t, e, o) {
  return t * e * o[1];
}
function J(t, e, o, n, i) {
  return t * o * o / n + t * e * i[1];
}
function Xt(t, e) {
  return t === "outer" ? -e : e;
}
function $t(t, e, o) {
  return -t * Math.abs(e) * o;
}
function nt(t, e, o) {
  return Math.abs(o) <= t * Math.abs(e);
}
function Mt(t, e) {
  const o = t.length;
  if (o === 0) throw new Error("线性求解失败:矩阵不能为空");
  if (e.length !== o) throw new Error(`线性求解失败:右端向量长度 ${e.length} 与矩阵阶 ${o} 不一致`);
  const n = t.map((r, c) => {
    if (r.length !== o) throw new Error(`线性求解失败:矩阵第 ${c} 行长度 ${r.length} 与阶 ${o} 不一致(须为方阵)`);
    return [...r, e[c]];
  });
  for (let r = 0; r < o; r++) {
    let c = r;
    for (let a = r + 1; a < o; a++)
      Math.abs(n[a][r]) > Math.abs(n[c][r]) && (c = a);
    if (n[c][r] === 0) throw new Error(`线性求解失败:矩阵奇异(第 ${r} 列主元为 0)`);
    if (c !== r) {
      const a = n[r];
      n[r] = n[c], n[c] = a;
    }
    for (let a = 0; a < o; a++) {
      if (a === r) continue;
      const s = n[a][r] / n[r][r];
      if (s !== 0) {
        n[a][r] = 0;
        for (let d = r + 1; d <= o; d++) n[a][d] -= s * n[r][d];
      }
    }
  }
  const i = new Array(o);
  for (let r = 0; r < o; r++) i[r] = n[r][o] / n[r][r];
  return i;
}
function Yt(t, e, o) {
  const n = o.objects.get(e.id), i = n.mode;
  if (i === "slide" || i === "stick" || i === "comoving" || i === "lockSlide") {
    const r = e.chain.kinematics(n.s);
    n.pos = [r.pos[0], r.pos[1]], n.vel = [r.tangent[0] * n.v, r.tangent[1] * n.v], n.structure = e.chain.segs[r.index].seg.id;
  } else if (i === "stack" || i === "stackStick" || i === "boardOnly") {
    const r = t.board.info;
    n.pos = [n.s, r.y], n.vel = [n.v, 0], n.structure = r.id;
    const c = o.objects.get(r.id);
    c.pos = [c.s, r.y], c.vel = [c.v, 0];
  } else if (i === "pendulum") {
    const r = t.pendulums.find((s) => s.objId === e.id), c = n.s, a = n.v * r.L;
    n.pos = [r.pivot[0] + r.L * Math.sin(c), r.pivot[1] - r.L * Math.cos(c)], n.vel = [Math.cos(c) * a, Math.sin(c) * a], n.structure = `pendulum:${r.id}`;
  }
}
function et(t, e) {
  for (const o of t.mobiles) Yt(t, o, e);
}
class jt {
  constructor() {
    N(this, "t", 0);
    N(this, "objects", /* @__PURE__ */ new Map());
    N(this, "extra", /* @__PURE__ */ new Map());
  }
  clone() {
    const e = new jt();
    e.t = this.t;
    for (const [o, n] of this.objects)
      e.objects.set(o, { ...n, pos: [n.pos[0], n.pos[1]], vel: [n.vel[0], n.vel[1]] });
    for (const [o, n] of this.extra)
      e.extra.set(o, [...n]);
    return e;
  }
}
function Jt(t, e) {
  const o = new Map(e.map((i) => [i.mc.id, i])), n = [];
  for (const i of t.springs ?? []) {
    for (const [r, c] of [
      ["a", i.a],
      ["b", i.b]
    ])
      if (c !== void 0 && !o.has(c))
        throw new Error(`场景校验失败:springs 中弹簧「${i.id}」的 ${r}「${c}」是木板,弹簧只能连接非木板运动物体`);
    n.push({
      id: i.id,
      a: i.a,
      bId: i.b ?? null,
      anchor: i.anchor ? [i.anchor[0], i.anchor[1]] : null,
      k: i.k,
      L0: i.L0,
      oneWay: i.oneWay
    });
  }
  return n;
}
function Z(t, e) {
  const o = e.objects.get(t.a).pos, n = t.bId !== null ? e.objects.get(t.bId).pos : t.anchor, i = [o[0] - n[0], o[1] - n[1]], r = Math.hypot(i[0], i[1]), c = r - t.L0, a = t.oneWay === "pullOnly" ? Math.max(c, 0) : t.oneWay === "pushOnly" ? Math.min(c, 0) : c;
  return { dx: i, len: r, stretch: c, effStretch: a };
}
function qt(t, e, o) {
  let n = 0, i = 0;
  for (const r of t.springs) {
    const c = r.a === e ? 1 : r.bId === e ? -1 : 0;
    if (c === 0) continue;
    const a = Z(r, o);
    if (a.len < 1e-300 || a.effStretch === 0) continue;
    const s = -c * r.k * a.effStretch / a.len;
    n += s * a.dx[0], i += s * a.dx[1];
  }
  return [n, i];
}
function xt(t, e, o) {
  const n = qt(t, e, o);
  if (n[0] === 0 && n[1] === 0) return n;
  const i = o.objects.get(e).m;
  return [n[0] / i, n[1] / i];
}
function gt(t, e, o) {
  const n = qt(t, e, o);
  if (n[0] === 0 && n[1] === 0) return 0;
  const i = t.mobiles.find((a) => a.id === e), r = o.objects.get(e), c = i.chain.kinematics(r.s);
  return n[0] * c.tangent[0] + n[1] * c.tangent[1];
}
function Zt(t, e) {
  const o = Z(t, e);
  return 0.5 * t.k * o.effStretch * o.effStretch;
}
function Tt(t, e) {
  const o = Z(t, e);
  if (o.len < 1e-300) return 0;
  const n = e.objects.get(t.a).vel, i = t.bId !== null ? e.objects.get(t.bId).vel : [0, 0];
  return ((n[0] - i[0]) * o.dx[0] + (n[1] - i[1]) * o.dx[1]) / o.len;
}
function It(t, e) {
  const o = Z(t, e), n = e.objects.get(t.a).vel, i = t.bId !== null ? e.objects.get(t.bId).vel : [0, 0];
  return (n[0] - i[0]) * o.dx[0] + (n[1] - i[1]) * o.dx[1];
}
function te(t, e, o, n) {
  const i = Z(o, e);
  if (i.len < 1e-300) return !1;
  const c = Math.sign(n || 1) * (Math.abs(n) * 2e-9 + 1e-12) - i.stretch, a = i.dx[0] / i.len, s = i.dx[1] / i.len, d = (f, u) => {
    const h = e.objects.get(f);
    return h.mode !== "flight" && h.mode !== "lockFlight" ? !1 : (h.pos = [h.pos[0] + u * c * a, h.pos[1] + u * c * s], !0);
  }, l = (f, u) => {
    const h = e.objects.get(f), g = h.mode;
    if (g !== "slide" && g !== "stick" && g !== "comoving" && g !== "lockSlide") return !1;
    const k = t.mobiles.find((I) => I.id === f).chain.kinematics(h.s), m = a * k.tangent[0] + s * k.tangent[1];
    if (Math.abs(m) < 1e-9) return !1;
    const b = u * c / m;
    return Math.abs(b) > 1e-7 ? !1 : (h.s += b, et(t, e), !0);
  };
  return !!(d(o.a, 1) || o.bId !== null && d(o.bId, -1) || l(o.a, 1) || o.bId !== null && l(o.bId, -1));
}
function ee(t, e) {
  const o = `regime:springKink:${e.id}`;
  return {
    id: `springKink:${e.id}`,
    g: (n) => {
      var i;
      return Z(e, n).stretch - (((i = n.extra.get(o)) == null ? void 0 : i[0]) ?? 0);
    },
    apply: (n) => {
      te(t, n, e, Tt(e, n)) ? n.extra.set(o, [0]) : n.extra.set(o, [Z(e, n).stretch]);
    }
  };
}
function ne(t) {
  const e = `regime:springExt:${t.id}`, o = /* @__PURE__ */ new Set(["slide", "comoving", "flight", "lockSlide", "lockFlight"]);
  return {
    id: `springExtremum:${t.id}`,
    g: (n) => {
      var c;
      const i = n.objects.get(t.a).mode, r = t.bId !== null ? n.objects.get(t.bId).mode : "anchor";
      return !o.has(i) && !o.has(r) ? 1 : It(t, n) - (((c = n.extra.get(e)) == null ? void 0 : c[0]) ?? 0);
    },
    apply: (n) => {
      V(n, `rec:springExtremum:${t.id}`, n.t, Z(t, n).stretch, Tt(t, n)), n.extra.set(e, [It(t, n)]);
    }
  };
}
function oe(t) {
  const e = [];
  for (const o of t.springs)
    o.oneWay !== void 0 && e.push(ee(t, o)), e.push(ne(o));
  return e;
}
function ie(t, e) {
  const o = [];
  for (const n of t.structures) {
    if (n.type !== "rails") continue;
    const i = n.to[0] - n.from[0], r = n.to[1] - n.from[1], c = Math.hypot(i, r), a = [i / c, r / c], s = e.filter((d) => !d.free && d.mc.chain.segs.some((l) => l.seg.id === n.id)).map((d) => {
      const l = d.mc.chain.kinematics(d.q0).pos;
      return { id: d.mc.id, proj: (l[0] - n.from[0]) * a[0] + (l[1] - n.from[1]) * a[1] };
    }).sort((d, l) => d.proj - l.proj).map((d, l) => ({ id: d.id, w: l % 2 === 0 ? 1 : -1 }));
    if (s.length === 0)
      throw new Error(`场景校验失败:导轨「${n.id}」无杆(无物体初始位于该段所在链)`);
    o.push({
      id: n.id,
      B: n.B,
      L: n.L,
      R: n.circuit.R ?? 0,
      C: n.circuit.C ?? 0,
      mu: n.mu ?? 0,
      rods: s,
      qKey: `circuit:q:${n.id}`,
      qpassKey: `circuit:qpass:${n.id}`,
      jouleKey: `heat:joule:${n.id}`,
      steadyKey: `regime:railSteady:${n.id}`
    });
  }
  return o;
}
function ft(t, e, o) {
  return e.rods.filter((n) => {
    const i = o.objects.get(n.id);
    if (i.mode !== "slide") return !1;
    const r = t.mobiles.find((a) => a.id === n.id), c = r.chain.kinematics(i.s);
    return r.chain.segs[c.index].seg.id === e.id;
  });
}
function se(t, e) {
  for (const o of t.circuits)
    if (o.id === e) return o;
  return null;
}
function wt(t, e, o, n) {
  if (e.mu === 0) return 0;
  const i = t.mobiles.find((a) => a.id === n), r = o.objects.get(n), c = i.chain.kinematics(r.s);
  return e.mu * Math.abs(z(i.m, t.g, c.normal)) * Math.abs(r.v);
}
function St(t, e, o, n) {
  const i = t.mobiles.find((d) => d.id === n), r = o.objects.get(n), c = i.chain.kinematics(r.s), a = z(i.m, t.g, c.normal), s = $t(e.mu, a, o.extra.get(i.sigmaKey)[0]);
  return i.m * _(t.g, c.tangent) + s + gt(t, n, o);
}
function Vt(t, e, o) {
  let n = 0;
  for (const r of o) n += r.w * t.B * t.L * e.objects.get(r.id).v;
  const i = t.C > 0 ? e.extra.get(t.qKey)[0] / t.C : 0;
  return (n - i) / t.R;
}
function re(t, e, o, n) {
  const i = n.length, r = [], c = [];
  for (let d = 0; d < i; d++) {
    const l = t.mobiles.find((u) => u.id === n[d].id), f = new Array(i + 1).fill(0);
    f[d] = l.m, f[i] = n[d].w * e.B * e.L, r.push(f), c.push(St(t, e, o, n[d].id));
  }
  const a = new Array(i + 1).fill(0);
  for (let d = 0; d < i; d++) a[d] = -e.C * e.B * e.L * n[d].w;
  a[i] = 1, r.push(a), c.push(0);
  const s = Mt(r, c);
  return { a: s.slice(0, i), I: s[i] };
}
function ce(t, e, o) {
  const n = ft(t, e, o);
  if (n.length === 0 || e.R === 0) return 0;
  const i = Vt(e, o, n);
  let r = 0;
  for (const a of n) {
    const s = t.mobiles.find((l) => l.id === a.id), d = (St(t, e, o, a.id) - a.w * e.B * e.L * i) / s.m;
    r += a.w * e.B * e.L * d;
  }
  const c = e.C > 0 ? i / e.C : 0;
  return (r - c) / e.R;
}
function ae(t, e, o, n, i) {
  const r = ft(t, e, o);
  if (r.length === 0) return;
  const c = t.layout;
  if (e.R > 0) {
    const d = Vt(e, o, r);
    i === r[0].id && (n[c.auxIndex.get(e.qpassKey)] += d, n[c.auxIndex.get(e.jouleKey)] += d * d * e.R, e.C > 0 && (n[c.auxIndex.get(e.qKey)] += d));
    const l = r.find((g) => g.id === i);
    if (!l) return;
    const f = t.mobiles.find((g) => g.id === i), u = o.objects.get(i), h = c.byId.get(i);
    n[h.pos[0]] += u.v, n[h.vel[0]] += (St(t, e, o, i) - l.w * e.B * e.L * d) / f.m, n[c.auxIndex.get("heat:track")] += wt(t, e, o, i);
    return;
  }
  if (i !== r[0].id) return;
  const { a, I: s } = re(t, e, o, r);
  for (let d = 0; d < r.length; d++) {
    const l = o.objects.get(r[d].id), f = c.byId.get(r[d].id);
    n[f.pos[0]] += l.v, n[f.vel[0]] += a[d], n[c.auxIndex.get("heat:track")] += wt(t, e, o, r[d].id);
  }
  n[c.auxIndex.get(e.qpassKey)] += s, n[c.auxIndex.get(e.qKey)] += s;
}
function de(t) {
  const e = [];
  for (const o of t.circuits)
    e.push({
      id: `railSteady:${o.id}`,
      direction: -1,
      g: (n) => n.extra.has(o.steadyKey) || o.R === 0 || ft(t, o, n).length === 0 ? -1 : Math.abs(ce(t, o, n)) - 1e-9,
      apply: (n) => {
        if (n.extra.has(o.steadyKey)) return;
        n.extra.set(o.steadyKey, [1]);
        const i = ft(t, o, n);
        V(n, `rec:steady:${o.id}`, n.t, ...i.map((r) => n.objects.get(r.id).v));
      }
    });
  return e;
}
const X = "heat:collision";
function Bt(t, e, o, n, i) {
  const r = (t * e + o * n + o * i * (n - e)) / (t + o), c = (t * e + o * n + t * i * (e - n)) / (t + o);
  return [r, c];
}
const dt = (t, e) => [t, e].sort().join("~");
function le(t, e) {
  const o = new Map(e.map((a) => [a.mc.id, a])), n = [], i = /* @__PURE__ */ new Set(), r = (a, s) => {
    if (a.free || s.free) return !1;
    const d = a.mc.chain.segs.map((h) => h.seg.id), l = s.mc.chain.segs.map((h) => h.seg.id);
    if (d.length === 0 || d.length !== l.length) return !1;
    const f = [...d].sort(), u = [...l].sort();
    return f.every((h, g) => h === u[g]);
  }, c = (a, s, d) => {
    const l = o.get(a), f = o.get(s);
    if (l.free !== f.free)
      throw new Error(`场景校验失败:碰撞对「${a}」「${s}」暂不支持链上/自由混合`);
    if (l.free && f.free) {
      const g = [f.freePos[0] - l.freePos[0], f.freePos[1] - l.freePos[1]], M = Math.hypot(g[0], g[1]);
      if (M < 1e-12)
        throw new Error(`场景校验失败:碰撞对「${a}」「${s}」初始位置重合,无法确定碰撞线`);
      return { behind: a, ahead: s, e: d, kind: "flight", dir: [g[0] / M, g[1] / M], key: dt(a, s) };
    }
    if (!r(l, f))
      throw new Error(`场景校验失败:碰撞对「${a}」「${s}」须在同一条轨道链上`);
    if (Math.abs(l.q0 - f.q0) < 1e-12)
      throw new Error(`场景校验失败:碰撞对「${a}」「${s}」初始位置重合`);
    const [u, h] = l.q0 < f.q0 ? [a, s] : [s, a];
    return { behind: u, ahead: h, e: d, kind: "chain", dir: [1, 0], key: dt(a, s) };
  };
  for (const a of t.collisions ?? [])
    i.add(dt(a.a, a.b)), n.push(c(a.a, a.b, a.e ?? 1));
  for (let a = 0; a < e.length; a++)
    for (let s = a + 1; s < e.length; s++) {
      const d = e[a], l = e[s];
      d.free || l.free || i.has(dt(d.mc.id, l.mc.id)) || r(d, l) && (Math.abs(d.q0 - l.q0) < 1e-12 || n.push(c(d.mc.id, l.mc.id, 1)));
    }
  return n;
}
function Pt(t, e, o) {
  const n = t.mobiles.find((s) => s.id === o), i = e.objects.get(o);
  let r = 0, c = n.hasGravity ? -t.g : 0;
  for (const s of t.fields) {
    const d = s.accel(i.pos, i.vel, n.q, n.m, e);
    r += d[0], c += d[1];
  }
  const a = xt(t, o, e);
  return [r + a[0], c + a[1]];
}
function At(t, e, o, n) {
  const i = t.mobiles.find((c) => c.id === o), r = e.objects.get(o);
  if (Math.abs(n) <= 1e-12) {
    r.v = 0;
    const c = i.chain.kinematics(r.s), a = i.chain.segs[c.index].seg, s = a.kind === "arc" ? Math.abs(J(i.m, t.g, 0, a.radius, c.normal)) : z(i.m, t.g, c.normal), d = i.m * _(t.g, c.tangent);
    if (nt(a.mu, s, d)) {
      r.mode = "stick";
      return;
    }
    r.mode = "slide", e.extra.set(i.sigmaKey, [Math.sign(d) || 1]);
    return;
  }
  r.v = n, r.mode = "slide", e.extra.set(i.sigmaKey, [Math.sign(n)]);
}
function fe(t, e, o) {
  const n = o.extra.get(ut(e))[0], i = o.objects.get(e.behind).v;
  let r = 0;
  const c = (a) => {
    const s = t.mobiles.find((h) => h.id === a), d = o.objects.get(a), l = s.chain.kinematics(d.s), f = s.chain.segs[l.index].seg, u = f.kind === "arc" ? J(s.m, t.g, i, f.radius, l.normal) : z(s.m, t.g, l.normal);
    return r += f.mu * Math.abs(u) * Math.abs(i), s.m * _(t.g, l.tangent) + $t(f.mu, u, n) + gt(t, a, o);
  };
  return { f1: c(e.behind), f2: c(e.ahead), heatDot: r };
}
function ut(t) {
  return `regime:lockSigma:${t.key}`;
}
function ue(t, e, o, n, i) {
  if (i !== e.behind) return;
  const r = o.objects.get(e.behind).m, c = o.objects.get(e.ahead).m, { f1: a, f2: s, heatDot: d } = fe(t, e, o), l = (a + s) / (r + c), f = o.objects.get(e.behind).v, u = t.layout.auxIndex.get("heat:track");
  for (const h of [e.behind, e.ahead]) {
    const g = t.layout.byId.get(h);
    n[g.pos[0]] += f, n[g.vel[0]] += l;
  }
  n[u] += d;
}
function he(t, e, o, n, i) {
  const r = o.objects.get(e.behind), c = o.objects.get(e.ahead), a = Pt(t, o, e.behind), s = Pt(t, o, e.ahead), d = [(r.m * a[0] + c.m * s[0]) / (r.m + c.m), (r.m * a[1] + c.m * s[1]) / (r.m + c.m)], l = t.mobiles.find((g) => g.id === i), f = o.objects.get(i), u = t.layout.byId.get(i);
  n[u.pos[1]] += f.vel[0], n[u.pos[2]] += f.vel[1], n[u.vel[1]] += d[0], n[u.vel[2]] += d[1];
  let h = 0;
  for (const g of t.fields) h += g.power(f.pos, f.vel, l.q, o);
  n[t.layout.auxIndex.get("work:field")] += h;
}
function bt(t, e) {
  for (const o of t.collisions)
    if (o.behind === e || o.ahead === e) return o;
  return null;
}
function me(t) {
  const e = [];
  for (const o of t.collisions)
    e.push(o.kind === "chain" ? ge(t, o) : pe(o)), o.e === 0 && o.kind === "chain" && e.push(ve(t, o));
  return e;
}
function ge(t, e) {
  return {
    id: `collide:${e.key}`,
    g: (o) => o.objects.get(e.ahead).s - o.objects.get(e.behind).s,
    apply: (o) => {
      const n = o.objects.get(e.behind), i = o.objects.get(e.ahead), r = (f) => f === "slide" || f === "stick";
      if (!r(n.mode) || !r(i.mode)) return;
      const c = n.v, a = i.v;
      if (c <= a) return;
      const [s, d] = Bt(n.m, c, i.m, a, e.e), l = 0.5 * n.m * (c * c - s * s) + 0.5 * i.m * (a * a - d * d);
      if (o.extra.set(X, [o.extra.get(X)[0] + l]), V(o, `rec:collision:${e.key}`, o.t, c, a, s, d, l), e.e === 0) {
        be(t, e, o, s);
        return;
      }
      At(t, o, e.behind, s), At(t, o, e.ahead, d);
    }
  };
}
function pe(t) {
  return {
    id: `collide:${t.key}`,
    g: (e) => {
      const o = e.objects.get(t.ahead).pos, n = e.objects.get(t.behind).pos;
      return (o[0] - n[0]) * t.dir[0] + (o[1] - n[1]) * t.dir[1];
    },
    apply: (e) => {
      const o = e.objects.get(t.behind), n = e.objects.get(t.ahead);
      if (o.mode !== "flight" || n.mode !== "flight") return;
      const i = o.vel[0] * t.dir[0] + o.vel[1] * t.dir[1], r = n.vel[0] * t.dir[0] + n.vel[1] * t.dir[1];
      if (i <= r) return;
      const [c, a] = Bt(o.m, i, n.m, r, t.e);
      if (t.e === 0) {
        const d = 0.5 * o.m * (o.vel[0] ** 2 + o.vel[1] ** 2 - c * c) + 0.5 * n.m * (n.vel[0] ** 2 + n.vel[1] ** 2 - a * a);
        e.extra.set(X, [e.extra.get(X)[0] + d]), V(e, `rec:collision:${t.key}`, e.t, i, r, c, a, d);
        for (const [l, f] of [
          [t.behind, c],
          [t.ahead, a]
        ]) {
          const u = e.objects.get(l);
          u.vel = [f * t.dir[0], f * t.dir[1]], u.mode = "lockFlight";
        }
        return;
      }
      const s = 0.5 * o.m * (i * i - c * c) + 0.5 * n.m * (r * r - a * a);
      e.extra.set(X, [e.extra.get(X)[0] + s]), V(e, `rec:collision:${t.key}`, e.t, i, r, c, a, s), o.vel = [o.vel[0] + (c - i) * t.dir[0], o.vel[1] + (c - i) * t.dir[1]], n.vel = [n.vel[0] + (a - r) * t.dir[0], n.vel[1] + (a - r) * t.dir[1]];
    }
  };
}
function be(t, e, o, n) {
  const i = o.objects.get(e.behind), r = o.objects.get(e.ahead);
  if (r.s = i.s, Math.abs(n) <= 1e-12) {
    if (i.v = 0, r.v = 0, Ft(t, e, o)) {
      i.mode = "stick", r.mode = "stick";
      return;
    }
    i.mode = "lockSlide", r.mode = "lockSlide";
    const a = Ct(t, e, o);
    o.extra.set(ut(e), [Math.sign(a) || 1]);
    return;
  }
  i.v = n, r.v = n, i.mode = "lockSlide", r.mode = "lockSlide", o.extra.set(ut(e), [Math.sign(n)]);
}
function Ct(t, e, o) {
  let n = 0;
  for (const i of [e.behind, e.ahead]) {
    const r = t.mobiles.find((s) => s.id === i), c = o.objects.get(i), a = r.chain.kinematics(c.s);
    n += r.m * _(t.g, a.tangent);
  }
  return n;
}
function Ft(t, e, o) {
  let n = 0, i = 0;
  for (const r of [e.behind, e.ahead]) {
    const c = t.mobiles.find((f) => f.id === r), a = o.objects.get(r), s = c.chain.kinematics(a.s), d = c.chain.segs[s.index].seg, l = d.kind === "arc" ? Math.abs(J(c.m, t.g, 0, d.radius, s.normal)) : z(c.m, t.g, s.normal);
    n += c.m * _(t.g, s.tangent), i += d.mu * l;
  }
  return Math.abs(n) <= i;
}
function ve(t, e) {
  return {
    id: `lockStop:${e.key}`,
    g: (o) => o.objects.get(e.behind).v,
    apply: (o) => {
      const n = o.objects.get(e.behind), i = o.objects.get(e.ahead);
      if (n.mode !== "lockSlide" || i.mode !== "lockSlide") return;
      if (n.v = 0, i.v = 0, Ft(t, e, o)) {
        n.mode = "stick", i.mode = "stick", V(o, "rec:stop", o.t, n.s, n.pos[0], n.pos[1]);
        return;
      }
      const r = Ct(t, e, o);
      o.extra.set(ut(e), [Math.sign(r) || 1]);
    }
  };
}
const B = (t) => typeof t == "object" && t !== null, rt = (t) => typeof t == "number" && Number.isFinite(t), ye = (t) => typeof t == "string" && t.length > 0, ke = (t) => Array.isArray(t) && t.length === 2 && rt(t[0]) && rt(t[1]);
function $(t, e) {
  throw new Error(`场景校验失败:${t} ${e}`);
}
function L(t, e, o) {
  const n = t[e];
  return rt(n) || $(`${o}.${e}`, "缺失或不是有效数字"), n;
}
function W(t, e, o, n) {
  const i = t[e];
  return i === void 0 ? n : (rt(i) || $(`${o}.${e}`, "不是有效数字"), i);
}
function O(t, e, o) {
  const n = t[e];
  return ye(n) || $(`${o}.${e}`, "缺失或不是非空字符串"), n;
}
function G(t, e, o) {
  const n = t[e];
  return ke(n) || $(`${o}.${e}`, "缺失或不是 [x, y] 坐标"), [n[0], n[1]];
}
function Q(t, e) {
  return t < 0 && $(e, "必须 ≥ 0"), t;
}
function q(t, e) {
  return t > 0 || $(e, "必须为正数"), t;
}
function Lt(t, e) {
  if (B(t) || $(e, "缺失或不是对象"), t.shape === "rect") {
    const o = L(t, "x0", e), n = L(t, "y0", e), i = L(t, "x1", e), r = L(t, "y1", e);
    return (o === i || n === r) && $(e, "矩形区域退化(宽或高为 0)"), { shape: "rect", x0: o, y0: n, x1: i, y1: r };
  }
  if (t.shape === "circle")
    return {
      shape: "circle",
      center: G(t, "center", e),
      r: q(L(t, "r", e), `${e}.r`)
    };
  $(`${e}.shape`, `未知区域形状「${String(t.shape)}」(支持 rect / circle)`);
}
function $e(t, e) {
  if (t !== void 0) {
    if (B(t) || $(`${e}.time`, "必须是对象"), t.kind === "sine")
      return {
        kind: "sine",
        omega: q(L(t, "omega", `${e}.time`), `${e}.time.omega`),
        phase: W(t, "phase", `${e}.time`, 0)
      };
    if (t.kind === "square") {
      const o = q(L(t, "period", `${e}.time`), `${e}.time.period`), n = W(t, "duty", `${e}.time`, 0.5);
      return n > 0 && n < 1 || $(`${e}.time.duty`, "必须在 (0, 1) 内"), { kind: "square", period: o, duty: n };
    }
    $(`${e}.time.kind`, `未知调制类型「${String(t.kind)}」(支持 sine / square)`);
  }
}
function Me(t) {
  B(t) || $("", "场景必须是 JSON 对象");
  let e;
  t.env !== void 0 && (B(t.env) || $("env", "必须是对象"), e = {
    g: W(t.env, "g", "env", 9.8),
    ground: W(t.env, "ground", "env", 0)
  }, q(e.g, "env.g"));
  const o = t.optics !== void 0 || t.thermal !== void 0 || t.circuit !== void 0 || t.transformer !== void 0 || t.transmission !== void 0;
  t.objects === void 0 ? o || $("objects", "至少需要一个物体") : (!Array.isArray(t.objects) || !o && t.objects.length === 0) && $("objects", "至少需要一个物体");
  const n = (t.objects === void 0 ? [] : t.objects).map((v, E) => {
    const p = v, y = `objects[${E}]`;
    B(p) || $(y, "必须是对象");
    const j = p.q === void 0 ? void 0 : rt(p.q) ? p.q : $(`${y}.q`, "不是有效数字"), x = p.gravity === void 0 ? void 0 : typeof p.gravity == "boolean" ? p.gravity : $(`${y}.gravity`, "必须是布尔值");
    return { id: O(p, "id", y), m: q(L(p, "m", y), `${y}.m`), q: j, gravity: x };
  }), i = new Set(n.map((v) => v.id));
  i.size !== n.length && $("objects", "存在重复的物体 id"), t.structures === void 0 ? o || $("structures", "必须是数组") : Array.isArray(t.structures) || $("structures", "必须是数组");
  const r = (t.structures ?? []).map((v, E) => {
    const p = `structures[${E}]`;
    B(v) || $(p, "必须是对象");
    const y = v.type, j = O(v, "id", p), x = Q(W(v, "mu", p, 0), `${p}.mu`);
    if (y === "track" || y === "conveyor" || y === "rails") {
      const w = G(v, "from", p), A = G(v, "to", p);
      if (w[0] === A[0] && w[1] === A[1] && $(p, "起点与终点重合"), y === "conveyor")
        return { type: y, id: j, from: w, to: A, mu: x, belt: L(v, "belt", p) };
      if (y === "rails") {
        const R = q(L(v, "B", p), `${p}.B`), C = q(L(v, "L", p), `${p}.L`);
        B(v.circuit) || $(`${p}.circuit`, "缺失或不是对象(需要 { R?, C? },至少其一为正)");
        const K = Q(W(v.circuit, "R", `${p}.circuit`, 0), `${p}.circuit.R`), F = Q(W(v.circuit, "C", `${p}.circuit`, 0), `${p}.circuit.C`);
        return K === 0 && F === 0 && $(`${p}.circuit`, "R 与 C 不能同时为 0(开路)"), { type: y, id: j, from: w, to: A, mu: x, B: R, L: C, circuit: { R: K, C: F } };
      }
      return { type: y, id: j, from: w, to: A, mu: x };
    }
    if (y === "arc") {
      const w = v.mode === void 0 ? "pipe" : v.mode;
      w !== "pipe" && w !== "inner" && w !== "outer" && $(`${p}.mode`, "必须是 pipe / inner / outer");
      const A = W(v, "a0", p, Math.PI), R = W(v, "a1", p, 0);
      return A === R && $(p, "起止角相同"), {
        type: y,
        id: j,
        center: G(v, "center", p),
        r: q(L(v, "r", p), `${p}.r`),
        mode: w,
        a0: A,
        a1: R,
        mu: x
      };
    }
    $(`${p}.type`, `未知结构类型「${String(y)}」(支持 track / conveyor / arc)`);
  }), c = new Set(r.map((v) => v.id));
  c.size !== r.length && $("structures", "存在重复的结构 id");
  let a;
  t.fields !== void 0 && (Array.isArray(t.fields) || $("fields", "必须是数组"), a = t.fields.map((E, p) => {
    const y = `fields[${p}]`;
    B(E) || $(y, "必须是对象"), E.type !== "field" && $(`${y}.type`, `未知类型「${String(E.type)}」(支持 field)`);
    const j = O(E, "id", y), x = E.kind;
    x !== "E" && x !== "B" && $(`${y}.kind`, "必须是 E(电场)或 B(磁场)");
    const w = Lt(E.region, `${y}.region`), A = $e(E.time, y);
    return x === "E" ? { type: "field", id: j, kind: x, region: w, E: G(E, "E", y), time: A } : { type: "field", id: j, kind: x, region: w, B: L(E, "B", y), time: A };
  }), new Set(a.map((E) => E.id)).size !== a.length && $("fields", "存在重复的场区 id"));
  let s;
  if (t.optics !== void 0) {
    B(t.optics) || $("optics", "必须是对象");
    let v;
    if (t.optics.media !== void 0) {
      Array.isArray(t.optics.media) || $("optics.media", "必须是数组");
      const p = /* @__PURE__ */ new Set();
      v = t.optics.media.map((y, j) => {
        const x = `optics.media[${j}]`;
        B(y) || $(x, "必须是对象");
        const w = O(y, "id", x);
        p.has(w) && $(`${x}.id`, `介质 id「${w}」重复声明`), p.add(w);
        const A = L(y, "n", x);
        return A >= 1 || $(`${x}.n`, "折射率必须 ≥ 1"), { id: w, region: Lt(y.region, `${x}.region`), n: A };
      });
    }
    let E;
    t.optics.rays !== void 0 && (Array.isArray(t.optics.rays) || $("optics.rays", "必须是数组"), E = t.optics.rays.map((p, y) => {
      const j = `optics.rays[${y}]`;
      B(p) || $(j, "必须是对象");
      const x = L(p, "angle", j), w = p.maxDepth === void 0 ? 20 : p.maxDepth;
      return (typeof w != "number" || !Number.isInteger(w) || w < 1 || w > 100) && $(`${j}.maxDepth`, "必须是 1–100 的整数"), { from: G(p, "from", j), angle: x, maxDepth: w };
    })), s = { media: v, rays: E };
  }
  let d;
  if (t.thermal !== void 0) {
    B(t.thermal) || $("thermal", "必须是对象"), B(t.thermal.gas) || $("thermal.gas", "缺失或不是对象");
    const v = q(L(t.thermal.gas, "n", "thermal.gas"), "thermal.gas.n"), E = W(t.thermal.gas, "gamma", "thermal.gas", 5 / 3);
    E > 1 || $("thermal.gas.gamma", "必须 > 1(比热容比)"), B(t.thermal.initial) || $("thermal.initial", "缺失或不是对象(需要 { P, V })");
    const p = q(L(t.thermal.initial, "P", "thermal.initial"), "thermal.initial.P"), y = q(L(t.thermal.initial, "V", "thermal.initial"), "thermal.initial.V");
    Array.isArray(t.thermal.processes) || $("thermal.processes", "必须是数组(可为空)");
    const j = {
      isothermal: ["V", "P"],
      isobaric: ["V", "T"],
      isochoric: ["P", "T"],
      adiabatic: ["V", "P"]
    }, x = {
      isothermal: "等温",
      isobaric: "等压",
      isochoric: "等容",
      adiabatic: "绝热"
    }, w = t.thermal.processes.map((A, R) => {
      const C = `thermal.processes[${R}]`;
      B(A) || $(C, "必须是对象");
      const K = A.kind;
      K !== "isothermal" && K !== "isobaric" && K !== "isochoric" && K !== "adiabatic" && $(`${C}.kind`, `未知过程类型「${String(K)}」(支持 isothermal / isobaric / isochoric / adiabatic)`);
      const [F, U] = j[K], tt = A[F] !== void 0, at = A[U] !== void 0;
      tt === at && $(C, `${x[K]}过程的目标参量须恰好给 ${F} 或 ${U} 其一`);
      const S = ["P", "V", "T"].find((T) => T !== F && T !== U);
      S !== void 0 && A[S] !== void 0 && $(C, `${x[K]}过程不接受目标参量 ${S}(须为 ${F} 或 ${U})`);
      const D = { kind: K };
      return tt ? D[F] = q(L(A, F, C), `${C}.${F}`) : D[U] = q(L(A, U, C), `${C}.${U}`), D;
    });
    d = { gas: { n: v, gamma: E }, initial: { P: p, V: y }, processes: w };
  }
  let l;
  if (t.circuit !== void 0) {
    B(t.circuit) || $("circuit", "必须是对象"), Array.isArray(t.circuit.branches) || $("circuit.branches", "必须是数组");
    const v = /* @__PURE__ */ new Set();
    l = { branches: t.circuit.branches.map((p, y) => {
      const j = `circuit.branches[${y}]`;
      B(p) || $(j, "必须是对象");
      const x = O(p, "id", j);
      v.has(x) && $(`${j}.id`, `支路 id「${x}」重复声明`), v.add(x);
      const w = O(p, "from", j), A = O(p, "to", j);
      w === A && $(j, "支路两端不能是同一节点");
      const R = p.kind;
      if (R === "source")
        return {
          id: x,
          kind: R,
          from: w,
          to: A,
          emf: L(p, "emf", j),
          r: Q(W(p, "r", j, 0), `${j}.r`)
        };
      if (R === "R")
        return { id: x, kind: R, from: w, to: A, R: q(L(p, "R", j), `${j}.R`) };
      if (R === "meter") {
        const C = p.ideal;
        return C !== "ammeter" && C !== "voltmeter" && $(`${j}.ideal`, "必须是 ammeter(电流表)或 voltmeter(电压表)"), { id: x, kind: R, from: w, to: A, ideal: C };
      }
      if (R === "switch") {
        const C = p.closed;
        return typeof C != "boolean" && $(`${j}.closed`, "必须是布尔值"), { id: x, kind: R, from: w, to: A, closed: C };
      }
      $(`${j}.kind`, `未知支路类型「${String(R)}」(支持 source / R / meter / switch)`);
    }) };
  }
  let f;
  if (t.transformer !== void 0) {
    B(t.transformer) || $("transformer", "必须是对象");
    const v = q(W(t.transformer, "f", "transformer", 50), "transformer.f");
    f = {
      U1: q(L(t.transformer, "U1", "transformer"), "transformer.U1"),
      n1: q(L(t.transformer, "n1", "transformer"), "transformer.n1"),
      n2: q(L(t.transformer, "n2", "transformer"), "transformer.n2"),
      load: q(L(t.transformer, "load", "transformer"), "transformer.load"),
      f: v
    };
  }
  let u;
  if (t.transmission !== void 0) {
    B(t.transmission) || $("transmission", "必须是对象");
    const v = q(W(t.transmission, "f", "transmission", 50), "transmission.f"), E = G(t.transmission, "nUp", "transmission"), p = G(t.transmission, "nDown", "transmission");
    q(E[0], "transmission.nUp[0]"), q(E[1], "transmission.nUp[1]"), q(p[0], "transmission.nDown[0]"), q(p[1], "transmission.nDown[1]"), u = {
      U: q(L(t.transmission, "U", "transmission"), "transmission.U"),
      nUp: E,
      nDown: p,
      lineR: Q(L(t.transmission, "lineR", "transmission"), "transmission.lineR"),
      load: q(L(t.transmission, "load", "transmission"), "transmission.load"),
      f: v
    };
  }
  let h;
  t.couplings !== void 0 && (Array.isArray(t.couplings) || $("couplings", "必须是数组"), h = t.couplings.map((v, E) => {
    const p = `couplings[${E}]`;
    B(v) || $(p, "必须是对象"), v.type !== "stack" && $(`${p}.type`, `未知耦合类型「${String(v.type)}」(支持 stack)`);
    const y = O(v, "top", p), j = O(v, "bottom", p);
    return y === j && $(p, "top 与 bottom 不能是同一物体"), i.has(y) || $(`${p}.top`, `引用了不存在的物体「${y}」`), i.has(j) || $(`${p}.bottom`, `引用了不存在的物体「${j}」`), B(v.ground) || $(`${p}.ground`, "缺失或不是对象(需要 { mu })"), {
      type: "stack",
      top: y,
      bottom: j,
      mu: Q(L(v, "mu", p), `${p}.mu`),
      ground: { mu: Q(L(v.ground, "mu", `${p}.ground`), `${p}.ground.mu`) },
      boardLength: q(L(v, "boardLength", p), `${p}.boardLength`),
      boardAt: G(v, "boardAt", p)
    };
  }), h.length > 1 && $("couplings", "v1 暂支持最多 1 个板块耦合"));
  let g;
  if (t.collisions !== void 0) {
    Array.isArray(t.collisions) || $("collisions", "必须是数组");
    const v = /* @__PURE__ */ new Set();
    g = t.collisions.map((E, p) => {
      const y = `collisions[${p}]`;
      B(E) || $(y, "必须是对象");
      const j = O(E, "a", y), x = O(E, "b", y);
      j === x && $(y, "a 与 b 不能是同一物体"), i.has(j) || $(`${y}.a`, `引用了不存在的物体「${j}」`), i.has(x) || $(`${y}.b`, `引用了不存在的物体「${x}」`);
      const w = [j, x].sort().join("~");
      v.has(w) && $(y, `碰撞对「${j}」「${x}」重复声明`), v.add(w);
      const A = W(E, "e", y, 1);
      return (A < 0 || A > 1) && $(`${y}.e`, "恢复系数须在 [0, 1] 内"), { a: j, b: x, e: A };
    });
  }
  let M;
  if (t.springs !== void 0) {
    Array.isArray(t.springs) || $("springs", "必须是数组");
    const v = /* @__PURE__ */ new Set();
    M = t.springs.map((E, p) => {
      const y = `springs[${p}]`;
      B(E) || $(y, "必须是对象");
      const j = O(E, "id", y);
      v.has(j) && $(`${y}.id`, `弹簧 id「${j}」重复声明`), v.add(j);
      const x = O(E, "a", y);
      i.has(x) || $(`${y}.a`, `引用了不存在的物体「${x}」`);
      const w = E.b !== void 0, A = E.anchor !== void 0;
      w === A && $(y, "b(另一物体)与 anchor(固定点)必须恰好二选一");
      let R, C;
      w ? (R = O(E, "b", y), R === x && $(`${y}.b`, "b 与 a 不能是同一物体"), i.has(R) || $(`${y}.b`, `引用了不存在的物体「${R}」`)) : C = G(E, "anchor", y);
      const K = E.oneWay;
      return K !== void 0 && K !== "pushOnly" && K !== "pullOnly" && $(`${y}.oneWay`, `未知单向类型「${String(K)}」(支持 pushOnly / pullOnly)`), {
        id: j,
        a: x,
        b: R,
        anchor: C,
        k: q(L(E, "k", y), `${y}.k`),
        L0: Q(L(E, "L0", y), `${y}.L0`),
        oneWay: K
      };
    });
  }
  let k;
  if (t.ropes !== void 0) {
    Array.isArray(t.ropes) || $("ropes", "必须是数组");
    const v = /* @__PURE__ */ new Set();
    k = t.ropes.map((E, p) => {
      const y = `ropes[${p}]`;
      B(E) || $(y, "必须是对象");
      const j = O(E, "id", y);
      v.has(j) && $(`${y}.id`, `绳 id「${j}」重复声明`), v.add(j);
      const x = O(E, "a", y), w = O(E, "b", y);
      return x === w && $(y, "a 与 b 不能是同一物体"), i.has(x) || $(`${y}.a`, `引用了不存在的物体「${x}」`), i.has(w) || $(`${y}.b`, `引用了不存在的物体「${w}」`), {
        id: j,
        a: x,
        b: w,
        pulleyA: G(E, "pulleyA", y),
        pulleyB: G(E, "pulleyB", y),
        L: q(L(E, "L", y), `${y}.L`)
      };
    });
  }
  let m;
  if (t.pendulums !== void 0) {
    Array.isArray(t.pendulums) || $("pendulums", "必须是数组");
    const v = /* @__PURE__ */ new Set(), E = /* @__PURE__ */ new Set();
    m = t.pendulums.map((p, y) => {
      const j = `pendulums[${y}]`;
      B(p) || $(j, "必须是对象");
      const x = O(p, "id", j);
      v.has(x) && $(`${j}.id`, `摆 id「${x}」重复声明`), v.add(x);
      const w = O(p, "obj", j);
      i.has(w) || $(`${j}.obj`, `引用了不存在的物体「${w}」`), E.has(w) && $(`${j}.obj`, `物体「${w}」已有摆,同一物体至多一个摆`), E.add(w);
      const A = p.kind === void 0 ? "rope" : p.kind;
      return A !== "rope" && A !== "rod" && $(`${j}.kind`, `未知类型「${String(p.kind)}」(支持 rope / rod)`), {
        id: x,
        obj: w,
        pivot: G(p, "pivot", j),
        L: q(L(p, "L", j), `${j}.L`),
        kind: A
      };
    });
  }
  let b;
  if (t.gravity !== void 0) {
    B(t.gravity) || $("gravity", "必须是对象");
    const v = q(W(t.gravity, "G", "gravity", 1), "gravity.G");
    let E;
    if (t.gravity.centers !== void 0) {
      Array.isArray(t.gravity.centers) || $("gravity.centers", "必须是数组");
      const y = /* @__PURE__ */ new Set();
      E = t.gravity.centers.map((j, x) => {
        const w = `gravity.centers[${x}]`;
        B(j) || $(w, "必须是对象");
        const A = j.id === void 0 ? `c${x}` : O(j, "id", w);
        return y.has(A) && $(`${w}.id`, `引力中心 id「${A}」重复声明`), y.add(A), {
          id: A,
          pos: G(j, "pos", w),
          M: q(L(j, "M", w), `${w}.M`)
        };
      });
    }
    const p = t.gravity.pairwise;
    p !== void 0 && typeof p != "boolean" && $("gravity.pairwise", "必须是布尔值"), b = { G: v, centers: E, pairwise: p };
  }
  let I;
  t.kicks !== void 0 && (Array.isArray(t.kicks) || $("kicks", "必须是数组"), I = t.kicks.map((v, E) => {
    const p = `kicks[${E}]`;
    B(v) || $(p, "必须是对象");
    const y = O(v, "obj", p);
    return i.has(y) || $(`${p}.obj`, `引用了不存在的物体「${y}」`), {
      obj: y,
      t: Q(L(v, "t", p), `${p}.t`),
      dv: G(v, "dv", p)
    };
  })), t.init === void 0 ? o || $("init", "至少需要一个初始条件") : (!Array.isArray(t.init) || !o && t.init.length === 0) && $("init", "至少需要一个初始条件");
  const P = (t.init ?? []).map((v, E) => {
    const p = `init[${E}]`;
    B(v) || $(p, "必须是对象");
    const y = O(v, "obj", p);
    if (i.has(y) || $(`${p}.obj`, `引用了不存在的物体「${y}」`), "at" in v || "vel" in v)
      return ("on" in v || "s" in v || "v" in v) && $(p, "自由初始化(at/vel)与结构初始化(on/s/v)不能混用"), { obj: y, at: G(v, "at", p), vel: G(v, "vel", p) };
    const j = O(v, "on", p);
    return c.has(j) || $(`${p}.on`, `引用了不存在的结构「${j}」`), { obj: y, on: j, s: L(v, "s", p), v: L(v, "v", p) };
  });
  return { env: e, objects: n, structures: r, fields: a, couplings: h, collisions: g, springs: M, ropes: k, pendulums: m, gravity: b, kicks: I, optics: s, thermal: d, circuit: l, transformer: f, transmission: u, init: P };
}
class je {
  constructor(e) {
    N(this, "initial", null);
    this.components = e;
  }
  /** 清除基准总账(Engine.reset 时调用,下一次 measure 重新锁定) */
  reset() {
    this.initial = null;
  }
  /** 汇总当前状态的能量账 */
  measure(e) {
    const o = {};
    let n = 0;
    for (const r of this.components) {
      const c = r.energyTerms(e);
      for (const a of Object.keys(c))
        o[`${r.id}:${a}`] = c[a], n += c[a];
    }
    this.initial === null && (this.initial = n);
    const i = n - this.initial;
    return {
      terms: o,
      total: n,
      initialTotal: this.initial,
      residual: i,
      relResidual: i / Math.max(Math.abs(this.initial), Number.EPSILON)
    };
  }
}
function xe(t, e) {
  if (t === 0) return 0;
  const o = Math.sign(t), n = Math.sign(e);
  return o === n ? 0 : n > o ? 1 : -1;
}
function Se(t, e, o, n, i, r) {
  const c = Math.sign(n);
  let a = 0, s = o;
  for (; s - a > r; ) {
    const d = (a + s) / 2, l = t.g(i(e, d));
    l !== 0 && Math.sign(l) === c ? a = d : s = d;
  }
  return a;
}
function Ee(t, e, o) {
  const n = o.bisectTol ?? 1e-9, i = o.coincidenceTol ?? Math.max(1e-9, n * 10), r = o.maxRoundsPerStep ?? 32;
  let c = t, a = e;
  for (let s = 1; ; s++) {
    const d = o.probes(c), l = d.map((k) => k.g(c)), f = c, u = o.integrate(f, a), h = [];
    for (let k = 0; k < d.length; k++) {
      const m = d[k], b = xe(l[k], m.g(u));
      if (b === 0) continue;
      const I = m.direction ?? 0;
      I !== 0 && I !== b || h.push({ probe: m, tStar: Se(m, f, a, l[k], o.integrate, n) });
    }
    if (h.length === 0) return u;
    if (s > r)
      throw new Error(`事件引擎:单步内事件轮数超过 ${r}(疑似齐诺/抖动),已中止`);
    h.sort((k, m) => k.tStar - m.tStar);
    const g = h[0].tStar, M = h.filter((k) => k.tStar <= g + i);
    c = o.integrate(f, g), a -= g, M.sort(
      (k, m) => (m.probe.priority ?? 0) - (k.probe.priority ?? 0) || (k.probe.id < m.probe.id ? -1 : k.probe.id > m.probe.id ? 1 : 0)
    );
    for (const k of M)
      k.probe.apply(c);
  }
}
function Ie(t, e, o, n) {
  const i = o.length, r = n / 2, c = t(e, o), a = new Array(i);
  for (let u = 0; u < i; u++) a[u] = o[u] + r * c[u];
  const s = t(e + r, a);
  for (let u = 0; u < i; u++) a[u] = o[u] + r * s[u];
  const d = t(e + r, a);
  for (let u = 0; u < i; u++) a[u] = o[u] + n * d[u];
  const l = t(e + n, a), f = new Array(i);
  for (let u = 0; u < i; u++)
    f[u] = o[u] + n / 6 * (c[u] + 2 * s[u] + 2 * d[u] + l[u]);
  return f;
}
function we(t, e, o, n, i) {
  const r = o.length, c = t(e, o), a = new Array(r);
  for (let s = 0; s < i; s++) {
    const d = o[i + s] + n * c[i + s];
    a[i + s] = d, a[s] = o[s] + n * d;
  }
  for (let s = 2 * i; s < r; s++)
    a[s] = o[s] + n * c[s];
  return a;
}
const Ot = 2e-4;
class Pe {
  constructor(e) {
    /** 定步长 (s) */
    N(this, "H");
    /** 当前状态(每步整体替换,请勿在外部持有引用) */
    N(this, "state");
    /** 倍速(0.25–5×,由呈现层控制) */
    N(this, "speed", 1);
    /** 运行/暂停 */
    N(this, "running", !0);
    /** 最近一次能量审计(每步刷新) */
    N(this, "energy");
    N(this, "acc", 0);
    N(this, "kind");
    N(this, "auditor");
    this.scene = e, this.H = e.H ?? Ot, this.kind = e.integrator ?? "rk4", this.state = e.initial.clone(), this.auditor = new je(e.components), this.energy = this.auditor.measure(this.state);
  }
  /** 模拟时间 (s) */
  get simTime() {
    return this.state.t;
  }
  /** 真实时间入口:按倍速注入时间池,取整推进若干个定步长;暂停时不推进 */
  advance(e) {
    if (!(!this.running || !(e > 0)))
      for (this.acc += e * this.speed; this.acc >= this.H; )
        this.step(this.H), this.acc -= this.H;
  }
  /** 推进一个定步长(含事件处理与步末能量审计);暂停时也可手动调用 */
  step(e) {
    this.state = Ee(this.state, e, {
      probes: (o) => this.scene.probes(o),
      integrate: (o, n) => this.integrateFrom(o, n)
    }), this.energy = this.auditor.measure(this.state);
  }
  /** 回到初始状态并清空时间池与能量基准;不改变 running/speed */
  reset() {
    this.state = this.scene.initial.clone(), this.acc = 0, this.auditor.reset(), this.energy = this.auditor.measure(this.state);
  }
  pause() {
    this.running = !1;
  }
  resume() {
    this.running = !0;
  }
  /** 从 from 纯函数积分 dt:pack → 定步长积分 → unpack 到新克隆,from 不被修改 */
  integrateFrom(e, o) {
    const n = this.scene.vector, i = n.pack(e), r = e.clone(), c = (d, l) => (r.t = d, n.unpack(l, r), n.rhs(r)), a = this.kind === "semiImplicitEuler" ? we(c, e.t, i, o, n.nPos) : Ie(c, e.t, i, o), s = e.clone();
    return s.t = e.t + o, n.unpack(a, s), s;
  }
}
function Rt(t, e, o) {
  return (o % t + t) % t < e ? 1 : -1;
}
function Ae(t) {
  const e = t.time;
  if (!e) return () => 1;
  if (e.kind === "sine") {
    const r = e.phase ?? 0;
    return (c) => Math.sin(e.omega * ((c == null ? void 0 : c.t) ?? 0) + r);
  }
  const o = e.period, n = (e.duty ?? 0.5) * o, i = `regime:tvNext:${t.id}`;
  return (r) => {
    var a;
    const c = (a = r == null ? void 0 : r.extra.get(i)) == null ? void 0 : a[0];
    return c === void 0 ? Rt(o, n, (r == null ? void 0 : r.t) ?? 0) : Rt(o, n, c - 1e-12);
  };
}
function Le(t, e) {
  return (o) => {
    const n = Math.floor(o / t), i = n * t + e;
    return i > o ? i : (n + 1) * t;
  };
}
function Re(t) {
  var a;
  const e = qe(t.region), o = Ve(e), n = Te(e), i = t.kind === "E" ? [t.E[0], t.E[1]] : [0, 0], r = t.kind === "B" ? t.B : 0, c = Ae(t);
  return {
    id: t.id,
    kind: t.kind,
    region: e,
    E: i,
    B: r,
    signedDist: o,
    gradDist: n,
    contains: (s) => o(s) >= 0,
    accel: (s, d, l, f, u) => {
      if (l === 0 || o(s) < 0) return [0, 0];
      const h = c(u);
      if (h === 0) return [0, 0];
      if (t.kind === "E") return [h * l * i[0] / f, h * l * i[1] / f];
      const g = h * l * r / f;
      return [g * d[1], -g * d[0]];
    },
    power: (s, d, l, f) => t.kind !== "E" || l === 0 || o(s) < 0 ? 0 : c(f) * l * (i[0] * d[0] + i[1] * d[1]),
    flipSchedule: ((a = t.time) == null ? void 0 : a.kind) === "square" ? {
      key: `regime:tvNext:${t.id}`,
      next: Le(t.time.period, (t.time.duty ?? 0.5) * t.time.period)
    } : null
  };
}
function Ke(t) {
  const e = [];
  for (const o of t) {
    const n = o.flipSchedule;
    n && e.push({
      id: `fieldFlip:${o.id}`,
      direction: 1,
      g: (i) => i.t - i.extra.get(n.key)[0],
      apply: (i) => {
        i.extra.set(n.key, [n.next(i.extra.get(n.key)[0])]);
      }
    });
  }
  return e;
}
function qe(t) {
  return t.shape === "rect" ? {
    shape: "rect",
    x0: Math.min(t.x0, t.x1),
    y0: Math.min(t.y0, t.y1),
    x1: Math.max(t.x0, t.x1),
    y1: Math.max(t.y0, t.y1)
  } : { shape: "circle", center: [t.center[0], t.center[1]], r: t.r };
}
function Te(t) {
  if (t.shape === "rect") {
    const { x0: n, y0: i, x1: r, y1: c } = t;
    return (a) => {
      const s = [
        [a[0] - n, [1, 0]],
        [r - a[0], [-1, 0]],
        [a[1] - i, [0, 1]],
        [c - a[1], [0, -1]]
      ];
      let d = s[0];
      for (const l of s) l[0] < d[0] && (d = l);
      return d[1];
    };
  }
  const [e, o] = t.center;
  return (n) => {
    const i = e - n[0], r = o - n[1], c = Math.hypot(i, r);
    return c > 0 ? [i / c, r / c] : [0, 0];
  };
}
function Ve(t) {
  if (t.shape === "rect") {
    const { x0: i, y0: r, x1: c, y1: a } = t;
    return (s) => Math.min(s[0] - i, c - s[0], s[1] - r, a - s[1]);
  }
  const [e, o] = t.center, { r: n } = t;
  return (i) => n - Math.hypot(i[0] - e, i[1] - o);
}
function Be(t, e, ...o) {
  const n = t.extra.get(e);
  n ? n.push(...o) : t.extra.set(e, [...o]);
}
function Ce(t, e) {
  return {
    id: `field:${e.id}`,
    g: (o) => e.signedDist(o.objects.get(t).pos),
    apply: (o) => {
      const n = o.objects.get(t);
      if (n.mode !== "flight") return;
      const i = e.gradDist(n.pos), r = i[0] * n.vel[0] + i[1] * n.vel[1] > 0, c = Math.hypot(n.vel[0], n.vel[1]);
      if (c > 1e-15) {
        const a = c * 2e-9 + 1e-12;
        n.pos = [n.pos[0] + n.vel[0] / c * a, n.pos[1] + n.vel[1] / c * a];
      }
      Be(o, `rec:field:${e.id}`, o.t, n.pos[0], n.pos[1], n.vel[0], n.vel[1], r ? 1 : 0);
    }
  };
}
const ct = "work:kick";
function Fe(t, e) {
  const o = t.gravity;
  if (!o) return null;
  const n = (o.centers ?? []).map((d) => ({
    id: d.id,
    pos: [d.pos[0], d.pos[1]],
    M: d.M
  })), i = o.G ?? 1, r = o.pairwise === !0, c = r ? e.filter((d) => d.free).map((d) => d.mc.id) : [];
  let a = 0;
  const s = e.filter((d) => d.free);
  for (const d of n)
    for (const l of s) {
      const f = Math.hypot(l.freePos[0] - d.pos[0], l.freePos[1] - d.pos[1]);
      f > 1e-12 && (a = Math.max(a, i * d.M / (f * f * f)));
    }
  for (let d = 0; d < c.length; d++)
    for (let l = d + 1; l < c.length; l++) {
      const f = e.find((g) => g.mc.id === c[d]), u = e.find((g) => g.mc.id === c[l]), h = Math.hypot(f.freePos[0] - u.freePos[0], f.freePos[1] - u.freePos[1]);
      h > 1e-12 && (a = Math.max(a, i * (f.mc.m + u.mc.m) / (h * h * h)));
    }
  return { G: i, centers: n, pairwise: r, pairIds: c, omegaRef: Math.sqrt(a) };
}
function Oe(t, e) {
  const o = new Map(e.map((i) => [i.mc.id, i])), n = [];
  for (const i of t.kicks ?? []) {
    if (!o.has(i.obj))
      throw new Error(`场景校验失败:kicks 中冲量 obj「${i.obj}」是木板,变轨冲量只作用于非木板运动物体`);
    if (i.t < 1e-9)
      throw new Error(`场景校验失败:kick「${i.obj}」时刻 t = ${i.t} 无效:t = 0 的冲量因事件语义永不到达,请直接并入初速度`);
    n.push({ objId: i.obj, t: i.t, dv: [i.dv[0], i.dv[1]] });
  }
  return n.sort((i, r) => i.t - r.t || (i.objId < r.objId ? -1 : i.objId > r.objId ? 1 : 0)), n;
}
function De(t, e, o) {
  const n = t.gravity;
  if (!n) return [0, 0];
  const i = o.objects.get(e);
  let r = 0, c = 0;
  for (const a of n.centers) {
    const s = i.pos[0] - a.pos[0], d = i.pos[1] - a.pos[1], l = s * s + d * d, f = Math.sqrt(l);
    if (f < 1e-9) continue;
    const u = -n.G * a.M / (l * f);
    r += u * s, c += u * d;
  }
  for (const a of n.pairIds) {
    if (a === e) continue;
    const s = o.objects.get(a), d = i.pos[0] - s.pos[0], l = i.pos[1] - s.pos[1], f = d * d + l * l, u = Math.sqrt(f);
    if (u < 1e-9) continue;
    const h = -n.G * s.m / (f * u);
    r += h * d, c += h * l;
  }
  return [r, c];
}
function Ge(t, e) {
  const o = {}, n = t.gravity;
  if (!n) return o;
  for (const i of n.centers) {
    let r = 0;
    for (const c of t.mobiles) {
      const a = e.objects.get(c.id);
      if (a.mode !== "flight") continue;
      const s = Math.hypot(a.pos[0] - i.pos[0], a.pos[1] - i.pos[1]);
      s < 1e-9 || (r += -n.G * i.M * c.m / s);
    }
    o[`gravPotential:${i.id}`] = r;
  }
  if (n.pairwise) {
    let i = 0;
    for (let r = 0; r < n.pairIds.length; r++)
      for (let c = r + 1; c < n.pairIds.length; c++) {
        const a = e.objects.get(n.pairIds[r]), s = e.objects.get(n.pairIds[c]);
        if (a.mode !== "flight" || s.mode !== "flight") continue;
        const d = Math.hypot(a.pos[0] - s.pos[0], a.pos[1] - s.pos[1]);
        d < 1e-9 || (i += -n.G * a.m * s.m / d);
      }
    o["gravPotential:pair"] = i;
  }
  return o;
}
function Ue(t) {
  return t.kicks.map((e, o) => {
    const n = `regime:kickFired:${e.objId}:${o}`;
    return {
      id: `kick:${e.objId}:${o}`,
      direction: 1,
      g: (i) => i.extra.has(n) ? 1 : i.t - e.t,
      apply: (i) => {
        i.extra.set(n, [1]);
        const r = i.objects.get(e.objId);
        if (r.mode !== "flight") return;
        const c = r.vel[0], a = r.vel[1];
        r.vel = [c + e.dv[0], a + e.dv[1]];
        const s = 0.5 * r.m * (r.vel[0] * r.vel[0] + r.vel[1] * r.vel[1] - c * c - a * a);
        i.extra.set(ct, [i.extra.get(ct)[0] + s]), V(i, `rec:kick:${e.objId}`, i.t, c, a, r.vel[0], r.vel[1]);
      }
    };
  });
}
const Y = "heat:ropeSnap";
function He(t, e) {
  for (const o of t.ropes)
    if (o.a === e || o.b === e) return o;
  return null;
}
function Ne(t, e) {
  const o = new Map(e.map((i) => [i.mc.id, i])), n = [];
  for (const i of t.ropes ?? []) {
    const r = (d, l, f) => {
      const u = o.get(d);
      if (!u)
        throw new Error(`场景校验失败:ropes 中绳「${i.id}」的 ${f}「${d}」是木板,轻绳只能连接非木板运动物体`);
      if (u.free)
        throw new Error(
          `场景校验失败:绳「${i.id}」端点「${d}」是自由初始化(at/vel),轻绳端点须为链上物体(自由悬挂请用竖直光滑轨道表达)`
        );
      for (const m of u.mc.chain.segs) {
        const b = m.seg;
        if (b.kind !== "track")
          throw new Error(`场景校验失败:绳「${i.id}」端点「${d}」所在链段「${b.id}」不是直线轨,轻绳暂只支持直线段`);
        if (b.mu !== 0)
          throw new Error(`场景校验失败:绳「${i.id}」端点「${d}」所在链段「${b.id}」mu ≠ 0,绳连接暂只支持光滑轨道`);
        const [I, P] = b.endpoints, v = P[0] - I[0], E = P[1] - I[1], p = v * (l[1] - I[1]) - E * (l[0] - I[0]), y = Math.hypot(v, E) * Math.hypot(l[0] - I[0], l[1] - I[1]);
        if (Math.abs(p) > 1e-6 * y)
          throw new Error(`场景校验失败:绳「${i.id}」端点「${d}」的链段「${b.id}」与滑轮点不共线`);
      }
      const h = u.mc.chain.kinematics(u.q0), g = [l[0] - h.pos[0], l[1] - h.pos[1]], M = Math.hypot(g[0], g[1]);
      if (M < 1e-12)
        throw new Error(`场景校验失败:绳「${i.id}」端点「${d}」初始位于滑轮点上,侧绳长为 0`);
      const k = (g[0] * h.tangent[0] + g[1] * h.tangent[1]) / M;
      if (Math.abs(Math.abs(k) - 1) >= 1e-6)
        throw new Error(`场景校验失败:绳「${i.id}」端点「${d}」速率系数 |c| − 1 = ${Math.abs(Math.abs(k) - 1).toExponential(2)} ≥ 1e-6,绳侧与轨道不共线`);
      return { init: u, c: Math.sign(k), l0: M };
    }, c = r(i.a, i.pulleyA, "a"), a = r(i.b, i.pulleyB, "b"), s = c.l0 + a.l0;
    if (s > i.L + 1e-9)
      throw new Error(
        `场景校验失败:绳「${i.id}」绳长不足:初始 ℓ_a+ℓ_b = ${s} 超过绳长 L = ${i.L}`
      );
    if (Math.abs(s - i.L) <= 1e-9) {
      const d = c.c * c.init.u0 + a.c * a.init.u0;
      if (Math.abs(d) > 1e-6)
        throw new Error(
          `场景校验失败:绳「${i.id}」初始速度不满足绳约束:c_a·u_a + c_b·u_b = ${d}(应 ≤ 1e-6)`
        );
    }
    n.push({
      id: i.id,
      a: i.a,
      b: i.b,
      pulleyA: [i.pulleyA[0], i.pulleyA[1]],
      pulleyB: [i.pulleyB[0], i.pulleyB[1]],
      L: i.L,
      ca: c.c,
      cb: a.c,
      slackKey: `regime:ropeSlack:${i.id}`
    });
  }
  return n;
}
function ht(t, e, o) {
  const n = e.objects.get(o).pos;
  return Math.hypot(t[0] - n[0], t[1] - n[1]);
}
function Kt(t, e, o) {
  const n = t.mobiles.find((c) => c.id === e), i = o.objects.get(e), r = n.chain.kinematics(i.s);
  return n.m * _(t.g, r.tangent) + gt(t, e, o);
}
function We(t, e, o) {
  const n = t.mobiles.find((r) => r.id === e.a).m, i = t.mobiles.find((r) => r.id === e.b).m;
  return {
    A: [
      [n, 0, -e.ca],
      [0, i, -e.cb],
      [e.ca, e.cb, 0]
    ],
    b: [Kt(t, e.a, o), Kt(t, e.b, o), 0]
  };
}
function Et(t, e, o) {
  const { A: n, b: i } = We(t, e, o), [r, c, a] = Mt(n, i);
  return { aa: r, ab: c, T: a };
}
function _e(t, e, o, n, i) {
  if (i !== e.a) return;
  const { aa: r, ab: c } = Et(t, e, o), a = t.layout.byId.get(e.a), s = t.layout.byId.get(e.b);
  n[a.pos[0]] += o.objects.get(e.a).v, n[a.vel[0]] += r, n[s.pos[0]] += o.objects.get(e.b).v, n[s.vel[0]] += c;
}
function ze(t, e, o) {
  const n = ht(e.pulleyA, o, e.a) + ht(e.pulleyB, o, e.b) - e.L;
  return n < -1e-9 || n > 1e-9 ? !0 : Et(t, e, o).T < 0;
}
function Qe(t) {
  const e = [];
  for (const o of t.ropes)
    e.push(Xe(t, o), Ye(t, o));
  return e;
}
function mt(t, e, o) {
  return t.extra.get(e.slackKey)[0] !== o ? !1 : t.objects.get(e.a).mode === "slide" && t.objects.get(e.b).mode === "slide";
}
function Xe(t, e) {
  return {
    id: `ropeSlack:${e.id}`,
    direction: -1,
    g: (o) => mt(o, e, 0) ? Et(t, e, o).T : 1,
    apply: (o) => {
      mt(o, e, 0) && (o.extra.set(e.slackKey, [1]), V(o, `rec:ropeSlack:${e.id}`, o.t));
    }
  };
}
function Ye(t, e) {
  return {
    id: `ropeSnap:${e.id}`,
    direction: 1,
    g: (o) => mt(o, e, 1) ? ht(e.pulleyA, o, e.a) + ht(e.pulleyB, o, e.b) - e.L : -1,
    apply: (o) => {
      if (!mt(o, e, 1)) return;
      const n = o.objects.get(e.a), i = o.objects.get(e.b), r = n.v, c = i.v, a = e.ca * r + e.cb * c;
      if (a >= 0) return;
      const s = -a / (e.ca * e.ca / n.m + e.cb * e.cb / i.m), d = r + e.ca * s / n.m, l = c + e.cb * s / i.m, f = 0.5 * n.m * (r * r - d * d) + 0.5 * i.m * (c * c - l * l);
      n.v = d, i.v = l, o.extra.set(Y, [o.extra.get(Y)[0] + f]), o.extra.set(e.slackKey, [0]);
      const u = t.mobiles.find((g) => g.id === e.a), h = t.mobiles.find((g) => g.id === e.b);
      o.extra.set(u.sigmaKey, [Math.sign(d) || 1]), o.extra.set(h.sigmaKey, [Math.sign(l) || 1]), et(t, o), V(o, `rec:ropeSnap:${e.id}`, o.t, r, c, d, l, f, s);
    }
  };
}
function Je(t, e) {
  for (const o of t.pendulums)
    if (o.objId === e) return o;
  return null;
}
function Ze(t, e, o, n) {
  const i = new Map(e.map((c) => [c.mc.id, c])), r = [];
  for (const c of t.pendulums ?? []) {
    const a = i.get(c.obj);
    if (!a)
      throw new Error(`场景校验失败:pendulums 中摆「${c.id}」的 obj「${c.obj}」是木板,摆物体须为非木板运动物体`);
    if (!a.free)
      throw new Error(`场景校验失败:摆「${c.id}」的物体「${c.obj}」须用自由初始化(at/vel),摆物体不走轨道链`);
    if (c.pivot[1] - c.L < n)
      throw new Error(`场景校验失败:摆「${c.id}」的摆圆穿透地面(pivot[1] − L < ground)`);
    const s = a.freePos[0] - c.pivot[0], d = a.freePos[1] - c.pivot[1], l = Math.hypot(s, d);
    if (l > c.L + 1e-6)
      throw new Error(`场景校验失败:摆「${c.id}」初始位置在摆长之外(|at−pivot| = ${l} > L = ${c.L})`);
    const f = c.kind ?? "rope", u = {
      id: c.id,
      objId: c.obj,
      pivot: [c.pivot[0], c.pivot[1]],
      L: c.L,
      kind: f,
      snapHeat0: 0,
      snapVr0: 0,
      snapVt0: 0
    };
    if (Math.abs(l - c.L) <= 1e-6) {
      const h = Math.atan2(s, -d), g = Math.cos(h), M = Math.sin(h), k = (a.freeVel[0] * s + a.freeVel[1] * d) / l, m = a.freeVel[0] * g + a.freeVel[1] * M, b = k > 1e-6 || f === "rod" && k < -1e-6;
      b && (u.snapHeat0 = 0.5 * a.mc.m * k * k, u.snapVr0 = k, u.snapVt0 = m, a.freeVel = [m * g, m * M]);
      const I = m / c.L, P = a.mc.m * (o * Math.cos(h) + I * I * c.L);
      !(!b && f === "rope" && k < -1e-6) && (f === "rod" || P >= 0) && (a.mode = "pendulum", a.q0 = h, a.u0 = I);
    }
    r.push(u);
  }
  return r;
}
function tn(t, e) {
  for (const o of t.pendulums)
    o.snapHeat0 > 0 && (e.extra.set(Y, [e.extra.get(Y)[0] + o.snapHeat0]), V(e, `rec:pendCatch:${o.id}`, 0, o.snapVr0, o.snapVt0));
}
function Dt(t, e, o) {
  const n = o.objects.get(e.objId), i = n.v;
  return n.m * (t.g * Math.cos(n.s) + i * i * e.L);
}
function en(t, e, o, n) {
  const i = t.layout.byId.get(e.objId), r = o.objects.get(e.objId), c = r.s, a = r.v, s = Math.cos(c), d = Math.sin(c), l = t.mobiles.find((g) => g.id === e.objId);
  let f = 0;
  const u = xt(t, e.objId, o);
  f += u[0] * s + u[1] * d;
  let h = 0;
  for (const g of t.fields) {
    const M = g.accel(r.pos, r.vel, l.q, l.m, o);
    f += M[0] * s + M[1] * d, h += g.power(r.pos, r.vel, l.q, o);
  }
  n[i.pos[0]] += a, n[i.vel[0]] += -(t.g / e.L) * Math.sin(c) + f / e.L, n[t.layout.auxIndex.get("work:field")] += h;
}
function nn(t) {
  const e = [];
  for (const o of t.pendulums)
    e.push(on(t, o)), o.kind === "rope" && e.push(sn(t, o), rn(t, o));
  return e;
}
function on(t, e) {
  return {
    id: `pendApex:${e.id}`,
    g: (o) => {
      const n = o.objects.get(e.objId);
      return n.mode === "pendulum" ? Math.sin(n.s) : 1;
    },
    apply: (o) => {
      const n = o.objects.get(e.objId);
      if (n.mode !== "pendulum") return;
      const i = n.s, r = Math.abs(n.v * e.L), c = Dt(t, e, o), a = Math.cos(i) <= 0, s = Math.round(i / Math.PI);
      n.s = s * Math.PI + (Math.sign(n.v) || 1) * 1e-12, et(t, o), V(o, a ? `rec:pendTop:${e.id}` : `rec:pendBottom:${e.id}`, o.t, r, c);
    }
  };
}
function sn(t, e) {
  return {
    id: `pendSlack:${e.id}`,
    direction: -1,
    g: (o) => o.objects.get(e.objId).mode === "pendulum" ? Dt(t, e, o) : 1,
    apply: (o) => {
      const n = o.objects.get(e.objId);
      n.mode === "pendulum" && (V(o, `rec:pendSlack:${e.id}`, o.t, n.pos[0], n.pos[1], n.vel[0], n.vel[1]), n.mode = "flight");
    }
  };
}
function rn(t, e) {
  return {
    id: `pendCatch:${e.id}`,
    direction: 1,
    g: (o) => {
      const n = o.objects.get(e.objId);
      return n.mode !== "flight" ? -1 : Math.hypot(n.pos[0] - e.pivot[0], n.pos[1] - e.pivot[1]) - e.L;
    },
    apply: (o) => {
      const n = o.objects.get(e.objId);
      if (n.mode !== "flight") return;
      const i = n.pos[0] - e.pivot[0], r = n.pos[1] - e.pivot[1], c = Math.atan2(i, -r), a = Math.cos(c), s = Math.sin(c), d = Math.hypot(i, r), l = (n.vel[0] * i + n.vel[1] * r) / d, f = n.vel[0] * a + n.vel[1] * s, u = 0.5 * n.m * l * l;
      o.extra.set(Y, [o.extra.get(Y)[0] + u]), n.vel = [f * a, f * s], V(o, `rec:pendCatch:${e.id}`, o.t, l, f), !(n.m * (t.g * Math.cos(c) + f * f / e.L) < 0) && (n.mode = "pendulum", n.s = c, n.v = f / e.L, et(t, o));
    }
  };
}
function cn(t) {
  const { g: e, board: o } = t, n = new Map(t.pendulums.map((i) => [i.objId, i.L]));
  return {
    id: "world",
    forces: () => /* @__PURE__ */ new Map(),
    probes: () => [],
    energyTerms: (i) => {
      let r = 0, c = 0;
      for (const s of t.mobiles) {
        const d = i.objects.get(s.id), l = d.mode, f = l === "flight" || l === "done" || l === "lockFlight" ? d.vel[0] * d.vel[0] + d.vel[1] * d.vel[1] : l === "pendulum" ? d.v * d.v * n.get(s.id) ** 2 : d.v * d.v;
        r += 0.5 * s.m * f, s.hasGravity && (c += s.m * e * d.pos[1]);
      }
      if (o) {
        const s = i.objects.get(o.info.id);
        r += 0.5 * o.info.m * s.v * s.v, c += o.info.m * e * s.pos[1];
      }
      const a = {
        kinetic: r,
        potential: c,
        heatTrack: i.extra.get("heat:track")[0],
        heatBelt: i.extra.get("heat:belt")[0],
        heatStack: i.extra.get("heat:stack")[0],
        heatGround: i.extra.get("heat:ground")[0],
        heatLand: i.extra.get("heat:land")[0],
        motorWork: -i.extra.get("work:motor")[0],
        fieldWork: -i.extra.get("work:field")[0]
      };
      i.extra.has(X) && (a.heatCollision = i.extra.get(X)[0]), i.extra.has(Y) && (a.heatRopeSnap = i.extra.get(Y)[0]);
      for (const s of t.springs) a[`spring:${s.id}`] = Zt(s, i);
      Object.assign(a, Ge(t, i)), i.extra.has(ct) && (a.kickWork = -i.extra.get(ct)[0]);
      for (const s of t.circuits)
        if (a[`jouleHeat:${s.id}`] = i.extra.get(s.jouleKey)[0], s.C > 0) {
          const d = i.extra.get(s.qKey)[0];
          a[`capacitor:${s.id}`] = d * d / (2 * s.C);
        }
      return a;
    },
    checkpoints: (i) => {
      const r = {};
      for (const [c, a] of i.extra)
        if (c.startsWith("rec:"))
          for (let s = 0; s < a.length; s++) r[`${c}[${s}]`] = a[s];
      return r;
    }
  };
}
function an(t, e, o) {
  var c, a;
  const n = ((a = (c = t.couplings) == null ? void 0 : c[0]) == null ? void 0 : a.bottom) ?? null, i = new Map(t.objects.map((s) => [s.id, s])), r = /* @__PURE__ */ new Set();
  for (const s of t.init) {
    if (s.obj === n) throw new Error(`场景校验失败:木板「${s.obj}」不需要初始条件(由板块耦合管理)`);
    if (r.has(s.obj)) throw new Error(`场景校验失败:物体「${s.obj}」有重复的初始条件`);
    r.add(s.obj);
  }
  for (const s of t.objects)
    if (s.id !== n && !r.has(s.id))
      throw new Error(`场景校验失败:物体「${s.id}」缺少初始条件(init 须覆盖每个非木板物体)`);
  return t.init.map((s) => {
    const d = i.get(s.obj), l = {
      id: d.id,
      m: d.m,
      q: d.q ?? 0,
      hasGravity: d.gravity !== !1,
      chain: new kt([]),
      sigmaKey: Qt(d.id)
    };
    if ("at" in s)
      return { mc: l, q0: 0, u0: 0, mode: "flight", sigma: 1, free: !0, freePos: s.at, freeVel: s.vel };
    const f = zt(e, s.on);
    l.chain = f.chain;
    const u = e.find((v) => v.id === s.on);
    if (s.s < 0 || s.s > u.length)
      throw new Error(
        `场景校验失败:init 中 s=${s.s} 超出结构「${s.on}」长度 [0, ${u.length}]`
      );
    const h = f.chain.segs.find((v) => v.seg.id === s.on), g = h.flip ? h.offset + u.length - s.s : h.offset + s.s;
    let M = h.flip ? -s.v : s.v, k, m;
    const b = f.chain.kinematics(g), I = f.chain.segs[b.index].seg, P = l.m * _(o, b.tangent);
    if (I.kind === "conveyor") {
      const v = M - I.belt, E = z(l.m, o, b.normal);
      Math.abs(v) <= 1e-9 && nt(I.mu, E, P) ? (k = "comoving", m = 1, M = I.belt) : (k = "slide", m = v !== 0 ? Math.sign(v) : Math.sign(P) || 1);
    } else if (M !== 0)
      k = "slide", m = Math.sign(M);
    else {
      const v = I.kind === "arc" ? Math.abs(J(l.m, o, 0, I.radius, b.normal)) : z(l.m, o, b.normal);
      I.mu > 0 && nt(I.mu, v, P) ? (k = "stick", m = 1) : (k = "slide", m = Math.sign(P) || 1);
    }
    return { mc: l, q0: g, u0: M, mode: k, sigma: m, free: !1 };
  });
}
function dn(t, e, o, n) {
  var f;
  const i = ((f = t.couplings) == null ? void 0 : f[0]) ?? null;
  if (!i) return null;
  const r = e.find((u) => u.mc.id === i.top);
  if (!r) throw new Error(`场景校验失败:couplings[0].top 必须是带初始条件的滑块「${i.top}」`);
  if (r.free) throw new Error("场景校验失败:自由初始化(at/vel)暂不支持板块耦合");
  const c = r.mc.chain, [a, s] = c.ends(), d = i.boardAt;
  if (Math.hypot(s[0] - d[0], s[1] - d[1]) > 1e-3)
    throw new Error(
      `场景校验失败:boardAt (${d[0]}, ${d[1]}) 必须位于链的终点端附近(链端:(${a[0].toFixed(3)}, ${a[1].toFixed(3)}) 与 (${s[0].toFixed(3)}, ${s[1].toFixed(3)});v1 暂只支持终点端)`
    );
  if (Math.abs(c.kinematics(c.length).tangent[1]) > 1e-6)
    throw new Error("场景校验失败:板块耦合仅支持水平轨道的链端(链接端切向不水平)");
  if (Math.abs(d[1] - n) > 1e-9)
    throw new Error("场景校验失败:v1 要求木板面与地面同高(boardAt[1] 须等于 env.ground)");
  const l = t.objects.find((u) => u.id === i.bottom).m;
  return {
    info: {
      id: i.bottom,
      m: l,
      x0: d[0],
      y: d[1],
      length: i.boardLength,
      muTop: i.mu,
      muGround: i.ground.mu
    },
    params: { m: r.mc.m, boardM: l, muTop: i.mu, muGround: i.ground.mu, g: o },
    topId: i.top
  };
}
function ln(t, e) {
  const o = new jt();
  for (const n of e)
    o.objects.set(
      n.mc.id,
      n.free ? { m: n.mc.m, pos: [n.freePos[0], n.freePos[1]], vel: [n.freeVel[0], n.freeVel[1]], structure: void 0, s: n.q0, v: n.u0, mode: n.mode } : { m: n.mc.m, pos: [0, 0], vel: [0, 0], structure: void 0, s: n.q0, v: n.u0, mode: n.mode }
    );
  if (t.board) {
    const n = t.board.info;
    o.objects.set(n.id, { m: n.m, pos: [n.x0, n.y], vel: [0, 0], s: n.x0, v: 0, mode: "idle" });
  }
  for (const n of t.layout.auxKeys) o.extra.set(n, [0]);
  for (const n of e) o.extra.set(n.mc.sigmaKey, [n.sigma]);
  o.extra.set(st, [1]);
  for (const n of t.fields)
    n.flipSchedule && o.extra.set(n.flipSchedule.key, [n.flipSchedule.next(0)]);
  et(t, o);
  for (const n of t.ropes) o.extra.set(n.slackKey, [ze(t, n, o) ? 1 : 0]);
  return tn(t, o), o;
}
const fn = [
  "heat:track",
  "heat:belt",
  "heat:stack",
  "heat:ground",
  "work:motor",
  "heat:land",
  "work:field"
];
function un(t, e, o = []) {
  const n = [];
  let i = 0;
  for (const d of t)
    n.push({ id: d, role: "mobile", pos: [i, i + 1, i + 2], vel: [] }), i += 3;
  e !== null && (n.push({ id: e, role: "board", pos: [i], vel: [] }), i += 1);
  const r = i;
  let c = r;
  for (const d of n) {
    const l = d.pos.length;
    d.vel = Array.from({ length: l }, (f, u) => c + u), c += l;
  }
  const a = [...fn, ...o], s = new Map(a.map((d, l) => [d, c + l]));
  return {
    size: c + a.length,
    nPos: r,
    objects: n,
    byId: new Map(n.map((d) => [d.id, d])),
    auxKeys: a,
    auxIndex: s
  };
}
function hn(t, e, o) {
  return t <= o + 1e-9 && e <= 0;
}
function mn(t, e, o, n) {
  const i = t.muTop * t.m * t.g, r = -i * n / t.m, c = i * n, a = t.muGround * (t.m + t.boardM) * t.g;
  let s;
  return o !== 0 ? s = (c - a * Math.sign(o)) / t.boardM : Math.abs(c) <= a ? s = 0 : s = (c - a * Math.sign(c)) / t.boardM, {
    aU: r,
    aVB: s,
    qStackDot: i * Math.abs(e - o),
    qGroundDot: a * Math.abs(o)
  };
}
function gn(t) {
  return t.m * t.muGround * t.g <= t.muTop * t.m * t.g;
}
function pn(t, e) {
  return e === 0 ? 0 : -t.muGround * t.g;
}
function bn(t) {
  const { g: e, ground: o, board: n } = t;
  function i(s, d) {
    const l = s.objects.get(d), f = 0.5 * l.m * (l.vel[0] * l.vel[0] + l.vel[1] * l.vel[1]);
    s.extra.set("heat:land", [s.extra.get("heat:land")[0] + f]), l.pos = [l.pos[0], o], l.vel = [0, 0], l.v = 0, l.mode = "done", V(s, "rec:land", s.t, l.pos[0], o);
  }
  function r(s, d, l, f) {
    const u = s.objects.get(d);
    if (V(s, l, ...f), hn(u.pos[1], u.vel[1], o)) {
      i(s, d);
      return;
    }
    u.mode = "flight";
  }
  function c(s, d) {
    return (l) => {
      const f = l.objects.get(s.id);
      if (f.mode === "lockSlide") {
        const u = bt(t, s.id);
        if (u) {
          const h = u.behind === s.id ? u.ahead : u.behind, g = l.objects.get(h);
          if (g.mode === "lockSlide") {
            const M = t.mobiles.find((k) => k.id === h);
            g.mode = "slide", l.extra.set(M.sigmaKey, [Math.sign(g.v) || 1]);
          }
        }
        f.mode = "slide", l.extra.set(s.sigmaKey, [Math.sign(f.v) || 1]);
      }
      if (!(f.mode !== "slide" && f.mode !== "comoving")) {
        if (n && s.id === n.topId && d === 1) {
          const u = f.vel[0];
          if (V(l, "rec:exit", l.t, f.s, f.v), u <= 0) {
            i(l, s.id);
            return;
          }
          f.mode = "stack", f.s = n.info.x0, f.v = u, l.extra.set(st, [1]);
          const h = l.objects.get(n.info.id);
          h.mode = "active", h.s = n.info.x0, h.v = 0, et(t, l), V(l, "rec:stackEnter", l.t, u);
          return;
        }
        V(l, "rec:exit", l.t, f.s, f.v), r(l, s.id, "rec:exitFlight", [l.t, f.pos[0], f.pos[1], f.vel[0], f.vel[1]]);
      }
    };
  }
  function a(s, d) {
    const l = s.id, f = d.objects.get(l), u = f.mode, h = [];
    if ((u === "slide" || u === "comoving") && (s.chain.joints().forEach((M, k) => {
      h.push({
        id: `${l}/joint:${k}`,
        priority: 10,
        g: (m) => m.objects.get(l).s - M,
        apply: (m) => {
          const b = m.objects.get(l);
          if (b.mode !== "slide" && b.mode !== "comoving") return;
          V(m, "rec:joint", m.t, M, b.v), b.s = M + Math.sign(b.v) * 1e-12;
          const I = s.chain.kinematics(M + Math.sign(b.v) * 1e-9), P = s.chain.segs[I.index].seg, v = s.m * _(e, I.tangent);
          if (P.kind === "conveyor") {
            const E = z(s.m, e, I.normal), p = b.v - P.belt;
            if (Math.abs(p) <= 1e-9 && nt(P.mu, E, v)) {
              b.mode = "comoving", b.v = P.belt, V(m, "rec:comoving", m.t, P.belt);
              return;
            }
            m.extra.set(s.sigmaKey, [p !== 0 ? Math.sign(p) : Math.sign(v) || 1]);
          } else
            m.extra.set(s.sigmaKey, [b.v !== 0 ? Math.sign(b.v) : Math.sign(v) || 1]);
          b.mode = "slide";
        }
      });
    }), h.push({
      id: `${l}/chainEnd:right`,
      priority: 20,
      direction: 1,
      g: (M) => M.objects.get(l).s - s.chain.length,
      apply: c(s, 1)
    }), h.push({
      id: `${l}/chainEnd:left`,
      priority: 20,
      direction: -1,
      g: (M) => M.objects.get(l).s,
      apply: c(s, -1)
    })), u === "slide") {
      const g = s.chain.kinematics(f.s), M = s.chain.segs[g.index].seg;
      if (M.kind !== "conveyor" && M.mu > 0 && h.push({
        id: `${l}/stop`,
        g: (k) => k.objects.get(l).v,
        apply: (k) => {
          const m = k.objects.get(l);
          if (m.mode !== "slide") return;
          const b = s.chain.kinematics(m.s), I = s.chain.segs[b.index].seg;
          if (I.kind === "conveyor") return;
          const P = I.kind === "arc" ? Math.abs(J(s.m, e, 0, I.radius, b.normal)) : z(s.m, e, b.normal), v = s.m * _(e, b.tangent);
          m.v = 0, nt(I.mu, P, v) ? (m.mode = "stick", V(k, "rec:stop", k.t, m.s, m.pos[0], m.pos[1])) : k.extra.set(s.sigmaKey, [Math.sign(v) || 1]);
        }
      }), M.kind === "conveyor" && h.push({
        id: `${l}/comoving`,
        g: (k) => k.objects.get(l).v - M.belt,
        apply: (k) => {
          const m = k.objects.get(l);
          if (m.mode !== "slide") return;
          const b = s.chain.kinematics(m.s), I = z(s.m, e, b.normal), P = s.m * _(e, b.tangent);
          m.v = M.belt, nt(M.mu, I, P) ? (m.mode = "comoving", V(k, "rec:comoving", k.t, M.belt)) : k.extra.set(s.sigmaKey, [Math.sign(P) || 1]);
        }
      }), M.kind === "arc") {
        M.arcMode !== "pipe" && h.push({
          id: `${l}/detach:${M.id}`,
          direction: -1,
          g: (m) => {
            const b = m.objects.get(l);
            if (b.mode !== "slide") return 1;
            const I = s.chain.kinematics(b.s), P = s.chain.segs[I.index].seg;
            if (P.id !== M.id) return 1;
            const v = J(s.m, e, b.v, P.radius, I.normal);
            return Xt(P.arcMode, v);
          },
          apply: (m) => {
            const b = m.objects.get(l);
            b.mode === "slide" && (V(m, `rec:detach:${M.id}`, m.t, b.pos[0], b.pos[1], b.vel[0], b.vel[1]), r(m, l, `rec:detachFlight:${M.id}`, [
              m.t,
              b.pos[0],
              b.pos[1],
              b.vel[0],
              b.vel[1]
            ]));
          }
        });
        const k = vn(M);
        if (k !== null) {
          const m = s.chain.segs.find((I) => I.seg.id === M.id), b = m.flip ? m.offset + M.length - k : m.offset + k;
          h.push({
            id: `${l}/arcTop:${M.id}`,
            priority: -10,
            g: (I) => I.objects.get(l).s - b,
            apply: (I) => {
              const P = I.objects.get(l);
              if (P.mode !== "slide" && P.mode !== "comoving") return;
              const v = s.chain.kinematics(b), E = J(s.m, e, P.v, M.radius, v.normal);
              V(I, `rec:arcTop:${M.id}`, I.t, P.v, E), P.s = b + Math.sign(P.v) * 1e-12;
            }
          });
        }
      }
    }
    if (u === "stack" && n && l === n.topId) {
      const g = n.params, M = n.info.id;
      h.push({
        id: `${l}/stack:comoving`,
        direction: -1,
        g: (k) => k.objects.get(l).v - k.objects.get(M).v,
        apply: (k) => {
          const m = k.objects.get(l);
          if (m.mode !== "stack") return;
          const b = k.objects.get(M);
          if (Math.abs(m.v) <= 1e-12 && Math.abs(b.v) <= 1e-12) {
            m.mode = "done", b.mode = "done", V(k, "rec:boardDone", k.t, b.s, b.s - n.info.x0);
            return;
          }
          if (gn(g)) {
            const I = b.v;
            m.mode = "stackStick", m.v = I, V(k, "rec:stackComoving", k.t, I);
          } else {
            const I = k.extra.get(st)[0];
            k.extra.set(st, [-I]);
          }
        }
      }), h.push({
        id: `${l}/stack:slideOff`,
        direction: 1,
        g: (k) => k.objects.get(l).s - k.objects.get(M).s - n.info.length,
        apply: (k) => {
          const m = k.objects.get(l);
          if (m.mode !== "stack") return;
          const b = k.objects.get(M);
          V(k, "rec:slideOff", k.t, m.s, m.v), i(k, l), Math.abs(b.v) > 1e-12 ? m.mode = "boardOnly" : (b.mode = "done", V(k, "rec:boardDone", k.t, b.s, b.s - n.info.x0));
        }
      });
    }
    if (u === "stackStick" && n && l === n.topId) {
      const g = n.info.id;
      h.push({
        id: `${l}/stack:stickStop`,
        direction: -1,
        g: (M) => M.objects.get(g).v,
        apply: (M) => {
          const k = M.objects.get(l);
          if (k.mode !== "stackStick") return;
          const m = M.objects.get(g);
          k.v = 0, m.v = 0, k.mode = "done", m.mode = "done", V(M, "rec:boardDone", M.t, m.s, m.s - n.info.x0);
        }
      });
    }
    if (u === "boardOnly" && n && l === n.topId) {
      const g = n.info.id;
      h.push({
        id: `${l}/stack:boardStop`,
        direction: -1,
        g: (M) => M.objects.get(g).v,
        apply: (M) => {
          const k = M.objects.get(l);
          if (k.mode !== "boardOnly") return;
          const m = M.objects.get(g);
          m.v = 0, k.mode = "done", m.mode = "done", V(M, "rec:boardDone", M.t, m.s, m.s - n.info.x0);
        }
      });
    }
    if (u === "flight" || u === "lockFlight") {
      if (u === "flight") for (const g of t.fields) h.push(Ce(l, g));
      h.push({
        id: `${l}/land`,
        direction: -1,
        g: (g) => g.objects.get(l).pos[1] - o,
        apply: (g) => {
          const M = g.objects.get(l);
          if (!(M.mode !== "flight" && M.mode !== "lockFlight")) {
            if (M.mode === "lockFlight") {
              const k = bt(t, l);
              if (k) {
                const m = k.behind === l ? k.ahead : k.behind;
                g.objects.get(m).mode === "lockFlight" && i(g, m);
              }
            }
            i(g, l);
          }
        }
      });
    }
    return h;
  }
  return (s) => {
    const d = [];
    for (const l of t.mobiles) d.push(...a(l, s));
    return d.push(...me(t)), d.push(...oe(t)), d.push(...Qe(t)), d.push(...nn(t)), d.push(...Ue(t)), d.push(...de(t)), d.push(...Ke(t.fields)), d;
  };
}
function vn(t) {
  if (t.kind !== "arc") return null;
  const e = Math.PI / 2, o = Math.min(t.a0, t.a1), n = Math.max(t.a0, t.a1);
  return e <= o || e >= n ? null : Math.abs(e - t.a0) * t.radius;
}
function yn(t) {
  const { layout: e, g: o, fields: n, board: i } = t, r = e.auxIndex.get("heat:track"), c = e.auxIndex.get("heat:belt"), a = e.auxIndex.get("heat:stack"), s = e.auxIndex.get("heat:ground"), d = e.auxIndex.get("work:motor"), l = e.auxIndex.get("work:field");
  function f(u, h, g) {
    const M = t.layout.byId.get(h.id), [k, m, b] = M.pos, [I, P, v] = M.vel, E = u.objects.get(h.id), p = E.mode, y = E.s, j = E.v;
    if (p === "slide" || p === "comoving") {
      const x = h.chain.kinematics(y), w = h.chain.segs[x.index].seg, A = _(o, x.tangent);
      if (p === "comoving") {
        g[k] += j, g[d] += -h.m * A * w.belt;
        return;
      }
      const R = He(t, h.id);
      if (R && u.extra.get(R.slackKey)[0] === 0) {
        const U = u.objects.get(R.a), tt = u.objects.get(R.b);
        if (U.mode === "slide" && tt.mode === "slide") {
          _e(t, R, u, g, h.id);
          return;
        }
      }
      if (w.kind === "rails") {
        const U = se(t, w.id);
        if (U) {
          ae(t, U, u, g, h.id);
          return;
        }
      }
      const C = u.extra.get(h.sigmaKey)[0], K = w.kind === "arc" ? J(h.m, o, j, w.radius, x.normal) : z(h.m, o, x.normal), F = $t(w.mu, K, C);
      g[k] += j, g[I] += A + F / h.m + gt(t, h.id, u) / h.m, w.kind === "conveyor" ? (g[c] += w.mu * Math.abs(K) * Math.abs(j - w.belt), g[d] += F * w.belt) : g[r] += w.mu * Math.abs(K) * Math.abs(j);
      return;
    }
    if (p === "stack" || p === "stackStick" || p === "boardOnly") {
      const x = i.params, w = t.layout.byId.get(i.info.id), [A] = w.pos, [R] = w.vel, K = u.objects.get(i.info.id).v;
      if (p === "stack") {
        const F = mn(x, j, K, u.extra.get(st)[0]);
        g[k] += j, g[I] += F.aU, g[A] += K, g[R] += F.aVB, g[a] += F.qStackDot, g[s] += F.qGroundDot;
      } else if (p === "stackStick") {
        const F = pn(x, K);
        g[k] += j, g[I] += F, g[A] += K, g[R] += F, g[s] += x.muGround * (x.m + x.boardM) * x.g * Math.abs(K);
      } else
        g[A] += K, g[R] += K === 0 ? 0 : -x.muGround * x.g, g[s] += x.muGround * x.boardM * x.g * Math.abs(K);
      return;
    }
    if (p === "lockSlide" || p === "lockFlight") {
      const x = bt(t, h.id);
      x && (p === "lockSlide" ? ue(t, x, u, g, h.id) : he(t, x, u, g, h.id));
      return;
    }
    if (p === "pendulum") {
      const x = Je(t, h.id);
      x && en(t, x, u, g);
      return;
    }
    if (p === "flight") {
      g[m] += E.vel[0], g[b] += E.vel[1];
      let x = 0, w = h.hasGravity ? -o : 0, A = 0;
      for (const K of n) {
        const F = K.accel(E.pos, E.vel, h.q, h.m, u);
        x += F[0], w += F[1], A += K.power(E.pos, E.vel, h.q, u);
      }
      const R = xt(t, h.id, u), C = De(t, h.id, u);
      g[P] += x + R[0] + C[0], g[v] += w + R[1] + C[1], g[l] += A;
      return;
    }
  }
  return (u) => {
    const h = new Array(e.size).fill(0);
    for (const g of t.mobiles) f(u, g, h);
    return h;
  };
}
function kn(t) {
  if (t.kind === "arc") {
    const o = [];
    for (let n = 0; n <= 64; n++) o.push(t.nativeKin(t.length * n / 64).pos);
    return o;
  }
  return [t.endpoints[0], t.endpoints[1]];
}
function $n(t) {
  var tt, at;
  const e = Me(t), o = ((tt = e.env) == null ? void 0 : tt.g) ?? 9.8, n = ((at = e.env) == null ? void 0 : at.ground) ?? 0, i = e.structures.map((S) => S.type === "arc" ? Wt(S.id, S.center, S.r, S.a0 ?? Math.PI, S.a1 ?? 0, S.mu ?? 0, S.mode ?? "pipe") : S.type === "conveyor" ? Ht(S.id, S.from, S.to, S.mu ?? 0, S.belt) : S.type === "rails" ? Nt(S.id, S.from, S.to, S.mu ?? 0, S.B, S.L, S.circuit.R ?? 0, S.circuit.C ?? 0) : yt(S.id, S.from, S.to, S.mu ?? 0)), r = (e.fields ?? []).map(Re), c = an(e, i, o), a = dn(e, c, o, n), s = c.map((S) => S.mc), d = s.map((S) => S.id), l = le(e, c), f = Jt(e, c), u = Ne(e, c), h = Ze(e, c, o, n), g = Fe(e, c), M = Oe(e, c), k = ie(e, c), m = [];
  l.length > 0 && m.push(X), (u.length > 0 || h.length > 0) && m.push(Y), M.length > 0 && m.push(ct);
  for (const S of k)
    m.push(S.qpassKey, S.jouleKey), S.C > 0 && m.push(S.qKey);
  const b = un(d, (a == null ? void 0 : a.info.id) ?? null, m), I = { g: o, ground: n, layout: b, mobiles: s, fields: r, board: a, collisions: l, springs: f, ropes: u, pendulums: h, gravity: g, kicks: M, circuits: k }, P = ln(I, c), v = {
    size: b.size,
    nPos: b.nPos,
    pack: (S) => {
      const D = new Array(b.size);
      for (const T of b.objects) {
        const H = S.objects.get(T.id);
        T.role === "mobile" ? (D[T.pos[0]] = H.s, D[T.pos[1]] = H.pos[0], D[T.pos[2]] = H.pos[1], D[T.vel[0]] = H.v, D[T.vel[1]] = H.vel[0], D[T.vel[2]] = H.vel[1]) : (D[T.pos[0]] = H.s, D[T.vel[0]] = H.v);
      }
      for (const T of b.auxKeys) D[b.auxIndex.get(T)] = S.extra.get(T)[0];
      return D;
    },
    unpack: (S, D) => {
      for (const T of b.objects) {
        const H = D.objects.get(T.id);
        T.role === "mobile" ? (H.s = S[T.pos[0]], H.pos = [S[T.pos[1]], S[T.pos[2]]], H.v = S[T.vel[0]], H.vel = [S[T.vel[1]], S[T.vel[2]]]) : (H.s = S[T.pos[0]], H.v = S[T.vel[0]]);
      }
      for (const T of b.auxKeys) D.extra.set(T, [S[b.auxIndex.get(T)]]);
      et(I, D);
    },
    rhs: yn(I)
  }, E = /* @__PURE__ */ new Set();
  for (const S of c) for (const D of S.mc.chain.segs) E.add(D.seg.id);
  const p = s[0], y = {
    g: o,
    ground: n,
    segments: i.map((S) => ({
      id: S.id,
      kind: S.kind,
      mu: S.mu,
      belt: S.belt,
      arcMode: S.arcMode,
      points: kn(S),
      onChain: E.has(S.id)
    })),
    fields: r.map((S) => ({ id: S.id, kind: S.kind, region: S.region, E: S.E, B: S.B })),
    board: (a == null ? void 0 : a.info) ?? null,
    sliderM: (p == null ? void 0 : p.m) ?? 0
  }, j = Math.max(0, ...s.map((S) => Math.abs(S.q) / S.m)), x = Math.max(0, ...r.filter((S) => S.kind === "B").map((S) => Math.abs(S.B))), w = j * x, A = (S) => s.find((D) => D.id === S).m, R = Math.max(
    0,
    ...f.map((S) => Math.sqrt(S.k / (S.bId === null ? A(S.a) : Math.min(A(S.a), A(S.bId)))))
  ), C = Math.max(0, ...h.map((S) => Math.sqrt(o / S.L))), K = (g == null ? void 0 : g.omegaRef) ?? 0, F = Math.max(w, R, C, K), U = F * Ot > 1e-3 ? 1e-3 / F : void 0;
  return {
    scene: {
      components: [cn(I)],
      probes: bn(I),
      vector: v,
      initial: P,
      integrator: "rk4",
      ...U !== void 0 ? { H: U } : {}
    },
    ctx: I,
    chain: (p == null ? void 0 : p.chain) ?? new kt([]),
    chains: new Map(s.map((S) => [S.id, S.chain])),
    board: (a == null ? void 0 : a.info) ?? null,
    graphics: y,
    sliderId: (p == null ? void 0 : p.id) ?? "",
    boardId: (a == null ? void 0 : a.info.id) ?? null,
    mobileIds: d
  };
}
const Mn = (t) => t === "done" || t === "stick" || t === "idle";
function Kn(t, e = {}) {
  const { scene: o, sliderId: n } = $n(t);
  e.H !== void 0 && (o.H = e.H);
  const i = new Pe(o), r = e.tMax ?? 30, c = i.H, a = Math.ceil(r / c);
  let s = "timeout";
  for (let d = 0; d < a; d++) {
    i.step(c);
    let l = !0, f = !1;
    for (const [, u] of i.state.objects) {
      if (!Mn(u.mode)) {
        l = !1;
        break;
      }
      u.mode === "done" && (f = !0);
    }
    if (l) {
      s = f ? "done" : "stick";
      break;
    }
  }
  return jn(i, n, s);
}
function jn(t, e, o) {
  const n = t.state, i = n.objects.get(e), r = {};
  for (const [a, s] of n.extra)
    a.startsWith("rec:") && (r[a] = [...s]);
  const c = {};
  for (const [a, s] of n.objects)
    c[a] = {
      mode: s.mode,
      pos: [s.pos[0], s.pos[1]],
      speed: Math.hypot(s.vel[0], s.vel[1])
    };
  return {
    // 纯光学场景无运动物体:sliderId 为空串,终态退化为占位值
    finalMode: (i == null ? void 0 : i.mode) ?? "stick",
    finalPos: i ? [i.pos[0], i.pos[1]] : [0, 0],
    finalSpeed: i ? Math.hypot(i.vel[0], i.vel[1]) : 0,
    objects: c,
    simTime: n.t,
    energy: {
      terms: { ...t.energy.terms },
      total: t.energy.total,
      initialTotal: t.energy.initialTotal,
      relResidual: t.energy.relResidual
    },
    records: r,
    outcome: o
  };
}
const xn = 299792458, vt = 1e-12, ot = 1e-9;
function pt(t, e) {
  let o = 1;
  for (const n of t)
    Sn(n.region, e) && (o = n.n);
  return o;
}
function Sn(t, e) {
  if (t.shape === "rect") {
    const o = Math.min(t.x0, t.x1), n = Math.max(t.x0, t.x1), i = Math.min(t.y0, t.y1), r = Math.max(t.y0, t.y1);
    return e[0] >= o && e[0] <= n && e[1] >= i && e[1] <= r;
  }
  return Math.hypot(e[0] - t.center[0], e[1] - t.center[1]) <= t.r;
}
function En(t, e, o) {
  const n = Math.min(o.x0, o.x1), i = Math.max(o.x0, o.x1), r = Math.min(o.y0, o.y1), c = Math.max(o.y0, o.y1);
  let a = -1 / 0, s = [0, 0], d = 1 / 0, l = [0, 0];
  const f = [
    // 起点分量, 方向分量, lo, hi, lo 面外法向, hi 面外法向
    [t[0], e[0], n, i, [-1, 0], [1, 0]],
    [t[1], e[1], r, c, [0, -1], [0, 1]]
  ];
  for (const [u, h, g, M, k, m] of f) {
    if (Math.abs(h) < 1e-300) {
      if (u < g || u > M) return null;
      continue;
    }
    let b = (g - u) / h, I = k, P = (M - u) / h, v = m;
    b > P && ([b, P] = [P, b], [I, v] = [v, I]), b > a && (a = b, s = I), P < d && (d = P, l = v);
  }
  return a > d ? null : a > vt ? { t: a, normal: s } : d > vt ? { t: d, normal: l } : null;
}
function In(t, e, o) {
  const n = t[0] - o.center[0], i = t[1] - o.center[1], r = e[0] * n + e[1] * i, c = n * n + i * i - o.r * o.r, a = r * r - c;
  if (a < 0) return null;
  const s = Math.sqrt(a);
  for (const d of [-r - s, -r + s])
    if (d > vt)
      return { t: d, normal: [(n + e[0] * d) / o.r, (i + e[1] * d) / o.r] };
  return null;
}
function wn(t, e, o) {
  const n = [[e.from[0], e.from[1]]], i = [];
  let r = [e.from[0], e.from[1]], c = [Math.cos(e.angle), Math.sin(e.angle)], a = pt(t, r), s = 0;
  const d = e.maxDepth ?? 20;
  let l = r;
  for (let f = 0; f < d; f++) {
    let u = null;
    for (const y of t) {
      const j = y.region.shape === "rect" ? En(r, c, y.region) : In(r, c, y.region);
      j && (!u || j.t < u.t) && (u = { ...j, medium: y });
    }
    if (!u) {
      const y = [l[0] + c[0] * o, l[1] + c[1] * o];
      s += a * Math.hypot(y[0] - r[0], y[1] - r[1]), n.push(y);
      break;
    }
    const h = [r[0] + c[0] * u.t, r[1] + c[1] * u.t];
    s += a * u.t;
    let g = u.normal[0] * c[0] + u.normal[1] * c[1] > 0 ? [-u.normal[0], -u.normal[1]] : [u.normal[0], u.normal[1]];
    const M = -(c[0] * g[0] + c[1] * g[1]), k = Math.acos(Math.min(1, Math.max(-1, M))), m = pt(t, [h[0] + c[0] * ot, h[1] + c[1] * ot]), b = a / m, I = b * Math.sin(k);
    let P, v, E;
    if (I > 1 + 1e-12) {
      v = "tir", E = k;
      const y = c[0] * g[0] + c[1] * g[1];
      P = [c[0] - 2 * y * g[0], c[1] - 2 * y * g[1]];
    } else {
      v = "refract";
      const y = Math.min(I, 1);
      E = Math.asin(y);
      const j = Math.sqrt(1 - y * y), x = b * M - j;
      P = [b * c[0] + x * g[0], b * c[1] + x * g[1]];
    }
    const p = Math.hypot(P[0], P[1]);
    P = [P[0] / p, P[1] / p], i.push({ point: h, normal: g, angleIn: k, angleOut: E, kind: v, n1: a, n2: m }), n.push(h), l = h, r = [h[0] + P[0] * ot, h[1] + P[1] * ot], c = P, a = pt(t, r), s += a * ot;
  }
  if (i.length === d) {
    const f = [l[0] + c[0] * o, l[1] + c[1] * o];
    s += a * Math.hypot(f[0] - r[0], f[1] - r[1]), n.push(f);
  }
  return { points: n, events: i, opticalPath: s, time: s / xn };
}
function qn(t, e = {}) {
  const o = t.media ?? [], n = t.rays ?? [], i = e.maxLength ?? 20;
  return n.map((r) => wn(o, r, i));
}
const lt = 8.314;
function it(t, e, o) {
  return { P: e, V: o, T: e * o / (t.n * lt) };
}
function Pn(t, e, o) {
  if (o === null)
    return [
      [t.P, t.V],
      [e.P, e.V]
    ];
  const n = [];
  for (let i = 0; i < 64; i++) {
    const r = t.V + (e.V - t.V) * i / 63;
    n.push([t.P * Math.pow(t.V / r, o), r]);
  }
  return n;
}
function An(t, e, o) {
  const { n, gamma: i } = t, r = i - 1;
  let c, a, s, d, l = null;
  if (o.kind === "isothermal") {
    const f = o.V ?? e.P * e.V / o.P;
    c = it(t, e.P * e.V / f, f), a = n * lt * e.T * Math.log(f / e.V), s = 0, d = a, l = 1;
  } else if (o.kind === "isobaric") {
    const f = o.V ?? e.V * o.T / e.T;
    c = it(t, e.P, f), a = e.P * (f - e.V), s = n * lt / r * (c.T - e.T), d = s + a;
  } else if (o.kind === "isochoric") {
    const f = o.P ?? e.P * o.T / e.T;
    c = it(t, f, e.V), a = 0, s = n * lt / r * (c.T - e.T), d = s;
  } else {
    const f = o.V ?? e.V * Math.pow(e.P / o.P, 1 / i), u = e.P * Math.pow(e.V / f, i);
    c = it(t, u, f), a = (e.P * e.V - c.P * c.V) / r, d = 0, s = -a, l = i;
  }
  return { kind: o.kind, from: e, to: c, W: a, Q: d, dU: s, path: Pn(e, c, l) };
}
function Tn(t) {
  const e = { n: t.gas.n, gamma: t.gas.gamma ?? 1.6666666666666667 }, o = [it(e, t.initial.P, t.initial.V)], n = [];
  let i = 0, r = 0, c = 0;
  for (const a of t.processes) {
    const s = An(e, o[o.length - 1], a);
    n.push(s), o.push(s.to), i += s.W, r += s.Q, c += s.dU;
  }
  return { states: o, steps: n, totals: { W: i, Q: r, dU: c } };
}
function Ln(t) {
  return t.kind === "source" || t.kind === "meter" && t.ideal === "ammeter" || t.kind === "switch" && t.closed;
}
function Vn(t) {
  const e = [], o = /* @__PURE__ */ new Set();
  for (const m of t.branches)
    for (const b of [m.from, m.to])
      b !== "gnd" && !o.has(b) && (o.add(b), e.push(b));
  const n = new Map(e.map((m, b) => [m, b])), i = e.length;
  if (i === 0) throw new Error("电路求解失败:除 gnd 外没有节点");
  const r = t.branches.filter(Ln), c = r.length, a = new Map(r.map((m, b) => [m.id, b])), s = i + c, d = Array.from({ length: s }, () => new Array(s).fill(0)), l = new Array(s).fill(0);
  for (const m of t.branches) {
    if (m.kind !== "R") continue;
    const b = 1 / m.R, I = n.get(m.from), P = n.get(m.to);
    I !== void 0 && (d[I][I] += b, P !== void 0 && (d[I][P] -= b)), P !== void 0 && (d[P][P] += b, I !== void 0 && (d[P][I] -= b));
  }
  r.forEach((m, b) => {
    const I = n.get(m.from), P = n.get(m.to), v = i + b;
    I !== void 0 && (d[I][v] += 1, d[v][I] -= 1), P !== void 0 && (d[P][v] -= 1, d[v][P] += 1), m.kind === "source" && (d[v][v] += m.r, l[v] = m.emf);
  });
  for (const [m, b] of n)
    if (d[b].every((I) => I === 0))
      throw new Error(`电路求解失败:节点「${m}」无直流通路(只接了电压表或开路电键)`);
  let f;
  try {
    f = Mt(d, l);
  } catch {
    throw new Error("电路求解失败:电路奇异(存在纯电压源环或矛盾约束)");
  }
  const u = { gnd: 0 };
  e.forEach((m, b) => {
    u[m] = f[b];
  });
  const h = {}, g = {}, M = {}, k = {};
  for (const m of t.branches)
    if (m.kind === "R") {
      const b = (u[m.from] - u[m.to]) / m.R;
      h[m.id] = b, g[m.id] = b * b * m.R;
    } else if (m.kind === "source") {
      const b = f[i + a.get(m.id)];
      h[m.id] = b, g[m.id] = m.emf * b, m.r > 0 && (M[m.id] = b * b * m.r);
    } else if (m.kind === "meter") {
      if (m.ideal === "ammeter") {
        const b = f[i + a.get(m.id)];
        h[m.id] = b, k[m.id] = b;
      } else
        h[m.id] = 0, k[m.id] = u[m.from] - u[m.to];
      g[m.id] = 0;
    } else
      h[m.id] = m.closed ? f[i + a.get(m.id)] : 0, g[m.id] = 0;
  return { nodeV: u, branchI: h, powers: g, sourceHeat: M, measures: k };
}
function Bn(t) {
  const e = t.f ?? 50, o = t.U1 * t.n2 / t.n1, n = o / t.load, i = o * n;
  return { U2: o, I2: n, P: i, I1: i / t.U1, Um2: Math.SQRT2 * o, omega: 2 * Math.PI * e };
}
function Cn(t) {
  const e = t.f ?? 50, [o, n] = t.nUp, [i, r] = t.nDown, c = t.U * n / o, a = t.load * (i / r) ** 2, s = c / (t.lineR + a), d = s * s * t.lineR, l = s * a, f = l * r / i, u = f / t.load, h = f * u, g = c * s;
  return {
    U2: c,
    Rref: a,
    Iline: s,
    Ploss: d,
    U3: l,
    U4: f,
    I4: u,
    Pload: h,
    Psrc: g,
    I1: g / t.U,
    eta: h / g,
    omega: 2 * Math.PI * e
  };
}
export {
  jt as BasicSimState,
  xn as C0,
  kt as Chain,
  Ot as DEFAULT_H,
  je as EnergyAuditor,
  Pe as Engine,
  lt as R_GAS,
  zt as buildChain,
  $n as compileScene,
  Tn as evalThermal,
  Bn as evalTransformer,
  Cn as evalTransmission,
  Ce as fieldBoundaryProbe,
  Bt as impulse1D,
  Wt as makeArc,
  Ht as makeConveyor,
  Re as makeField,
  yt as makeLine,
  Ie as rk4Step,
  we as semiImplicitEulerStep,
  Kn as simulate,
  Vn as solveCircuit,
  Mt as solveLinear,
  An as solveStep,
  it as stateOf,
  Ee as stepWithEvents,
  qn as traceOptics,
  wn as traceRay,
  Me as validateDSL
};
//# sourceMappingURL=index.js.map
