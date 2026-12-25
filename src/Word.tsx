import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const FIRST_TICK = 370; // ms after the change

export type Feel = { style: Haptics.ImpactFeedbackStyle; gaps: number[] };

export function Word({ word, ink, size, active, feel }: { word: string; ink: string; size: number; active: boolean; feel: Feel }) {
  const seen = useSharedValue(0);
  const rise = useSharedValue(0);

  useEffect(() => {
    if (!active) {
      seen.value = withTiming(0, { duration: 240, easing: Easing.out(Easing.quad) });
      return;
    }
    const slow = { duration: 700, easing: Easing.out(Easing.cubic) };
    rise.value = 8;
    seen.value = withDelay(260, withTiming(1, slow));
    rise.value = withDelay(260, withTiming(0, slow));
    const ticks = [0, ...feel.gaps].map((_, i) => setTimeout(() => {
      Haptics.impactAsync(feel.style).catch(() => {});
    }, FIRST_TICK + feel.gaps.slice(0, i).reduce((a, b) => a + b, 0)));
    return () => ticks.forEach(clearTimeout);
  }, [active]);

  const look = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateY: rise.value }] }));
  return (
    <Animated.Text numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false} accessibilityElementsHidden={!active}
      style={[styles.word, { color: ink, fontSize: size, lineHeight: size * 1.12 }, look]}>{word}</Animated.Text>
  );
}

export function Line({ text, ink, active }: { text: string; ink: string; active: boolean }) {
  const seen = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    const easing = Easing.out(Easing.cubic);
    seen.value = active ? withDelay(420, withTiming(1, { duration: 700, easing })) : withTiming(0, { duration: 240, easing });
  }, [active]);
  const look = useAnimatedStyle(() => ({ opacity: seen.value }));
  return <Animated.Text accessibilityElementsHidden={!active} style={[lineStyle, { color: ink }, look]}>{text}</Animated.Text>;
}

const styles = StyleSheet.create({
  word: { position: 'absolute', left: 0, right: -60, bottom: 0, fontFamily: 'NarSerif' },
  line: { position: 'absolute', left: 0, right: 0, top: 14, fontFamily: 'NarSerifItalic', fontSize: 21, lineHeight: 29 },
});
export const lineStyle = styles.line;
