import { useContext, useEffect, useState } from 'react';
import { NavigationContext } from 'expo-router/react-navigation';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Palette } from '@/constants/palette';

const SIZE = 180;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export default function ScoreRing({
  score,
  maximum,
  caption = 'TRIP SCORE',
}: {
  score: number | null;
  maximum: number;
  caption?: string;
}) {
  const navigation = useContext(NavigationContext);
  const fraction = score === null || maximum <= 0 ? 0 : Math.max(0, Math.min(1, score / maximum));
  const [fill] = useState(() => new Animated.Value(0));
  const [displayScore, setDisplayScore] = useState(0);
  const [reducedMotion, setReducedMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      changed = true;
      setReducedMotion(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active && !changed) setReducedMotion(enabled);
      })
      .catch(() => {
        if (active && !changed) setReducedMotion(true);
      });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reducedMotion === null) return;
    if (score === null || reducedMotion) {
      fill.setValue(fraction);
      return;
    }
    // Refreshes with the same result leave the completed ring in place.
    const precision = Number.isInteger(score) ? 1 : 10;
    const listener = fill.addListener(({ value }) => {
      const amount = fraction > 0 ? (score * value) / fraction : 0;
      setDisplayScore(Math.round(amount * precision) / precision);
    });
    fill.setValue(0);
    const animation = Animated.timing(fill, {
      toValue: fraction,
      duration: 800,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
      isInteraction: false,
    });
    animation.start(({ finished }) => {
      if (finished) setDisplayScore(score);
    });
    const unsubscribe = navigation?.addListener('blur', () => {
      animation.stop();
      fill.setValue(fraction);
      setDisplayScore(score);
    });
    return () => {
      unsubscribe?.();
      animation.stop();
      fill.removeListener(listener);
    };
  }, [fill, fraction, maximum, navigation, reducedMotion, score]);

  const dashOffset = fill.interpolate({ inputRange: [0, 1], outputRange: [CIRCUMFERENCE, 0] });
  const label = score === null ? `${caption} unavailable` : `${caption} ${score} out of ${maximum}`;

  return (
    <View accessible accessibilityLabel={label} style={styles.ring}>
      <Svg width={SIZE} height={SIZE}>
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke={Palette.border}
          strokeWidth={STROKE}
          fill="none"
        />
        <AnimatedCircle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke={Palette.teal}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          strokeDashoffset={dashOffset}
          opacity={score === null || fraction === 0 ? 0 : 1}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          fill="none"
        />
      </Svg>
      <View style={styles.center}>
        <Text style={styles.score}>
          {score === null ? '--' : reducedMotion ? score : displayScore}
          {score !== null ? <Text style={styles.maximum}>/{maximum}</Text> : null}
        </Text>
        <Text style={styles.caption}>{caption}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { width: SIZE, height: SIZE, alignSelf: 'center' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  score: { fontSize: 52, fontWeight: '800', color: Palette.text, fontVariant: ['tabular-nums'] },
  maximum: { fontSize: 20, fontWeight: '700', color: Palette.textSecondary },
  caption: { fontSize: 12, fontWeight: '600', letterSpacing: 1, color: Palette.textSecondary },
});
