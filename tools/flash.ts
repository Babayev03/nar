/**
 * Looks for sudden jumps of light: plays the garden at 60 fps and lists the places that change in a single frame.
 *   node tools/flash.ts --page 0 --from 2 --to 32 [--change 1@10] [--save dir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { create, globals } from 'webgpu';
import { createRenderer } from '../src/engine/renderer.ts';
import { Sim } from '../src/engine/sim.ts';

Object.assign(globalThis, globals);
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const w = 640, h = 1387, T = 32, cols = w / T, rows = Math.floor(h / T);
const gpu = create([]);
(globalThis as any).keep = gpu; // without this it is cleaned up in the middle of a long run
const device = await (await gpu.requestAdapter())!.requestDevice();
device.addEventListener('uncapturederror', (e: any) => { console.error(e.error.message.slice(0, 800)); process.exit(1); });
const renderer = await createRenderer(device, 'rgba8unorm');
const target = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 16 | 1 }), view = target.createView();
const row = Math.ceil((w * 4) / 256) * 256, buf = device.createBuffer({ size: row * h, usage: 1 | 8 });
const sim = new Sim();
sim.show(Number(opt('page', '0')), true);
const from = Number(opt('from', '2')), to = Number(opt('to', '32')), changes = opt('change', '').split(',').filter(Boolean).map((c) => c.split('@').map(Number));
while (sim.time < from) sim.step(1 / 60, w / h);

const kept: { t: number; px: Uint8Array; tiles: Float32Array }[] = [];
const jumps: { t: number; x: number; y: number; by: number }[] = [];
let worst = 0;
const save = (px: Uint8Array, name: string) => {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) png.data.set(px.subarray(y * row, y * row + w * 4), y * w * 4);
  mkdirSync(opt('save', ''), { recursive: true });
  writeFileSync(`${opt('save', '')}/${name}.png`, PNG.sync.write(png));
};
while (sim.time < to) {
  for (const [p, t] of changes) if (Math.abs(sim.time - t) < 1 / 120) sim.show(p);
  sim.step(1 / 60, w / h);
  renderer.frame(sim, view, w, h);
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: target }, { buffer: buf, bytesPerRow: row }, [w, h]);
  device.queue.submit([enc.finish()]);
  await buf.mapAsync(1);
  const px = new Uint8Array(buf.getMappedRange()).slice();
  buf.unmap();
  const tiles = new Float32Array(cols * rows * 3);
  for (let y = 0; y < rows * T; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) tiles[(Math.floor(y / T) * cols + Math.floor(x / T)) * 3 + c] += px[y * row + x * 4 + c] / (T * T);
  kept.push({ t: sim.time, px, tiles });
  if (kept.length > 4) kept.shift();
  // --look 16.6 saves that frame, the one before it, and the difference made 16 times stronger.
  for (const at of opt('look', '').split(',').filter(Boolean).map(Number)) if (Math.abs(sim.time - at) < 1 / 119 && kept.length > 1) {
    const [p, q] = kept.slice(-2).map((k) => k.px), diff = new Uint8Array(p.length);
    for (let i = 0; i < p.length; i++) diff[i] = i % 4 === 3 ? 255 : Math.min(255, Math.abs(q[i] - p[i]) * 16);
    save(p, `${at}-a`); save(q, `${at}-b`); save(diff, `${at}-d`);
  }
  if (kept.length < 4) continue;
  const [a, b, c, d] = kept.map((k) => k.tiles);
  // A jump is a step between b and c that neither the step before nor the step after shares.
  let most = 0;
  for (let i = 0; i < cols * rows; i++) {
    let by = 0;
    for (let k = i * 3; k < i * 3 + 3; k++) by = Math.max(by, Math.abs(c[k] - b[k]) - Math.max(Math.abs(b[k] - a[k]), Math.abs(d[k] - c[k])));
    most = Math.max(most, by);
    if (by > 2) jumps.push({ t: kept[2].t, x: (i % cols) / cols, y: Math.floor(i / cols) / rows, by });
  }
  if (most > worst) { worst = most; if (opt('save', '')) { save(kept[1].px, 'before'); save(kept[2].px, 'after'); } }
}
const times = new Map<string, { n: number; by: number; x: number; y: number }>();
for (const j of jumps) { const k = j.t.toFixed(2), m = times.get(k); if (!m) times.set(k, { n: 1, ...j }); else { m.n++; if (j.by > m.by) Object.assign(m, { by: j.by, x: j.x, y: j.y }); } }
console.log(`page ${opt('page', '0')} ${opt('change', '')}: worst ${worst.toFixed(1)} of 255, frames with jumps ${times.size}`);
for (const [t, m] of [...times].sort((a, b) => b[1].by - a[1].by).slice(0, 12)) console.log(`  t ${t}  ${m.by.toFixed(1)}  tiles ${m.n}  at ${m.x.toFixed(2)},${m.y.toFixed(2)}`);

process.exit(0);
