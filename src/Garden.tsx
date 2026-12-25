import { useEffect, useRef } from 'react';
import { PixelRatio, Platform, StyleSheet } from 'react-native';
import { Canvas, requestAnimationFrame as nextFrame, type CanvasRef } from 'react-native-webgpu';
import { createRenderer } from './engine/renderer.ts';
import type { Sim } from './engine/sim.ts';

// Pixels per point. An iPhone 14 Pro holds 60 fps at the first one: starting sharper made the opening stutter.
// Slower phones slide down the list.
const SHARPNESS = { phone: [1.9, 1.6, 1.3], wide: [2, 1.6, 1.3, 1, 0.8] };
const WEB = Platform.OS === 'web';
const HEAVY = 0.12; // the part of the frames a browser may miss because the graphics chip is still busy
const AHEAD = 2; // frames a browser may have in work
const REST = 60; // frames after a pause that are not judged: the graphics chip has to wake up first

type Props = { sim: Sim; wide: boolean; size: { w: number; h: number }; onReady: () => void; onError: (message: string) => void; onSpeed?: (text: string) => void };

export function Garden({ sim, wide, size, onReady, onError, onSpeed }: Props) {
  const canvas = useRef<CanvasRef>(null);
  const box = useRef(size);
  box.current = size;
  const tell = useRef(onSpeed);
  tell.current = onSpeed;

  useEffect(() => {
    const levels = wide ? SHARPNESS.wide : SHARPNESS.phone;
    let alive = true;
    let stop = () => {};
    (async () => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error(Platform.OS === 'web' ? 'This garden needs WebGPU. Please open it in a newer browser.' : 'This device has no WebGPU support.');
      const device = await adapter.requestDevice();
      device.addEventListener('uncapturederror', (e) => console.error('[gpu]', e.error.message));
      const format = navigator.gpu.getPreferredCanvasFormat();
      const renderer = await createRenderer(device, format, wide, WEB ? 1 : 4);
      const ctx = canvas.current?.getContext('webgpu');
      if (!alive || !ctx) { renderer.destroy(); return; }
      ctx.configure({ device, format, alphaMode: 'opaque' });
      const el = ctx.canvas as unknown as { width: number; height: number };
      stop = () => renderer.destroy();

      const pixels = (level: number) => {
        const { w, h } = box.current, dpr = Math.min(PixelRatio.get(), levels[level]);
        return [Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr))];
      };
      let level = 0, last = 0, spent = 0, count = 0, drawn = 0, slow = 0, rest = WEB ? 5 : REST;
      let open = false, waiting = 0, missed = 0, before = 1, fixed = false;

      const judge = (dt: number) => {
        if (dt > 0.2) { rest = REST; spent = count = slow = missed = 0; return; }
        if (rest > 0) { rest--; missed = 0; return; }
        spent += dt; count++;
        if (count < (open ? 40 : 20)) return;
        const miss = missed / (missed + count);
        const heavy = WEB ? miss > HEAVY : spent / count > 0.0172;
        const lower = heavy && !fixed && level < levels.length - 1;
        // Fewer pixels do not help when something else slows the browser down. Then the sharp picture comes back.
        if (WEB && heavy && level > 0 && miss > before * 0.85 && !fixed) { level--; fixed = true; }
        else if (!open) {
          // A browser finds its sharpness behind the opening screen.
          if (lower) { level++; before = miss; }
        } else {
          // A new sharpness is visible as a small jump, so one hiccup is not enough: it must stay slow.
          // Unless it is really slow: then waiting is worse than the jump.
          slow = heavy ? slow + (spent / count > 0.03 ? 4 : 1) : 0;
          if (slow >= 4 && lower) { level++; slow = 0; before = miss; }
          tell.current?.(`${(count / spent).toFixed(1)} fps · ${levels[level]}${WEB ? ` · ${Math.round(miss * 100)}% missed` : ''}`);
        }
        if (!open && !(lower && !fixed)) { open = true; onReady(); }
        spent = count = missed = 0;
      };

      const frame = (now: number) => {
        if (!alive) return;
        if (now - last < 12) { nextFrame(frame); return; }
        // Browsers let unfinished frames pile up, and then everything arrives late and unevenly.
        if (waiting >= AHEAD) { missed++; nextFrame(frame); return; }
        const dt = last ? (now - last) / 1000 : 1 / 60;
        last = now;
        judge(dt);
        const { w, h } = box.current, [pw, ph] = pixels(level);
        if (el.width !== pw || el.height !== ph) { el.width = pw; el.height = ph; }
        sim.step(dt, w / h);
        renderer.frame(sim, ctx.getCurrentTexture().createView(), pw, ph);
        if (WEB) {
          waiting++;
          device.queue.onSubmittedWorkDone().then(() => { waiting--; });
        } else ctx.present();
        if (++drawn === 2 && !WEB) { open = true; onReady(); }
        nextFrame(frame);
      };
      nextFrame(frame);
    })().catch((e) => onError(String(e?.message ?? e)));
    return () => { alive = false; stop(); };
  }, [sim, wide]);

  return <Canvas ref={canvas} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}
