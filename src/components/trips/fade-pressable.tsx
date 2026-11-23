import { useState, type ComponentProps } from 'react';
import { Animated, Easing, Platform } from 'react-native';
import { PlatformPressable } from 'expo-router/react-navigation';

type Props = Omit<
  ComponentProps<typeof PlatformPressable>,
  'android_ripple' | 'pressColor' | 'pressOpacity'
>;

export function FadePressable({ style, onPressIn, onPressOut, ...props }: Props) {
  const [opacity] = useState(() => new Animated.Value(1));
  const android = Platform.OS === 'android';

  return (
    <PlatformPressable
      {...props}
      pressColor="transparent"
      pressOpacity={0.58}
      style={android ? [style, { opacity }] : style}
      onPressIn={
        android
          ? (event) => {
              opacity.setValue(0.58);
              onPressIn?.(event);
            }
          : onPressIn
      }
      onPressOut={
        android
          ? (event) => {
              Animated.timing(opacity, {
                toValue: 1,
                duration: 180,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
              }).start();
              onPressOut?.(event);
            }
          : onPressOut
      }
    />
  );
}
