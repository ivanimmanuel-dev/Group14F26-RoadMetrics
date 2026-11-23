import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Palette } from '@/constants/palette';
import type { DrivingEventKind } from '@/types/driving-analysis';

const icons = {
  acceleration: 'M5 12h14m-5-5 5 5-5 5',
  braking: 'M7 7h10v10H7z',
  'speed-threshold': 'M4 4v16h16M7 15l4-4 4 2 5-7',
} satisfies Record<DrivingEventKind, string>;

export function DrivingEventIcon({ kind, active }: { kind: DrivingEventKind; active: boolean }) {
  const color = active ? Palette.amber : Palette.teal;
  return (
    <View style={styles.icon}>
      <Svg width={18} height={18} viewBox="0 0 24 24" aria-hidden>
        <Path
          d={icons[kind]}
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill={kind === 'braking' ? color : 'none'}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
