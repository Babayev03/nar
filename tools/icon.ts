/**
 * Cuts the app icon out of the garden: one flower behind the glass, without the fog.
 *   node tools/icon.ts out.png --page 0 --t 9 --at -0.3,0.03 --span 0.5
 */
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { create, globals } from 'webgpu';
import { createRenderer } from '../src/engine/renderer.ts';
import { Sim } from '../src/engine/sim.ts';

Object.assign(globalThis, globals);
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const side = Number(opt('side', '1024')), span = Number(opt('span', '0.5'));
const [x, y] = opt('at', '-0.3,0.03').split(',').map(Number);
const h = Math.round((side * 2) / span), aspect = 0.62, w = Math.round(h * aspect);
const HAZE = 39, RAIN = 43; // places in the uniforms: fog on the pane, rain

const gpu = create([]);
const adapter = (await gpu.requestAdapter())!;
const device = await adapter.requestDevice({ requiredLimits: { maxBufferSize: adapter.limits.maxBufferSize } });
let failed = false;
device.addEventListener('uncapturederror', (e: any) => { failed = true; console.error(e.error.message.slice(0, 1500)); });
const renderer = await createRenderer(device, 'rgba8unorm');
const sim = new Sim();
sim.show(Number(opt('page', '0')), true);
while (sim.time < Number(opt('t', '9'))) sim.step(1 / 60, w / h);
sim.uniforms[HAZE] = 0; sim.uniforms[RAIN] = 0;

const target = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 16 | 1 });
renderer.frame(sim, target.createView(), w, h);
const row = Math.ceil((side * 4) / 256) * 256, buf = device.createBuffer({ size: row * side, usage: 1 | 8 });
const enc = device.createCommandEncoder();
const left = Math.round(((x / (w / h) + 1) / 2) * w - side / 2), top = Math.round(((1 - y) / 2) * h - side / 2);
enc.copyTextureToBuffer({ texture: target, origin: [left, top] }, { buffer: buf, bytesPerRow: row }, [side, side]);
device.queue.submit([enc.finish()]);
await buf.mapAsync(1);
const src = new Uint8Array(buf.getMappedRange()), png = new PNG({ width: side, height: side });
for (let j = 0; j < side; j++) png.data.set(src.subarray(j * row, j * row + side * 4), j * side * 4);
writeFileSync(argv[0], PNG.sync.write(png, { colorType: 2 })); // no transparency: the App Store refuses it
console.log(failed ? 'FAILED' : 'ok', argv[0]);
process.exit(failed ? 1 : 0);
