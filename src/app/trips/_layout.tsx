import { Stack } from 'expo-router';

import { Palette } from '@/constants/palette';

/** The Trips tab is a stack, so opening a trip pushes onto the list and Back returns to it. */
export default function TripsLayout() {
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: Palette.background } }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="profiles" options={{ headerShown: false }} />
      <Stack.Screen name="sharing" options={{ headerShown: false }} />
      <Stack.Screen name="shared" options={{ headerShown: false }} />
      <Stack.Screen name="staff" options={{ headerShown: false }} />
      <Stack.Screen name="progress" options={{ headerShown: false }} />
      <Stack.Screen name="[tripId]" options={{ title: 'Trip details', headerBackTitle: 'Trips' }} />
      <Stack.Screen name="analysis/[tripId]" options={{ title: 'Driving analysis', headerBackTitle: 'Trip' }} />
    </Stack>
  );
}
