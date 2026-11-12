import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Palette } from '@/constants/palette';

const SIZE = 180;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export default function ScoreRing({ score, maximum }: { score: number | null; maximum: number }) {
  const fraction = score === null ? 0 : Math.max(0, Math.min(1, score / maximum));
  const label = score === null ? 'Trip score unavailable' : `Trip score preview ${score} out of ${maximum}`;

  return (
    <View accessible accessibilityLabel={label} style={styles.ring}>
      <Svg width={SIZE} height={SIZE}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke={Palette.border} strokeWidth={STROKE} fill="none" />
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke={Palette.teal}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={`${CIRCUMFERENCE * fraction} ${CIRCUMFERENCE}`}
          rotation={-90}
          origin={`${SIZE / 2}, ${SIZE / 2}`}
          fill="none"
        />
      </Svg>
      <View style={styles.center}>
        <Text style={styles.score}>{score ?? '--'}</Text>
        <Text style={styles.caption}>TRIP SCORE</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { width: SIZE, height: SIZE, alignSelf: 'center' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  score: { fontSize: 52, fontWeight: '800', color: Palette.text },
  caption: { fontSize: 12, fontWeight: '600', letterSpacing: 1, color: Palette.textSecondary },
});
