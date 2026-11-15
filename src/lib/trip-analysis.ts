import type { TripAnalysis } from '../types/driving-analysis';
import type { Trip } from '../types/trip';

export type TripAnalysisView = { trip: Trip; analysis: TripAnalysis };

export async function loadTripAnalysis(
  getTrip: (driverProfileId: string, tripId: string) => Promise<Trip>,
  getAnalysis: (driverProfileId: string, tripId: string) => Promise<TripAnalysis | null>,
  driverProfileId: string,
  tripId: string,
): Promise<TripAnalysisView | null> {
  const trip = await getTrip(driverProfileId, tripId);
  const analysis = await getAnalysis(driverProfileId, tripId);
  return analysis ? { trip, analysis } : null;
}
