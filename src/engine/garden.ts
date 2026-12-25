/** Grows the whole garden once, as one mesh. The pane is the plane z = 0 and everything hangs behind it (z < 0). */

export const VERTEX_FLOATS = 11; // position 3, normal 3, uv 2, kind + random, flex, object
export const OBJECT_FLOATS = 8; // pivot 3, phase, branch phase, swing, mode, flex

export const KIND = { nar: 0, calyx: 1, stamen: 2, almond: 3, heart: 4, leaf: 5, bark: 6, loose: 7, fruit: 8, light: 9 } as const;

type V3 = [number, number, number];
type Frame = { o: V3; x: V3; y: V3; z: V3; s: number };
type Surface = (u: number, v: number) => V3;

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => add(a, b, -1);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A frame whose y axis points along `dir`, turned by `roll` around it. */
function facing(o: V3, dir: V3, roll: number, s: number): Frame {
  const y = norm(dir);
  const a = norm(cross(Math.abs(y[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], y));
  const b = cross(y, a);
  const c = Math.cos(roll), d = Math.sin(roll);
  const x: V3 = [a[0] * c + b[0] * d, a[1] * c + b[1] * d, a[2] * c + b[2] * d];
  return { o, x, y, z: cross(x, y), s };
}
const place = (f: Frame, p: V3): V3 => add(add(add(f.o, f.x, p[0] * f.s), f.y, p[1] * f.s), f.z, p[2] * f.s);

const bezier = (p: V3[], t: number): V3 => {
  const m = 1 - t, k = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
  return p.reduce<V3>((s, q, i) => add(s, q, k[i]), [0, 0, 0]);
};

interface PetalShape { len: number; wid: number; open: [number, number]; cup: number; ruffle: number; round: number; notch: number; seed: number; base?: number; point?: number }

/** One petal growing from the axis, bending outwards from open[0] to open[1] (radians from the axis). */
function petal(s: PetalShape, turn: number, r0: number, y0: number): Surface {
  const c = Math.cos(turn), d = Math.sin(turn), k = s.open[1] - s.open[0] || 1e-3;
  return (u, v) => {
    const e = Math.max(v * (1 - s.round * u * u) - s.notch * v ** 6 * Math.exp(-((u / 0.22) ** 2)), 0);
    const a = s.open[0] + k * e;
    const r = (s.len * (Math.cos(s.open[0]) - Math.cos(a))) / k;
    const y = (s.len * (Math.sin(a) - Math.sin(s.open[0]))) / k;
    const base = s.base ?? 0.14;
    const body = s.point ? (1 - v) ** 0.8 * (0.75 + v) : Math.sin((Math.PI / 2) * Math.min(v / 0.62, 1)) ** 0.8 * (v > 0.62 ? Math.sqrt(1 - 0.985 * ((v - 0.62) / 0.38) ** 2) : 1);
    const w = s.wid * (base * (1 - v) + (1 - base * (1 - v)) * body);
    const wave = Math.sin(u * 3.1 + s.seed) + 0.5 * Math.sin(u * 7.3 + s.seed * 2.3) + 0.35 * Math.sin(v * 7 + u * 3 + s.seed);
    const off = s.cup * u * u * w + s.ruffle * s.len * v * v * (0.35 + 0.65 * Math.abs(u)) * wave;
    const rr = r0 + r - Math.cos(a) * off, yy = y0 + y + Math.sin(a) * off, l = u * w;
    return [rr * c - l * d, yy, rr * d + l * c];
  };
}

class Grower {
  verts: number[] = [];
  index: number[] = [];
  objects: number[] = [];

  object(pivot: V3, phase: number, branch: number, swing: number, mode: number, flex: number) {
    this.objects.push(...pivot, phase, branch, swing, mode, flex);
    return this.objects.length / OBJECT_FLOATS - 1;
  }

  sheet(nu: number, nv: number, at: Surface, f: Frame | null, kind: number, rnd: number, obj: number, flex: number | ((v: number) => number), wrap = false) {
    const first = this.verts.length / VERTEX_FLOATS, P: V3[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = at((i / nu) * 2 - 1, j / nv);
      P.push(f ? place(f, p) : p);
    }
    const g = (i: number, j: number) => P[j * (nu + 1) + i];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const l = wrap && i === 0 ? nu - 1 : Math.max(i - 1, 0), r = wrap && i === nu ? 1 : Math.min(i + 1, nu);
      const n = norm(cross(sub(g(r, j), g(l, j)), sub(g(i, Math.min(j + 1, nv)), g(i, Math.max(j - 1, 0)))));
      this.verts.push(...g(i, j), ...n, i / nu, j / nv, kind + Math.min(rnd, 0.99), typeof flex === 'number' ? flex : flex(j / nv), obj);
      if (i < nu && j < nv) {
        const a = first + j * (nu + 1) + i, b = a + nu + 1;
        this.index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  /** A round body around the frame's y axis. */
  turned(sides: number, rings: number, profile: (v: number) => [number, number], f: Frame, kind: number, rnd: number, obj: number, flex: number) {
    this.sheet(sides, rings, (u, v) => { const [r, y] = profile(v), a = -u * Math.PI; return [Math.cos(a) * r, y, Math.sin(a) * r]; }, f, kind, rnd, obj, flex, true);
  }

  tube(sides: number, rings: number, path: (t: number) => V3, radius: (t: number) => number, kind: number, rnd: number, obj: number, flex: number | ((v: number) => number)) {
    this.sheet(sides, rings, (u, v) => {
      const p = path(v), d = norm(sub(path(Math.min(v + 0.01, 1)), path(Math.max(v - 0.01, 0))));
      const x = norm(cross([0.13, 0.21, 1], d)), y = cross(d, x), a = u * Math.PI, r = radius(v);
      return add(add(p, x, Math.cos(a) * r), y, Math.sin(a) * r);
    }, null, kind, rnd, obj, flex, true);
  }
}

/** `wide` grows the same branches again on both sides, for screens that are wider than a phone. */
export function growGarden(seed = 7, wide = false) {
  const g = new Grower();
  const R = random(seed);
  const span = (a: number, b: number) => a + (b - a) * R();

  const stamens = (f: Frame, n: number, y0: number, len: number, spread: number, dot: number, obj: number, flex: number) => {
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + span(-0.2, 0.2), o = spread * Math.sqrt((i + 0.5) / n), l = len * span(0.75, 1.1);
      const tip = (t: number): V3 => [Math.cos(a) * (0.03 + Math.sin(o * t) * l * t), y0 + l * t * Math.cos(o * 0.8), Math.sin(a) * (0.03 + Math.sin(o * t) * l * t)];
      g.tube(3, 3, (t) => place(f, tip(t)), () => 0.0075 * f.s, KIND.stamen, 0.05, obj, flex);
      g.turned(5, 4, (v) => [Math.sin(v * Math.PI) * dot, -Math.cos(v * Math.PI) * dot], { ...f, o: place(f, tip(1)) }, KIND.stamen, 0.6 + R() * 0.35, obj, flex);
    }
  };

  const narFlower = (f: Frame, obj: number, flex: number, detail: number) => {
    const tone = R();
    g.turned(14, 9, (v) => [0.05 + 0.17 * Math.sin(Math.min(v * 1.5, 1) * 1.5) + 0.05 * v * v, v * 0.52], f, KIND.calyx, tone, obj, flex);
    for (let i = 0; i < 6; i++) {
      const s = petal({ len: 0.42, wid: 0.155, open: [1.0, 2.0], cup: 0.5, ruffle: 0.01, round: 0, notch: 0, seed: i, base: 1, point: 1 }, (i / 6) * 6.2832, 0.24, 0.46);
      g.sheet(5, 6, s, f, KIND.calyx, tone, obj, flex);
    }
    const n = 6, twist = R() * 6;
    for (let i = 0; i < n; i++) {
      const s = petal({ len: span(0.88, 1.18), wid: span(0.5, 0.64), open: [span(0.2, 0.45), span(1.3, 2.1)], cup: span(-0.1, 0.25), ruffle: span(0.055, 0.09), round: 0.1, notch: span(0.02, 0.12), seed: R() * 20 }, twist + (i / n) * 6.2832 + span(-0.12, 0.12), i % 2 ? 0.13 : 0.18, i % 2 ? 0.44 : 0.37);
      g.sheet(detail, detail, s, f, KIND.nar, tone * 0.7 + R() * 0.3, obj, flex);
    }
    stamens(f, detail > 9 ? 30 : 9, 0.42, 0.36, 0.75, 0.026, obj, flex);
  };

  const bud = (f: Frame, obj: number, flex: number) => {
    g.turned(12, 12, (v) => [0.03 + 0.21 * Math.sin(Math.PI * v ** 0.8) ** 0.9 * (1 - 0.25 * v), v * 0.85], f, KIND.calyx, R(), obj, flex);
  };

  const almondFlower = (f: Frame, obj: number, flex: number, detail: number) => {
    g.turned(10, 5, (v) => [0.04 + 0.12 * v, v * 0.2 - 0.06], f, KIND.heart, R(), obj, flex);
    const lift = span(0.85, 1.2), twist = R() * 6;
    for (let i = 0; i < 5; i++) {
      const s = petal({ len: span(0.86, 0.98), wid: span(0.47, 0.54), open: [lift, lift + span(0.15, 0.5)], cup: span(0.15, 0.35), ruffle: span(0.015, 0.03), round: 0.06, notch: span(0.03, 0.08), seed: R() * 20 }, twist + (i / 5) * 6.2832 + span(-0.06, 0.06), 0.06, 0.1 + (i % 2) * 0.02);
      g.sheet(detail, detail, s, f, KIND.almond, R(), obj, flex);
    }
    stamens(f, detail > 9 ? 20 : 8, 0.1, 0.36, 0.8, 0.026, obj, flex);
  };

  const leaf = (o: V3, dir: V3, size: number, obj: number, flex: number) => {
    const s = petal({ len: 1, wid: 0.2, open: [span(0.1, 0.4), span(0.6, 1.3)], cup: 0.55, ruffle: 0.012, round: 0, notch: 0, seed: R() * 9, base: 0.1, point: 0.6 }, 0, 0, 0);
    const slim: Surface = (u, v) => { const p = s(u, v), q = s(0, v), k = Math.sin(Math.PI * Math.min(v * 0.94 + 0.05, 1)) ** 0.8; return add(q, sub(p, q), 0.25 + k); };
    g.sheet(6, 12, slim, facing(o, dir, R() * 6.28, size), KIND.leaf, R(), obj, flex);
  };

  const fruit = (f: Frame, obj: number, flex: number) => {
    g.turned(28, 20, (v) => [Math.sin(v * Math.PI) ** 0.86 * (1 + 0.03 * Math.sin(v * 9)), 1 - Math.cos(v * Math.PI)], f, KIND.fruit, R(), obj, flex);
    for (let i = 0; i < 6; i++) g.sheet(4, 5, petal({ len: 0.5, wid: 0.2, open: [0.15, 0.7], cup: 0.4, ruffle: 0, round: 0, notch: 0, seed: i, base: 1, point: 1 }, (i / 6) * 6.2832, 0.2, 1.92), f, KIND.calyx, 0.2, obj, flex);
  };

  interface Bough { path: V3[]; kind: 'nar' | 'almond'; size: number; flowers: [t: number, side: number, reach: number][]; leaves: number; thick: number; detail: number; fruit?: number[]; buds?: number[] }

  let aside = 0, flip = 1;
  const bough = (planned: Bough) => {
    // Farther branches need a bigger step to move by the same distance on the screen.
    const b: Bough = { ...planned, path: planned.path.map(([x, y, z]): V3 => [x * flip + aside * (1 - z / 3.2), y, z]) };
    const ph = R() * 6.28, flexAt = (t: number) => t ** 1.6;
    const root = g.object([0, 0, 0], ph, ph, 0, 0, 0);
    g.tube(8, 40, (t) => { const p = bezier(b.path, t); return [p[0] + Math.sin(t * 17 + ph) * 0.008, p[1], p[2] + Math.cos(t * 13 + ph) * 0.008]; },
      (t) => b.thick * (1 - 0.72 * t) * (1 + 0.12 * Math.sin(t * 60)), KIND.bark, R(), root, flexAt);

    const hang = (t: number, side: number, reach: number, size: number, grow: (f: Frame, obj: number, flex: number) => void, dir: V3, kind: number) => {
      const from = bezier(b.path, t), flex = flexAt(t);
      const to = add(from, [side * reach, -reach * 0.35, reach * 0.3]);
      const obj = g.object(from, R() * 6.28, ph, span(0.7, 1.2), 0, flex);
      const bend = add(add(from, sub(to, from), 0.5), [0, reach * 0.3, 0]);
      g.tube(5, 7, (k) => bezier([from, bend, bend, to], k), (k) => b.thick * (0.36 - 0.1 * k), kind, R(), obj, flex);
      grow(facing(to, dir, R() * 6.28, size), obj, flex);
    };

    for (const [t, side, reach] of b.flowers) {
      const size = b.size * span(0.88, 1.12);
      hang(t, side, reach, size, (f, o, x) => (b.kind === 'nar' ? narFlower : almondFlower)(f, o, x, b.detail), [side * span(0.3, 1.05), span(-0.8, 0.35), 1], b.kind === 'nar' ? KIND.calyx : KIND.bark);
    }
    for (const t of b.buds ?? []) hang(t, R() < 0.5 ? -1 : 1, 0.05, b.size * 0.62, bud, [span(-0.5, 0.5), -1, 0.4], KIND.calyx);
    for (const t of b.fruit ?? []) hang(t, 0.4, 0.06, 0.17, fruit, [span(-0.2, 0.2), -1, 0.15], KIND.bark);
    for (let i = 0; i < b.leaves; i++) {
      const t = 0.12 + 0.88 * ((i + R() * 0.8) / b.leaves), p = bezier(b.path, t), flex = flexAt(t);
      const a = i * 2.4 + R();
      const obj = g.object(p, R() * 6.28, ph, 1.5, 0, flex);
      leaf(p, [Math.cos(a), -0.55, i % 3 ? -0.1 - Math.abs(Math.sin(a)) * 0.4 : 0.45], span(0.17, 0.31) * (b.kind === 'nar' ? 1 : 0.85), obj, flex);
    }
  };

  /** Flowers spread along a branch, left and right in turn. */
  const along = (n: number, from: number, reach: number): [number, number, number][] =>
    Array.from({ length: n }, (_, i) => [from + (1 - from) * ((i + span(0, 0.5)) / Math.max(n - 0.5, 1)), i % 2 ? 1 : -1, reach * span(0.7, 1.4)]);

  const hangAll = () => {
    // Against the pane.
    bough({ kind: 'nar', size: 0.215, detail: 16, thick: 0.02, leaves: 30, path: [[-0.8, 1.35, -0.46], [-0.42, 1.04, -0.32], [-0.06, 0.64, -0.25], [-0.25, 0.0, -0.21]],
      flowers: [[0.34, 1, 0.1], [0.55, -1, 0.14], [0.72, 1, 0.13], [0.99, -0.5, 0.06]], buds: [0.47, 0.84] });
    bough({ kind: 'almond', size: 0.15, detail: 13, thick: 0.015, leaves: 16, path: [[0.95, 1.3, -0.5], [0.52, 1.04, -0.26], [0.24, 0.72, -0.13], [0.33, 0.18, -0.11]],
      flowers: along(8, 0.3, 0.085) });
    bough({ kind: 'nar', size: 0.19, detail: 15, thick: 0.016, leaves: 12, path: [[1.05, 0.72, -0.5], [0.66, 0.42, -0.34], [0.46, 0.06, -0.25], [0.2, -0.2, -0.2]],
      flowers: [[0.55, 1, 0.09], [0.98, -0.6, 0.06]], buds: [0.78] });
    bough({ kind: 'almond', size: 0.125, detail: 12, thick: 0.012, leaves: 13, path: [[-1.05, 0.4, -0.5], [-0.72, 0.1, -0.3], [-0.56, -0.16, -0.17], [-0.3, -0.36, -0.12]],
      flowers: along(5, 0.42, 0.07) });
    // Just behind: already soft.
    bough({ kind: 'nar', size: 0.21, detail: 8, thick: 0.02, leaves: 26, path: [[0.25, 1.7, -0.9], [0.1, 1.2, -0.72], [0.22, 0.7, -0.6], [0.04, 0.1, -0.52]], flowers: along(5, 0.36, 0.13), fruit: [0.74] });
    bough({ kind: 'almond', size: 0.16, detail: 7, thick: 0.017, leaves: 12, path: [[-1.0, 1.7, -0.95], [-0.62, 1.2, -0.8], [-0.4, 0.7, -0.68], [-0.52, 0.1, -0.6]], flowers: along(8, 0.32, 0.12) });
    bough({ kind: 'almond', size: 0.15, detail: 7, thick: 0.015, leaves: 10, path: [[1.2, 1.3, -0.85], [0.7, 0.95, -0.72], [0.52, 0.4, -0.62], [0.62, -0.25, -0.55]], flowers: along(7, 0.3, 0.12) });
    // Far away: only colour is left.
    bough({ kind: 'nar', size: 0.27, detail: 6, thick: 0.026, leaves: 30, path: [[1.5, 1.9, -2], [0.9, 1.3, -1.8], [0.55, 0.6, -1.55], [0.7, -0.35, -1.35]], flowers: along(6, 0.35, 0.18), fruit: [0.66] });
    bough({ kind: 'almond', size: 0.22, detail: 6, thick: 0.022, leaves: 26, path: [[-0.3, 2.1, -2.2], [0.0, 1.5, -2], [-0.2, 0.8, -1.8], [0.06, -0.2, -1.6]], flowers: along(9, 0.34, 0.2) });
    bough({ kind: 'nar', size: 0.25, detail: 6, thick: 0.024, leaves: 34, path: [[-1.5, 1.6, -1.8], [-0.95, 1.1, -1.6], [-0.62, 0.4, -1.45], [-0.66, -0.5, -1.3]], flowers: along(5, 0.35, 0.18) });

  };
  hangAll();
  const parts = wide ? 3 : 1, reach = wide ? 1.75 : 0.55;
  if (wide) for (const side of [-1, 1]) { aside = side * 1.22; flip = -1; hangAll(); }

  for (let i = 0; i < 16 * parts; i++) {
    const z = i < 2 * parts ? -span(0.05, 0.12) : -span(0.4, 1.5);
    const obj = g.object([span(-reach, reach) * (1 - z * 0.4), i / (16 * parts) + R() * 0.03, z], R() * 6.28, R() * 6.28, 1, 1, 0);
    const s = petal({ len: 1, wid: 0.55, open: [1, 1.9], cup: 0.5, ruffle: 0.05, round: 0.2, notch: 0.05, seed: R() * 20 }, 0, -0.5, 0);
    g.sheet(8, 8, s, facing([0, 0, 0], [0, 1, 0], 0, span(0.05, 0.085)), i % 3 ? KIND.loose : KIND.almond, R(), obj, 0);
  }
  for (let i = 0; i < 26 * parts; i++) {
    const z = -span(0.12, 1.7);
    const obj = g.object([span(-reach, reach) * (1 - z * 0.35), span(-0.75, 0.8), z], R() * 6.28, R() * 6.28, 1, 2, 0);
    g.turned(7, 5, (v) => [Math.sin(v * Math.PI), -Math.cos(v * Math.PI)], facing([0, 0, 0], [0, 1, 0], 0, span(0.019, 0.027)), KIND.light, R(), obj, 0);
  }

  return { vertices: new Float32Array(g.verts), indices: new Uint32Array(g.index), objects: new Float32Array(g.objects) };
}
