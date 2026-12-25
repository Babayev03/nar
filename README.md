# Nar

A small garden behind a pane of glass, for your phone. Pomegranate and almond branches move in the wind, and the light changes from dawn to noon, rain and moon. *Nar* is the Azerbaijani word for pomegranate.

**[Try it in your browser](https://babayev03.github.io/nar/)** (needs WebGPU; move the mouse to wipe the glass, use the arrow keys to change the light)

![The four lights: dawn, noon, rain and moon](docs/lights.jpg)

There are no images and no 3D model files in the garden. Every petal, leaf and branch is grown in code, and shaders draw it live, at 60 frames per second on an iPhone 14 Pro.

## What it does

- **Tap the button** to go to the next light. Its icon turns into the one that comes after: sun, rain drop, moon, sunrise.
- **Swipe over the words** to go forward or back.
- **Wipe the glass** with a finger to clear the fog. It comes back after a while.
- **Feel it.** Each light has its own short rhythm of four ticks.

## Run it

It needs a development build, because Expo Go does not include WebGPU.

```bash
npm install
npx expo run:ios --device
npm run web                  # in a browser with WebGPU
```

Tested on an iPhone 14 Pro, in Safari and in Chromium. Android has not been tested yet; reports are welcome.

## How it works

Built with [Expo](https://expo.dev), [react-native-webgpu](https://github.com/wcandillon/react-native-webgpu) and [Reanimated](https://github.com/software-mansion/react-native-reanimated). The glass is the plane `z = 0`, and everything hangs behind it.

1. **The garden grows once**, as a single mesh, when the app opens ([`garden.ts`](src/engine/garden.ts)).
2. **Wind moves it** in the vertex shader. A petal that would go through the glass lies flat against it.
3. **Light and shadow.** Thin petals let the sun shine through them.
4. **Blur by distance.** What touches the glass is sharp, and the rest melts away. Each pixel collects only the neighbours whose own blur is wide enough to reach it, so near petals keep clean edges.
5. **The pane** adds fine vertical ribs, fog, wiped places and rain drops ([`shaders.ts`](src/engine/shaders.ts)).

The four lights, the wind and the fog are plain TypeScript in [`sim.ts`](src/engine/sim.ts). To make your own light, change the numbers in `MOODS`.

## Tools

These run on a computer, without a phone:

```bash
node tools/shoot.ts shots --pages 0,1,2,3 --t 6    # pictures of the four lights
node tools/flash.ts --page 0 --change 1@10         # finds places that jump in a single frame
node tools/icon.ts icon.png --page 3 --t 14        # cuts the app icon out of the garden
```

## Thanks

The idea of a garden seen through textured glass came from [Window Bloom](https://tesseraui.in/components/window-bloom) by TesseraUI. Nar is a separate work: its code, flowers, lights and words are its own.

## Licence

MIT. The font is [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) (SIL Open Font License).
