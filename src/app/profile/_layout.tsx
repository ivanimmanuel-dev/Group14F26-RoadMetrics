import { Stack } from 'expo-router';
import { Palette } from '@/constants/palette';

export const unstable_settings = { anchor: 'index' };

export default function ProfileLayout() {
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: Palette.background },
        headerStyle: { backgroundColor: Palette.background },
        headerTintColor: Palette.navy,
        headerTitleStyle: { color: Palette.text, fontWeight: '700' },
        statusBarStyle: 'dark',
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen
        name="staff"
        options={{ title: 'Staff activity', headerBackButtonDisplayMode: 'minimal' }}
      />
      <Stack.Screen
        name="sharing"
        options={{ title: 'Manage sharing', headerBackButtonDisplayMode: 'minimal' }}
      />
    </Stack>
  );
}
