import { growGarden, VERTEX_FLOATS } from './garden.ts';
import { backdrop, copy, defocus, edges as smoothEdges, garden, pane, settle, shadow, shrink, widen } from './shaders.ts';
import { FOG_H, fogWidth, UNIFORM_FLOATS, type Sim } from './sim.ts';

const HDR: GPUTextureFormat = 'rgba16float';
const DEPTH: GPUTextureFormat = 'depth32float';
const PLAIN: GPUTextureFormat = 'rgba8unorm';
const SOFT = 4;
const BIG = 2.5e6; // pixels. Above this the blur is made from a copy of half the size: it holds no fine detail, and reading the big picture is slow.

// Spelled out because GPUShaderStage and friends are not global on every platform.
const VERTEX = 1, FRAGMENT = 2;
const COPY_DST_TEX = 2, SAMPLED = 4, TARGET = 16;
const COPY_DST = 8, INDEX = 16, VERTICES = 32, UNIFORM = 64, STORAGE = 128;

interface Targets {
  size: string; all: GPUTexture[];
  msaa?: GPUTextureView; depth: GPUTextureView; scene: GPUTextureView; small?: GPUTextureView; copy?: GPUBindGroup; rough: GPUTextureView; blurred: GPUTextureView; soft: GPUTextureView[];
  defocus: GPUBindGroup; settle: GPUBindGroup; down: GPUBindGroup[]; up: GPUBindGroup[]; pane: GPUBindGroup; plain?: GPUTextureView; edges?: GPUBindGroup;
}

/** With 4 samples the chip smooths the edges while it draws, with 1 an extra step does it afterwards. */
export async function createRenderer(device: GPUDevice, format: GPUTextureFormat, wide = false, samples: 1 | 4 = 4) {
  const mesh = growGarden(7, wide), SHADOW = wide ? 2048 : 1024, FOG_W = fogWidth(wide);
  const filled = (data: Float32Array | Uint32Array, usage: number) => {
    const b = device.createBuffer({ size: data.byteLength, usage: usage | COPY_DST });
    device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer>);
    return b;
  };
  const vertices = filled(mesh.vertices, VERTICES), indices = filled(mesh.indices, INDEX), objects = filled(mesh.objects, STORAGE);
  const uniform = device.createBuffer({ size: UNIFORM_FLOATS * 4, usage: UNIFORM | COPY_DST });
  const samp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const cmp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', compare: 'less' });
  const shade = device.createTexture({ size: [SHADOW, SHADOW], format: DEPTH, usage: TARGET | SAMPLED }).createView();
  const wiped = device.createTexture({ size: [FOG_W, FOG_H], format: 'r8unorm', usage: SAMPLED | COPY_DST_TEX });

  const uni: GPUBindGroupLayoutEntry = { binding: 0, visibility: VERTEX | FRAGMENT, buffer: {} };
  const obj: GPUBindGroupLayoutEntry = { binding: 1, visibility: VERTEX, buffer: { type: 'read-only-storage' } };
  const smp: GPUBindGroupLayoutEntry = { binding: 1, visibility: FRAGMENT, sampler: {} };
  const tex = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: FRAGMENT, texture: {} });
  const group = (...entries: GPUBindGroupLayoutEntry[]) => device.createBindGroupLayout({ entries });
  const L = {
    shadow: group(uni, obj),
    garden: group(uni, obj, { binding: 2, visibility: FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 3, visibility: FRAGMENT, sampler: { type: 'comparison' } }),
    backdrop: group(uni),
    post: group(uni, smp, tex(2)),
    pane: group(uni, smp, tex(2), tex(3), tex(4), tex(5)),
  };
  const bind = (layout: GPUBindGroupLayout, ...r: GPUBindingResource[]) =>
    device.createBindGroup({ layout, entries: r.map((resource, binding) => ({ binding, resource })) });
  const U = { buffer: uniform };

  const layoutOf = (l: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [l] });
  const buffers: GPUVertexBufferLayout[] = [{
    arrayStride: VERTEX_FLOATS * 4,
    attributes: ([[0, 'float32x3'], [3, 'float32x3'], [6, 'float32x2'], [8, 'float32'], [9, 'float32'], [10, 'float32']] as const)
      .map(([at, f], shaderLocation) => ({ offset: at * 4, format: f, shaderLocation })),
  }];
  const screen = (code: string, layout: GPUBindGroupLayout, target: GPUTextureFormat, blend?: GPUBlendState) => {
    const module = device.createShaderModule({ code });
    return device.createRenderPipelineAsync({ layout: layoutOf(layout), vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: target, blend }] } });
  };
  const mix: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const mShadow = device.createShaderModule({ code: shadow }), mGarden = device.createShaderModule({ code: garden }), mBack = device.createShaderModule({ code: backdrop });

  const [shadowP, gardenP, backP, defocusP, settleP, shrinkP, widenP, paneP, edgesP, copyP] = await Promise.all([
    device.createRenderPipelineAsync({ layout: layoutOf(L.shadow), vertex: { module: mShadow, entryPoint: 'vs', buffers }, depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 } }),
    device.createRenderPipelineAsync({
      layout: layoutOf(L.garden), vertex: { module: mGarden, entryPoint: 'vs', buffers }, fragment: { module: mGarden, entryPoint: 'fs', targets: [{ format: HDR }] },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: samples },
    }),
    device.createRenderPipelineAsync({
      layout: layoutOf(L.backdrop), vertex: { module: mBack, entryPoint: 'vs' }, fragment: { module: mBack, entryPoint: 'fs', targets: [{ format: HDR }] },
      depthStencil: { format: DEPTH, depthWriteEnabled: false, depthCompare: 'less-equal' }, multisample: { count: samples },
    }),
    screen(defocus, L.post, HDR), screen(settle, L.post, HDR), screen(shrink, L.post, HDR), screen(widen, L.post, HDR, mix), screen(pane, L.pane, samples > 1 ? format : PLAIN), samples > 1 ? undefined : screen(smoothEdges, L.post, format), screen(copy, L.post, HDR),
  ]);

  const gShadow = bind(L.shadow, U, { buffer: objects });
  const gGarden = bind(L.garden, U, { buffer: objects }, shade, cmp);
  const gBack = bind(L.backdrop, U);

  let t: Targets | undefined;
  const targets = (w: number, h: number): Targets => {
    const size = `${w}x${h}`;
    if (t?.size === size) return t;
    t?.all.forEach((x) => x.destroy());
    const all: GPUTexture[] = [];
    const make = (part: number, fmt = HDR, sampleCount = 1) => {
      const x = device.createTexture({ size: [Math.max(1, Math.ceil(w / part)), Math.max(1, Math.ceil(h / part))], format: fmt, sampleCount, usage: sampleCount > 1 ? TARGET : TARGET | SAMPLED });
      all.push(x);
      return x.createView();
    };
    const half = w * h > BIG ? 2 : 1, scene = make(1), small = half > 1 ? make(2) : undefined;
    const rough = make(2 * half), blurred = make(2 * half), soft = Array.from({ length: SOFT }, (_, i) => make(4 * half * 2 ** i)), plain = samples > 1 ? undefined : make(1, PLAIN);
    t = {
      size, all, msaa: samples > 1 ? make(1, HDR, samples) : undefined, depth: make(1, DEPTH, samples), scene, small, copy: small && bind(L.post, U, samp, scene), rough, blurred, soft,
      defocus: bind(L.post, U, samp, small ?? scene), settle: bind(L.post, U, samp, rough),
      down: soft.map((_, i) => bind(L.post, U, samp, i ? soft[i - 1] : blurred)),
      up: soft.slice(1).map((s) => bind(L.post, U, samp, s)),
      pane: bind(L.pane, U, samp, scene, blurred, soft[0], wiped.createView()), plain, edges: plain && bind(L.post, U, samp, plain),
    };
    return t;
  };

  return {
    triangles: mesh.indices.length / 3,
    frame(sim: Sim, target: GPUTextureView, w: number, h: number) {
      const r = targets(w, h);
      sim.uniforms[0] = w; sim.uniforms[1] = h;
      device.queue.writeBuffer(uniform, 0, sim.uniforms as Float32Array<ArrayBuffer>);
      device.queue.writeTexture({ texture: wiped }, sim.wiped as Uint8Array<ArrayBuffer>, { bytesPerRow: FOG_W }, [FOG_W, FOG_H]);

      const enc = device.createCommandEncoder();
      const plants = (p: GPURenderPassEncoder, pipe: GPURenderPipeline, g: GPUBindGroup) => {
        p.setPipeline(pipe); p.setBindGroup(0, g); p.setVertexBuffer(0, vertices); p.setIndexBuffer(indices, 'uint32'); p.drawIndexed(mesh.indices.length);
      };
      const cover = (view: GPUTextureView, pipe: GPURenderPipeline, g: GPUBindGroup, loadOp: GPULoadOp = 'clear') => {
        const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp, storeOp: 'store' }] });
        p.setPipeline(pipe); p.setBindGroup(0, g); p.draw(3); p.end();
      };

      const s = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shade, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      plants(s, shadowP, gShadow);
      s.end();

      const p = enc.beginRenderPass({
        colorAttachments: [r.msaa ? { view: r.msaa, resolveTarget: r.scene, loadOp: 'clear', storeOp: 'discard' } : { view: r.scene, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: r.depth, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      });
      plants(p, gardenP, gGarden);
      p.setPipeline(backP); p.setBindGroup(0, gBack); p.draw(3);
      p.end();

      if (r.small && r.copy) cover(r.small, copyP, r.copy);
      cover(r.rough, defocusP, r.defocus);
      cover(r.blurred, settleP, r.settle);
      r.soft.forEach((v, i) => cover(v, shrinkP, r.down[i]));
      for (let i = SOFT - 2; i >= 0; i--) cover(r.soft[i], widenP, r.up[i], 'load');
      cover(r.plain ?? target, paneP, r.pane);
      if (edgesP && r.edges) cover(target, edgesP, r.edges);
      device.queue.submit([enc.finish()]);
    },
    destroy() { t?.all.forEach((x) => x.destroy()); device.destroy(); },
  };
}
