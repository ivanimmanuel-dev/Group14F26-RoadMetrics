import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, Keyframe } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

const DURATION = 600;

export function AnimatedSplashOverlay() {
  const [animate, setAnimate] = useState(false);
  const [visible, setVisible] = useState(true);

  if (!visible) return null;

  const splashKeyframe = new Keyframe({
    0: { opacity: 1 },
    100: { opacity: 0, easing: Easing.out(Easing.quad) },
  });

  const finishLoading = () => {
    if (animate) return;
    void SplashScreen.hideAsync()
      .catch(() => undefined)
      .then(() => setAnimate(true));
  };
  const image = (
    <View style={styles.splashImage}>
      <Image
        style={styles.splashImage}
        source={require('@/assets/images/roadmetrics-launch-black.png')}
        contentFit="contain"
        onLoad={finishLoading}
        onError={finishLoading}
      />
      <Svg
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        width={192}
        height={192}
        viewBox="0 0 192 192"
      >
        <Defs>
          <RadialGradient id="launchEdgeFade" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#000000" stopOpacity={0} />
            <Stop offset="65%" stopColor="#000000" stopOpacity={0} />
            <Stop offset="100%" stopColor="#000000" stopOpacity={1} />
          </RadialGradient>
        </Defs>
        <Rect width={192} height={192} fill="url(#launchEdgeFade)" />
      </Svg>
    </View>
  );

  const overlay = animate ? (
    <Animated.View
      entering={splashKeyframe.duration(DURATION).withCallback((finished) => {
        'worklet';
        if (finished) {
          scheduleOnRN(setVisible, false);
        }
      })}
      needsOffscreenAlphaCompositing
      renderToHardwareTextureAndroid
      style={styles.splashOverlay}
    >
      {image}
    </Animated.View>
  ) : (
    <View style={styles.splashOverlay}>{image}</View>
  );
  return (
    <>
      <StatusBar style="light" />
      {overlay}
    </>
  );
}

const styles = StyleSheet.create({
  splashImage: { width: 192, height: 192 },
  splashOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
});
