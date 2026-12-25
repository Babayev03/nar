import { useEffect, useRef } from 'react';
import { PixelRatio, Platform, StyleSheet } from 'react-native';
import { Canvas, requestAnimationFrame as nextFrame, type CanvasRef } from 'react-native-webgpu';
import { createRenderer } from './engine/renderer.ts';
import type { Sim } from './engine/sim.ts';

// Pixels per point. An iPhone 14 Pro holds 60 fps at the first one: starting sharper made the opening stutter.
// Slower phones slide down the list.
const SHARPNESS = { phone: [1.9, 1.6, 1.3], wide: [1.5, 1.2, 1, 0.8] };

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
      const renderer = await createRenderer(device, format, wide);
      const ctx = canvas.current?.getContext('webgpu');
      if (!alive || !ctx) { renderer.destroy(); return; }
      ctx.configure({ device, format, alphaMode: 'opaque' });
      const el = ctx.canvas as unknown as { width: number; height: number };
      stop = () => renderer.destroy();

      let level = 0, last = 0, spent = 0, count = 0, drawn = 0, slow = 0;
      const frame = (now: number) => {
        if (!alive) return;
        if (now - last < 12) { nextFrame(frame); return; }
        const dt = last ? (now - last) / 1000 : 1 / 60;
        last = now;
        if (drawn > 60 && dt < 0.2) { spent += dt; count++; }
        if (count === 40) {
          // A new sharpness is visible as a small jump, so one hiccup is not enough: it must stay slow.
          slow = spent / count > 0.0172 ? slow + 1 : 0;
          if (slow === 4 && level < levels.length - 1) { level++; slow = 0; }
          tell.current?.(`${(count / spent).toFixed(1)} fps · ${levels[level]}`);
          spent = 0; count = 0;
        }
        const { w, h } = box.current, dpr = Math.min(PixelRatio.get(), levels[level]);
        const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
        if (el.width !== pw || el.height !== ph) { el.width = pw; el.height = ph; }
        sim.step(dt, w / h);
        renderer.frame(sim, ctx.getCurrentTexture().createView(), pw, ph);
        if (Platform.OS !== 'web') ctx.present();
        if (++drawn === 2) onReady();
        nextFrame(frame);
      };
      nextFrame(frame);
    })().catch((e) => onError(String(e?.message ?? e)));
    return () => { alive = false; stop(); };
  }, [sim, wide]);

  return <Canvas ref={canvas} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}
