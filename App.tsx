import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif/400Regular';
import { InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif/400Regular_Italic';
import { useFonts } from 'expo-font';
import { ImpactFeedbackStyle } from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Sim } from './src/engine/sim.ts';
import { Garden } from './src/Garden';
import { NextButton } from './src/NextButton';
import { Line, lineStyle, Word, type Feel } from './src/Word';

// gaps: ms between the letters, so every light has its own rhythm in the hand.
const PAGES: { word: string; line: string; ink: string; feel: Feel }[] = [
  { word: 'Dawn', line: 'The first light finds the branches.', ink: '#4a1526', feel: { style: ImpactFeedbackStyle.Soft, gaps: [120, 120, 120] } },
  { word: 'Noon', line: 'Everything is open. Wipe the glass.', ink: '#143a20', feel: { style: ImpactFeedbackStyle.Rigid, gaps: [75, 75, 75] } },
  { word: 'Rain', line: 'The garden drinks slowly.', ink: '#eefaf3', feel: { style: ImpactFeedbackStyle.Light, gaps: [60, 170, 85] } },
  { word: 'Moon', line: 'Small lights, and no hurry.', ink: '#e8edff', feel: { style: ImpactFeedbackStyle.Heavy, gaps: [210, 210, 210] } },
];

export default function App() {
  useKeepAwake();
  const [fonts] = useFonts({ NarSerif: InstrumentSerif_400Regular, NarSerifItalic: InstrumentSerif_400Regular_Italic });
  const { width: w, height: h } = useWindowDimensions();
  const wide = w / h > 0.8;
  const [page, setPage] = useState(0);
  const sim = useMemo(() => {
    const s = new Sim(wide);
    s.show(page, true);
    return s;
  }, [wide]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const [speed, setSpeed] = useState('');
  const [measuring, setMeasuring] = useState(false);
  const curtain = useSharedValue(1);
  const curtainLook = useAnimatedStyle(() => ({ opacity: curtain.value }));

  useEffect(() => {
    if (ready) curtain.value = withTiming(0, { duration: 1200, easing: Easing.inOut(Easing.ease) });
  }, [ready]);

  const go = (next: number) => {
    if (next < 0 || next >= PAGES.length || next === page) return;
    sim.show(next);
    setPage(next);
  };

  // nar://page/3 opens the third light and shows the speed. Used to check the app from the Mac.
  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      const n = Number(url?.match(/page\/(\d)/)?.[1]);
      if (n) { setMeasuring(true); go(n - 1); }
    }).catch(() => {});
  }, []);

  // In a browser: arrow keys change the light, and the mouse wipes the glass without a click.
  const latest = useRef({ go, page, sim, w, h });
  latest.current = { go, page, sim, w, h };
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let last: { x: number; y: number } | undefined;
    const key = (e: KeyboardEvent) => {
      const { go, page } = latest.current;
      if (e.key === 'ArrowRight') go((page + 1) % PAGES.length);
      if (e.key === 'ArrowLeft') go((page + PAGES.length - 1) % PAGES.length);
    };
    const mouse = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const { sim, w, h } = latest.current;
      if (last) sim.wipe(last.x / w, last.y / h, e.clientX / w, e.clientY / h, w / h);
      last = { x: e.clientX, y: e.clientY };
    };
    const leave = () => { last = undefined; };
    window.addEventListener('keydown', key);
    window.addEventListener('pointermove', mouse);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointermove', mouse);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);

  const touch = useRef({ x: 0, y: 0, x0: 0, low: false }).current;
  const start = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    Object.assign(touch, { x: pageX, y: pageY, x0: pageX, low: pageY > h * 0.7 });
  };
  const move = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    if (!touch.low) sim.wipe(touch.x / w, touch.y / h, pageX / w, pageY / h, w / h);
    touch.x = pageX; touch.y = pageY;
  };
  const end = () => {
    const dx = touch.x - touch.x0;
    if (touch.low && Math.abs(dx) > 40) go(page + (dx < 0 ? 1 : -1));
  };

  const ink = PAGES[page].ink, last = page === PAGES.length - 1, size = wide ? Math.min(h * 0.22, w * 0.18, 220) : Math.min(w * 0.44, 205);
  return (
    <View style={styles.root}>
      <StatusBar style={page < 2 ? 'dark' : 'light'} animated />
      <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} onResponderGrant={start} onResponderMove={move} onResponderRelease={end}>
        <Garden sim={sim} wide={wide} size={{ w, h }} onReady={() => setReady(true)} onError={setError} onSpeed={measuring ? setSpeed : undefined} />
      </View>

      {fonts && ready && <View pointerEvents="box-none" style={[styles.foot, wide && styles.footWide]}>
        <View pointerEvents="none" style={{ height: size * 1.12, marginLeft: -size * 0.03 }}>
          {PAGES.map((p, i) => <Word key={p.word} word={p.word} ink={p.ink} size={size} active={i === page} feel={p.feel} />)}
        </View>
        <View style={styles.row}>
          <Pressable style={styles.lines} onLongPress={() => setMeasuring(!measuring)}>
            {measuring ? <Text style={[lineStyle, { color: ink }]}>{speed || '…'}</Text> : PAGES.map((p, i) => (
              <Line key={p.word} text={p.line} ink={p.ink} active={i === page} />
            ))}
          </Pressable>
          <NextButton page={page} ink={ink} label={last ? 'Back to dawn' : 'Next light'} onPress={() => go(last ? 0 : page + 1)} />
        </View>
      </View>}

      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.curtain, curtainLook]} />
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#e9b9b4', overflow: 'hidden', userSelect: 'none' },
  curtain: { backgroundColor: '#e9b9b4' },
  foot: { position: 'absolute', left: 26, right: 26, bottom: 42 },
  footWide: { left: 64, right: undefined, width: 440, bottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  lines: { flex: 1, height: 58, marginRight: 20 },
  error: { position: 'absolute', top: '45%', width: '100%', textAlign: 'center', color: '#3b1420', padding: 24, fontSize: 16 },
});
