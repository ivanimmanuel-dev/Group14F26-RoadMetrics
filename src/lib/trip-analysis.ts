import type { TripAnalysis } from '../types/driving-analysis';
import type { Trip } from '../types/trip';
import { analyzeTrip } from './driving-analysis';

export type TripAnalysisView = { trip: Trip; analysis: TripAnalysis };

export async function loadTripAnalysis(
  getTrip: (driverProfileId: string, tripId: string) => Promise<Trip>,
  driverProfileId: string,
  tripId: string,
): Promise<TripAnalysisView> {
  const trip = await getTrip(driverProfileId, tripId);
  return { trip, analysis: analyzeTrip(trip) };
}
