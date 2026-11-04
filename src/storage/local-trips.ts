import AsyncStorage from '@react-native-async-storage/async-storage';

import { createLocalTripStore } from '@/lib/local-trip-store';

export const localTrips = createLocalTripStore(AsyncStorage);
