import { useLocalSearchParams } from 'expo-router';

import SharedTripsScreen from '@/components/trips/shared-trips-screen';

export default function SharedDriverRoute() {
  const { driverId } = useLocalSearchParams<{ driverId: string }>();
  return <SharedTripsScreen driverId={driverId} />;
}
