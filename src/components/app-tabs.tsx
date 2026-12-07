import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  defaultTabsSlotRender,
  type TabTriggerSlotProps,
} from 'expo-router/ui';
import { cloneElement, useEffect, useState, type ComponentProps } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ScreenProps } from 'react-native-screens';

import { MinTouchTarget, Palette, Radius } from '@/constants/palette';

const tabs = [
  {
    name: 'home',
    href: '/',
    label: 'Home',
    icon: require('@/assets/images/tab-icons/home.png'),
    selectedIcon: require('@/assets/images/tab-icons/home-selected.png'),
  },
  {
    name: 'trips',
    href: '/trips',
    label: 'Trips',
    icon: require('@/assets/images/tab-icons/trips.png'),
    selectedIcon: require('@/assets/images/tab-icons/trips-selected.png'),
  },
  {
    name: 'progress',
    href: '/progress',
    label: 'Progress',
    icon: require('@/assets/images/tab-icons/progress.png'),
    selectedIcon: require('@/assets/images/tab-icons/progress-selected.png'),
  },
  {
    name: 'profile',
    href: '/profile',
    label: 'Profile',
    icon: require('@/assets/images/tab-icons/profile.png'),
    selectedIcon: require('@/assets/images/tab-icons/profile-selected.png'),
  },
] as const;

function renderTabScreen(...args: Parameters<typeof defaultTabsSlotRender>) {
  const screen = defaultTabsSlotRender(...args);
  // Native tab screens otherwise restore light status icons on focus.
  return screen ? cloneElement<ScreenProps>(screen, { statusBarStyle: 'dark' }) : null;
}

export default function AppTabs() {
  const insets = useSafeAreaInsets();
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReducedMotion,
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReducedMotion(enabled);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return (
    <Tabs style={styles.shell}>
      <TabSlot style={styles.screen} renderFn={renderTabScreen} />
      <TabList
        style={[
          styles.bar,
          {
            paddingBottom: Math.max(7, insets.bottom),
            paddingLeft: Math.max(8, insets.left),
            paddingRight: Math.max(8, insets.right),
          },
        ]}
      >
        {tabs.map((tab) => (
          <TabTrigger
            key={tab.name}
            name={tab.name}
            href={tab.href}
            resetOnFocus={tab.name === 'trips'}
            asChild
          >
            <TabButton
              label={tab.label}
              icon={tab.icon}
              selectedIcon={tab.selectedIcon}
              reducedMotion={reducedMotion}
            />
          </TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

function TabButton({
  label,
  icon,
  selectedIcon,
  isFocused,
  reducedMotion,
  ...props
}: Omit<TabTriggerSlotProps, 'ref'> &
  Pick<ComponentProps<typeof Pressable>, 'ref'> & {
    label: string;
    icon: ImageSourcePropType;
    selectedIcon: ImageSourcePropType;
    reducedMotion: boolean;
  }) {
  const [selection] = useState(() => new Animated.Value(isFocused ? 1 : 0));
  useEffect(() => {
    const target = isFocused ? 1 : 0;
    if (reducedMotion) {
      selection.setValue(target);
      return;
    }
    const transition = Animated.timing(selection, {
      toValue: target,
      duration: isFocused ? 185 : 120,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    transition.start();
    return () => transition.stop();
  }, [isFocused, reducedMotion, selection]);

  const color = isFocused ? Palette.teal : Palette.textSecondary;
  return (
    <Pressable {...props} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <View style={styles.iconPill}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.selected,
            {
              opacity: reducedMotion ? Number(!!isFocused) : selection,
              transform: [
                {
                  scaleX: reducedMotion
                    ? 1
                    : selection.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.62, 1],
                      }),
                },
              ],
            },
          ]}
        />
        <Animated.View
          style={{
            transform: [
              {
                translateY: reducedMotion
                  ? isFocused
                    ? -1
                    : 0
                  : selection.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -1],
                    }),
              },
            ],
          }}
        >
          <Image
            accessible={false}
            source={isFocused ? selectedIcon : icon}
            style={[styles.icon, { tintColor: color }]}
          />
        </Animated.View>
      </View>
      <Text style={[styles.label, { color }, isFocused && styles.selectedLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, minHeight: 0, backgroundColor: Palette.background },
  screen: { flex: 1, minHeight: 0 },
  bar: {
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: Palette.background,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  button: {
    flexBasis: 0,
    flexGrow: 1,
    maxWidth: 110,
    minHeight: MinTouchTarget + 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  pressed: { opacity: 0.72 },
  iconPill: {
    width: 54,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
  },
  selected: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.pill,
    backgroundColor: Palette.tealSoft,
  },
  icon: { width: 21, height: 21 },
  label: { fontSize: 12, fontWeight: '500', textAlign: 'center' },
  selectedLabel: { fontWeight: '700' },
});
