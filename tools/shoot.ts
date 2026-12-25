/**
 * Draws the garden without a phone and saves pictures.
 *   node tools/shoot.ts shots --pages 0,1,2,3 --t 6 --size 590x1278 --wipe
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { create, globals } from 'webgpu';
import { createRenderer } from '../src/engine/renderer.ts';
import { Sim } from '../src/engine/sim.ts';

Object.assign(globalThis, globals);
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const [w, h] = opt('size', '590x1278').split('x').map(Number);
const dir = argv[0], times = opt('t', '6').split(',').map(Number);
mkdirSync(dir, { recursive: true });

const gpu = create([]);
const device = await (await gpu.requestAdapter())!.requestDevice();
let failed = false;
device.addEventListener('uncapturederror', (e: any) => { failed = true; console.error(e.error.message.slice(0, 2500)); });
const renderer = await createRenderer(device, 'rgba8unorm', w / h > 0.8, argv.includes('--browser') ? 1 : 4);
console.log('triangles', renderer.triangles);

const target = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 16 | 1 });
const row = Math.ceil((w * 4) / 256) * 256;
const buf = device.createBuffer({ size: row * h, usage: 1 | 8 });

for (const page of opt('pages', '0,1,2,3').split(',').map(Number)) {
  const sim = new Sim(w / h > 0.8);
  sim.show(page, true);
  for (const until of times) {
    while (sim.time < until) {
      sim.step(1 / 60, w / h);
      if (argv.includes('--wipe') && until - sim.time < 1.5) {
        const k = 1 - (until - sim.time) / 1.5, at = (q: number) => [0.2 + 0.6 * q, 0.62 + 0.09 * Math.sin(q * 14)];
        const [a, b] = at(k), [c, d] = at(Math.min(k + 0.012, 1));
        sim.wipe(a, b, c, d, w / h);
      }
    }
    const t0 = performance.now();
    renderer.frame(sim, target.createView(), w, h);
    await device.queue.onSubmittedWorkDone();
    const ms = performance.now() - t0;
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: target }, { buffer: buf, bytesPerRow: row }, [w, h]);
    device.queue.submit([enc.finish()]);
    await buf.mapAsync(1);
    const src = new Uint8Array(buf.getMappedRange()), png = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) png.data.set(src.subarray(y * row, y * row + w * 4), y * w * 4);
    buf.unmap();
    writeFileSync(`${dir}/p${page}-t${until}.png`, PNG.sync.write(png, { deflateLevel: 3 }));
    console.log(`page ${page} t ${until}: ${ms.toFixed(1)} ms`);
  }
}
console.log(failed ? 'FAILED' : 'ok');
process.exit(failed ? 1 : 0);
