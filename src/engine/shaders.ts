const common = /* wgsl */ `
struct U {
  size: vec4f,    // width, height, aspect, time
  eye: vec4f,     // x, y, distance from the pane, wind time
  wind: vec4f,    // strength, lean
  lightX: vec4f,  // direction, half size of the shadow map
  lightY: vec4f,
  sun: vec4f, sunCol: vec4f, sky: vec4f, ground: vec4f, haze: vec4f,
  top: vec4f, mid: vec4f, low: vec4f, glow: vec4f, glowCol: vec4f,
}
@group(0) @binding(0) var<uniform> u: U;

const FAR = 4.0;
const PHONE = 0.4615; // the aspect everything was drawn for
fn hash(p: vec2f) -> f32 { let q = fract(p * vec2f(0.1031, 0.1130)); let r = q + dot(q, q.yx + 33.33); return fract((r.x + r.y) * r.x * 7.31); }
fn hash2(p: vec2f) -> vec2f { return vec2f(hash(p), hash(p + 71.7)); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1, 0)), w.x), mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1, 1)), w.x), w.y);
}
fn fbm(p: vec2f) -> f32 { return noise(p) * 0.55 + noise(p * 2.03 + 7.1) * 0.29 + noise(p * 4.1 + 3.7) * 0.16; }
/** Blur radius, as a part of the screen height, for something this far behind the pane. */
fn blurOf(d: f32) -> f32 { let x = max(d - 0.028, 0.0); return 0.026 * (1.0 - exp(-4.2 * x)) + 0.02 * (1.0 - exp(-0.9 * x)); }
`;

const full = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 1.0, 1.0);
}
`;

const plant = /* wgsl */ `
struct Obj { pivot: vec3f, phase: f32, branch: f32, swing: f32, mode: f32, flex: f32 }
@group(0) @binding(1) var<storage, read> objects: array<Obj>;
struct In { @location(0) pos: vec3f, @location(1) nor: vec3f, @location(2) uv: vec2f, @location(3) kind: f32, @location(4) flex: f32, @location(5) obj: f32 }
struct Posed { p: vec3f, n: vec3f }

fn turn(v: vec3f, axis: vec3f, a: f32) -> vec3f { return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a)); }

fn pose(in: In) -> Posed {
  let o = objects[u32(in.obj + 0.5)];
  let t = u.eye.w; let time = u.size.w;
  var p = in.pos; var n = in.nor;
  if (o.mode < 0.5) {
    let gust = 0.65 + 0.35 * sin(t * 0.37 + o.pivot.x * 1.5);
    let a = (sin(t * 2.3 + o.phase) * 0.085 + sin(t * 1.31 + o.phase * 2.0) * 0.05) * gust * u.wind.x * o.swing - u.wind.y * 0.5 * min(o.swing, 1.0);
    let b = sin(t * 1.77 + o.phase * 1.4) * 0.075 * gust * u.wind.x * o.swing;
    p = turn(turn(p - o.pivot, vec3f(0, 0, 1), a), vec3f(1, 0, 0), b) + o.pivot;
    n = turn(turn(n, vec3f(0, 0, 1), a), vec3f(1, 0, 0), b);
    let s = sin(t * 1.52 + o.branch) * 0.65 + sin(t * 0.83 + o.branch * 2.3) * 0.35;
    p += vec3f(s * 0.066 * gust, abs(s) * 0.008, cos(t * 0.93 + o.branch * 1.7) * 0.085) * in.flex * u.wind.x;
    p += vec3f(u.wind.y * 0.42, abs(u.wind.y) * 0.08, 0.0) * in.flex;
  } else if (o.mode < 1.5) {
    let fall = fract(time * 0.03 + o.pivot.y);
    let axis = normalize(vec3f(sin(o.phase), cos(o.phase * 1.7), sin(o.branch)));
    let a = time * 0.9 + o.phase + sin(time * 0.7 + o.branch);
    let wide = 1.0 - o.pivot.z * 0.35;
    let at = vec3f(o.pivot.x + sin(time * 0.8 + o.phase) * 0.12 + u.wind.y * 0.5, (1.25 - 2.6 * fall) * wide, o.pivot.z);
    p = turn(p, axis, a) + at; n = turn(n, axis, a);
  } else {
    p = p * u.mid.w + o.pivot + vec3f(sin(time * 0.41 + o.phase), sin(time * 0.33 + o.branch), sin(time * 0.29 + o.phase * 2.0) * 0.5) * 0.11 + vec3f(u.wind.y * 0.2, 0, 0);
  }
  // The pane stops everything: what would go through it lies flat against it.
  p.z = -log(1.0 + exp(-p.z * 38.0)) / 38.0;
  return Posed(p, n);
}
fn toLight(p: vec3f) -> vec3f {
  let q = p - vec3f(0.0, 0.35, -0.9);
  return vec3f(dot(q, u.lightX.xyz) / u.lightX.w, dot(q, u.lightY.xyz) / u.lightX.w, 0.5 - dot(q, u.sun.xyz) / 7.0);
}
`;

export const shadow = common + plant + /* wgsl */ `
@vertex fn vs(in: In) -> @builtin(position) vec4f { return vec4f(toLight(pose(in).p), 1.0); }
`;

export const garden = common + plant + /* wgsl */ `
@group(0) @binding(2) var shade: texture_depth_2d;
@group(0) @binding(3) var cmp: sampler_comparison;
struct V { @builtin(position) at: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) @interpolate(flat) kind: f32 }

@vertex fn vs(in: In) -> V {
  let q = pose(in); let w = (u.eye.z - q.p.z) / u.eye.z;
  let xy = u.eye.xy * (w - 1.0) + q.p.xy;
  return V(vec4f(xy.x / u.size.z, xy.y, clamp(-q.p.z / 6.0, 0.0, 1.0) * w, w), q.p, q.n, in.uv, in.kind);
}

fn lit(p: vec3f, n: vec3f) -> f32 {
  let l = toLight(p + n * 0.012); let uv = vec2f(l.x, -l.y) * 0.5 + 0.5; var s = 0.0;
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 2.39996; let o = vec2f(cos(a), sin(a)) * sqrt(f32(i) + 0.5) * 3.4 / 1024.0 * 1.75 / u.lightX.w;
    s += textureSampleCompareLevel(shade, cmp, uv + o, l.z - 0.004);
  }
  return s * 0.125;
}

@fragment fn fs(in: V, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let kind = floor(in.kind); let rnd = fract(in.kind); let uv = in.uv; let side = uv.x * 2.0 - 1.0;
  let d = -in.p.z;
  if (kind > 8.5) {
    let on = 0.35 + 0.65 * smoothstep(-0.2, 0.7, sin(u.size.w * (0.7 + rnd) + rnd * 40.0));
    return vec4f(vec3f(1.0, 0.7, 0.24) * 4.2 * on * u.mid.w, d);
  }
  let view = normalize(vec3f(u.eye.xy, u.eye.z) - in.p);
  var n = normalize(in.n); n = select(-n, n, dot(n, view) > 0.0);

  var c = vec3f(0.5); var thin = 0.0; var gloss = 0.1; var rough = 24.0;
  let veins = noise(vec2f(side * 15.0 + rnd * 30.0, uv.y * 2.4)) ;
  let fine = noise(vec2f(side * 42.0 + rnd * 9.0, uv.y * 5.0));
  if (kind < 0.5) {
    c = mix(vec3f(0.7, 0.016, 0.022), vec3f(0.94, 0.085, 0.06), rnd * 0.55 + uv.y * 0.45); c = mix(vec3f(0.42, 0.008, 0.02), c, smoothstep(0.0, 0.5, uv.y));
    c *= 0.9 + 0.12 * veins + 0.06 * fine; thin = 1.0; gloss = 0.05;
    n = normalize(n + vec3f(veins - 0.5, fine - 0.5, 0.0) * 0.16);
  } else if (kind < 1.5) {
    c = mix(vec3f(0.62, 0.03, 0.018), vec3f(0.9, 0.2, 0.04), rnd * 0.5 + 0.4 * uv.y); thin = 0.12; gloss = 0.5; rough = 48.0;
  } else if (kind < 2.5) {
    c = mix(vec3f(0.95, 0.55, 0.4), vec3f(1.0, 0.56, 0.05), step(0.3, rnd)); thin = 0.4;
  } else if (kind < 3.5) {
    c = mix(vec3f(0.98, 0.86, 0.88), vec3f(0.98, 0.7, 0.78), rnd * 0.55);
    c = mix(vec3f(0.8, 0.12, 0.3), c, smoothstep(0.0, 0.42, uv.y + (veins - 0.5) * 0.2)); c *= 0.9 + 0.14 * fine; thin = 0.8; gloss = 0.05;
  } else if (kind < 4.5) {
    c = vec3f(0.42, 0.05, 0.08); thin = 0.1;
  } else if (kind < 5.5) {
    let rib = smoothstep(0.1, 0.0, abs(side)); let cross = smoothstep(0.75, 1.0, sin((uv.y * 1.3 - abs(side) * 0.3) * 60.0));
    c = mix(vec3f(0.035, 0.15, 0.04), vec3f(0.12, 0.3, 0.05), rnd * 0.8); c = mix(c, vec3f(0.42, 0.1, 0.03), smoothstep(0.55, 1.0, uv.y) * step(0.6, rnd) * 0.8);
    c = mix(c, c * 1.7 + 0.03, max(rib, cross * 0.22)); thin = 0.75; gloss = 0.42; rough = 36.0;
  } else if (kind < 6.5) {
    c = mix(vec3f(0.12, 0.075, 0.055), vec3f(0.3, 0.22, 0.17), noise(vec2f(uv.x * 9.0, uv.y * 70.0)));
  } else if (kind < 7.5) {
    c = mix(vec3f(0.36, 0.012, 0.014), vec3f(0.88, 0.05, 0.022), smoothstep(0.0, 0.5, uv.y)); c *= 0.84 + 0.2 * veins; thin = 0.85;
  } else {
    c = mix(vec3f(0.72, 0.05, 0.03), vec3f(0.85, 0.42, 0.1), smoothstep(0.35, 0.8, noise(uv * vec2f(5.0, 3.0) + rnd * 9.0)));
    c *= 0.86 + 0.2 * noise(uv * vec2f(110.0, 60.0)); gloss = 0.3; rough = 30.0;
  }

  let L = u.sun.xyz; let dl = dot(n, L); let sh = lit(in.p, n);
  let front_ = max(dl * 0.8 + 0.2, 0.0) * sh;
  let through = max(-dl * 0.8 + 0.25, 0.0) * thin * u.sunCol.w * (0.35 + 0.65 * sh);
  let direct = u.sunCol.rgb * u.sun.w;
  let around = mix(u.ground.rgb, u.sky.rgb, n.y * 0.5 + 0.5) + u.haze.rgb * 0.22;
  let h = normalize(L + view); let edge = pow(1.0 - max(dot(n, view), 0.0), 4.0);
  var col = c * (direct * front_ + around * (0.55 + 0.45 * sh)) + c * sqrt(c) * direct * through * 0.95;
  col += direct * pow(max(dot(n, h), 0.0), rough) * gloss * sh * 0.8 + u.sky.rgb * edge * (0.12 + gloss * 0.5);
  col = mix(col, u.haze.rgb, 1.0 - exp(-u.sky.w * max(d - 0.05, 0.0)));
  return vec4f(col, d);
}
`;

export const backdrop = common + full + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = vec2f((at.x / u.size.x * 2.0 - 1.0) * u.size.z, 1.0 - at.y / u.size.y * 2.0) + u.eye.xy * 0.45;
  var c = mix(u.mid.rgb, u.top.rgb, smoothstep(-0.05, 1.0, p.y));
  let r = length(p - u.glow.xy);
  c += u.glowCol.rgb * u.glow.w * (smoothstep(u.glow.z * 0.42, u.glow.z * 0.36, r) * 1.3 + 0.55 * exp(-r * r / (u.glow.z * u.glow.z * 2.4)));
  for (var i = 0; i < 3; i++) {
    let f = f32(i); let ridge = 0.08 - f * 0.2 + (fbm(vec2f(p.x * (1.5 + f * 0.8) + f * 9.0, f)) - 0.5) * (0.62 - f * 0.1);
    c = mix(c, mix(u.mid.rgb, u.low.rgb, 0.3 + f * 0.33), smoothstep(0.0, 0.03, ridge - p.y));
  }
  let bush = fbm(p * 4.0 + 20.0);
  c = mix(c, u.low.rgb * (0.45 + bush * 1.1), smoothstep(-0.25, -0.75, p.y + (bush - 0.5) * 0.5));
  return vec4f(c, FAR);
}
`;

const post = /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
`;

export const copy = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f { return textureSampleLevel(src, smp, at.xy * 2.0 / vec2f(textureDimensions(src)), 0.0); }
`;

/** Each pixel gathers the neighbours whose own blur is wide enough to reach it, so near petals keep clean edges. */
export const defocus = common + full + post + /* wgsl */ `
const N = 56;
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(src)); let uv = at.xy * 2.0 / size;
  let mid = textureSampleLevel(src, smp, uv, 0.0); let own = blurOf(mid.a);
  let spin = fract(52.9829 * fract(dot(floor(at.xy), vec2f(0.06711, 0.00584)))) * 6.2832;
  var c = min(mid, vec4f(14.0)); var total = 1.0; let most = blurOf(FAR); let soft = most / sqrt(f32(N));
  for (var i = 0; i < N; i++) {
    let r = most * sqrt((f32(i) + 0.5) / f32(N)); let a = f32(i) * 2.39996 + spin;
    let at2 = uv + vec2f(cos(a) / u.size.z, sin(a)) * r;
    // Past the border the sampler repeats the last pixels: a bright petal touching the edge would flash.
    if (any(at2 < vec2f(0.0)) || any(at2 > vec2f(1.0))) { continue; }
    let s = textureSampleLevel(src, smp, at2, 0.0);
    var reach = blurOf(s.a); if (s.a > mid.a) { reach = min(reach, own * 1.8); }
    let k = smoothstep(r - soft, r + soft, reach);
    c += mix(c / total, min(s, vec4f(14.0)), k); total += 1.0;
  }
  return c / total;
}
`;

export const settle = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * px;
  let mid = textureSampleLevel(src, smp, uv, 0.0);
  let r = min(blurOf(mid.a) * 0.24 / px.y, 5.0); var c = mid * 0.2;
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 0.7854; c += textureSampleLevel(src, smp, uv + vec2f(cos(a), sin(a)) * px * r * select(1.0, 0.6, (i & 1) == 1), 0.0) * 0.1;
  }
  return c;
}
`;

export const shrink = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * 2.0 * px; var c = textureSampleLevel(src, smp, uv, 0.0) * 0.5;
  for (var i = 0; i < 4; i++) { c += textureSampleLevel(src, smp, uv + (vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0) * px, 0.0) * 0.125; }
  return c;
}
`;

export const widen = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * 0.5 * px; var c = textureSampleLevel(src, smp, uv, 0.0) * 0.2;
  for (var i = 0; i < 8; i++) { let a = f32(i) * 0.7854; c += textureSampleLevel(src, smp, uv + vec2f(cos(a), sin(a)) * px * 1.1, 0.0) * 0.1; }
  return vec4f(c.rgb, 0.62);
}
`;

export const pane = common + full + post + /* wgsl */ `
@group(0) @binding(3) var blurred: texture_2d<f32>;
@group(0) @binding(4) var wide: texture_2d<f32>;
@group(0) @binding(5) var wiped: texture_2d<f32>;
const RIBS = 84.0;

struct Water { n: vec2f, drop: f32, trail: f32 }
fn water(p: vec2f, t: f32) -> Water {
  var w = Water(vec2f(0), 0.0, 0.0);
  for (var k = 0; k < 2; k++) {
    let scale = 17.0 + f32(k) * 13.0; let g = p * scale + f32(k) * 31.0; let id = floor(g); let h = hash2(id + 3.0);
    let life = fract(t * (0.05 + 0.05 * h.x) + h.y * 7.0); let r = (0.1 + 0.26 * h.x * h.x) * smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.85, life) * step(0.42, hash(id + 9.0));
    let q = fract(g) - 0.5 - (h - 0.5) * 0.4; let l = length(q * vec2f(1.0, 0.86)); let m = smoothstep(r, r * 0.72, l) * step(0.02, r);
    if (m > w.drop) { w.n = q / max(r, 0.01); w.drop = m; }
  }
  let col = p.x * 7.0; let id = floor(col); let h = hash2(vec2f(id, 5.0));
  let t2 = t * (0.1 + 0.09 * h.x) + h.y * 9.0; let run = fract(t2); let lap = floor(t2);
  let head = 1.15 - 2.5 * (run + 0.016 * sin(run * 31.0) * (1.0 - run));
  let x = (fract(col) - 0.5 - (hash(vec2f(id, lap)) - 0.5) * 0.5 - sin(p.y * 9.0 + h.x * 20.0) * 0.06) / 7.0; let y = p.y - head;
  let r = 0.0125 + 0.006 * h.y; let q = vec2f(x, y * select(1.0, 0.6, y > 0.0)); let m = smoothstep(r, r * 0.75, length(q));
  if (m > 0.0) { w.n = q / r; w.drop = max(w.drop, m); }
  w.trail = smoothstep(r * 0.8, r * 0.3, abs(x)) * step(0.0, y) * smoothstep(0.75, 0.0, y);
  return w;
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let uv = at.xy / u.size.xy; let p = vec2f((uv.x * 2.0 - 1.0) * u.size.z, 1.0 - uv.y * 2.0); let rain = u.top.w;
  var w = Water(vec2f(0), 0.0, 0.0); if (rain > 0.01) { w = water(p, u.size.w); }
  let drop = w.drop * rain;
  let clean = max(textureSampleLevel(wiped, smp, uv, 0.0).r, w.trail * rain * 0.8);

  let across = u.size.z / PHONE; let side = p.x / across;
  let c = fract(uv.x * RIBS * across) * 2.0 - 1.0;
  let here = textureSampleLevel(blurred, smp, uv, 0.0); let d = min(here.a, 2.0);
  var off = vec2f(c * (0.0005 + 0.0045 * smoothstep(0.0, 0.5, d)) / across, 0.0) * (1.0 - 0.55 * clean);
  off = mix(off, -w.n * vec2f(0.1 / across, 0.05), drop);
  let q = clamp(uv + off, vec2f(0.001), vec2f(0.999));

  let near = textureSampleLevel(src, smp, mix(uv + off * 0.12, q, drop), 0.0); var far = textureSampleLevel(blurred, smp, q, 0.0);
  // A rib must not pull a near flower over its far surroundings: that leaves torn strips beside it.
  far = mix(here, far, max(smoothstep(0.35, 0.85, far.a / max(here.a, 0.02)), drop));
  let soft = textureSampleLevel(wide, smp, q, 0.0).rgb;
  // Counted in pixels of the blurred picture, which is smaller on big screens.
  let blur = blurOf(min(near.a, far.a + 0.05)) * 2.0 * f32(textureDimensions(blurred).y) * (1.0 - 0.6 * clean);
  var col = mix(near.rgb, far.rgb, smoothstep(1.0, 5.0, blur));

  let cloud = fbm(p * 3.2 + 4.0);
  var fog = u.haze.w * (0.1 + 0.95 * smoothstep(-0.12, -0.62, p.y + (cloud - 0.5) * 0.35) + 0.4 * smoothstep(0.3, 0.5, abs(side) + (cloud - 0.5) * 0.25));
  fog = clamp(fog * 1.35, 0.0, 0.9) * (1.0 - clean) * (1.0 - drop);
  col = mix(col, soft * 0.62 + u.haze.rgb * 0.38, fog);
  col = mix(col, soft, 0.1);

  let light = dot(soft, vec3f(0.3, 0.5, 0.2)); let lean = u.sun.x * 0.45;
  let shine = exp(-pow((c - lean - 0.25) * 6.0, 2.0)); let groove = pow(abs(c), 10.0);
  let grain = noise(at.xy * vec2f(0.55, 0.16));
  col *= 1.0 - groove * 0.075 * (1.0 - drop);
  col += (soft * 0.6 + u.sunCol.rgb * light * 0.4) * shine * (0.05 + 0.08 * grain) * (1.0 - drop);
  if (drop > 0.0) {
    let l = length(w.n); col *= 1.0 - drop * 0.35 * smoothstep(0.55, 1.0, l);
    col += drop * (light + 0.12) * 1.6 * smoothstep(0.34, 0.1, length(w.n - vec2f(-0.35, 0.42)));
  }

  // Low light falling across the pane from where the sun stands.
  let ray = p - vec2f(sign(u.sun.x) * (u.size.z + 0.29), 1.25); let angle = atan2(ray.x, -ray.y);
  let beam = smoothstep(0.35, 0.75, noise(vec2f(angle * 5.0 + u.size.w * 0.035, 2.0)) * 0.7 + noise(vec2f(angle * 13.0 - u.size.w * 0.05, 8.0)) * 0.3) * exp(-length(ray) * 0.75);
  // The beam changes sides with the sun, so it has to be dark at the moment the sun is in the middle.
  col += u.sunCol.rgb * u.sun.w * beam * 0.16 * smoothstep(0.02, 0.4, abs(u.sun.x)) * (1.0 - rain) * (0.4 + light);

  col *= u.ground.w * (1.0 - 0.2 * smoothstep(0.55, 1.35, length(vec2f(side, p.y) * vec2f(1.25, 0.95))));
  col = mix(vec3f(dot(col, vec3f(0.2126, 0.7152, 0.0722))), col, u.low.w);
  col = max(col, vec3f(0)); let peak = max(col.r, max(col.g, col.b));
  col = mix(col, vec3f(peak), 0.035 * smoothstep(0.7, 3.0, peak)) * 0.68;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0), vec3f(1));
  return vec4f(pow(col, vec3f(1.0 / 2.2)) + (hash(at.xy + fract(u.size.w) * 60.0) - 0.5) / 160.0, 1.0);
}
`;

/** Smooths the steps along edges in the finished picture (after FXAA by Timothy Lottes). For browsers: there, four samples for every pixel cost three times more. */
export const edges = common + full + post + /* wgsl */ `
fn bright(uv: vec2f) -> f32 { return dot(textureSampleLevel(src, smp, uv, 0.0).rgb, vec3f(0.299, 0.587, 0.114)); }
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * px; let mid = textureSampleLevel(src, smp, uv, 0.0); let m = dot(mid.rgb, vec3f(0.299, 0.587, 0.114));
  let n = bright(uv - vec2f(0.0, px.y)); let s = bright(uv + vec2f(0.0, px.y)); let w = bright(uv - vec2f(px.x, 0.0)); let e = bright(uv + vec2f(px.x, 0.0));
  let most = max(m, max(max(n, s), max(w, e))); let range = most - min(m, min(min(n, s), min(w, e)));
  if (range < max(0.028, most * 0.1)) { return mid; }
  let nw = bright(uv - px); let se = bright(uv + px); let ne = bright(uv + vec2f(px.x, -px.y)); let sw = bright(uv + vec2f(-px.x, px.y));
  let flat_ = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e) >= abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  let a = select(w, n, flat_); let b = select(e, s, flat_); let first = abs(a - m) >= abs(b - m);
  let over = select(vec2f(px.x, 0.0), vec2f(0.0, px.y), flat_) * select(1.0, -1.0, first); let along = select(vec2f(0.0, px.y), vec2f(px.x, 0.0), flat_);
  let border = (select(b, a, first) + m) * 0.5; let steep = max(abs(a - m), abs(b - m)) * 0.25;

  // Walk along the edge in both directions until it ends.
  let from_ = uv + over * 0.5; var back = 0.0; var ahead = 0.0; var db = 0.0; var da = 0.0; var stopB = false; var stopA = false; var step_ = 1.0;
  for (var i = 0; i < 9; i++) {
    if (!stopB) { back += step_; db = bright(from_ - along * back) - border; stopB = abs(db) >= steep; }
    if (!stopA) { ahead += step_; da = bright(from_ + along * ahead) - border; stopA = abs(da) >= steep; }
    if (stopA && stopB) { break; }
    if (i > 3) { step_ = f32(i - 2); }
  }
  let near = select(da, db, back < ahead); var shift = 0.0;
  if ((near < 0.0) != (m < border)) { shift = 0.5 - min(back, ahead) / (back + ahead); }
  let blur = clamp(abs((2.0 * (n + s + w + e) + nw + ne + sw + se) / 12.0 - m) / range, 0.0, 1.0); let soft = blur * blur * (3.0 - 2.0 * blur);
  return textureSampleLevel(src, smp, uv + over * max(shift, soft * soft * 0.6), 0.0);
}
`;
