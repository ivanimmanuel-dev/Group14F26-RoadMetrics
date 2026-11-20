import { fireEvent, render, screen } from '@testing-library/react-native';
import DrivingAnalysisScreen from '../src/app/trips/analysis/[tripId]';
import { createCsvTestTrip } from '@/fixtures/csv-test-trip';
import { analyzeTrip } from '@/lib/driving-analysis';
import { cloudTripAnalysis } from '@/storage/cloud-trip-analysis';
import { cloudTrips } from '@/storage/cloud-trips';

jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => (() => void)) => require('react').useEffect(callback, [callback]),
  useLocalSearchParams: () => ({ tripId: 'trip', driverProfileId: 'driver' }),
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/trips/score-ring', () => ({ __esModule: true, default: () => null }));
jest.mock('@/storage/cloud-trip-analysis', () => ({ cloudTripAnalysis: { getAnalysis: jest.fn() } }));
jest.mock('@/storage/cloud-trips', () => ({ cloudTrips: { getTrip: jest.fn() } }));

const trip = createCsvTestTrip({ id: 'trip', driverProfileId: 'driver' });
const analysis = analyzeTrip(trip);
const getAnalysis = jest.mocked(cloudTripAnalysis.getAnalysis);

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(cloudTrips.getTrip).mockResolvedValue(trip);
  getAnalysis.mockResolvedValue(analysis);
});

test('opens and closes the saved speed event evidence from the analysis screen', async () => {
  await render(<DrivingAnalysisScreen />);
  const event = await screen.findByRole('button', { name: /Speed threshold/ });
  expect(screen.queryByText('Supporting readings')).toBeNull();

  await fireEvent.press(event);
  expect(screen.getByText('Peak reading 83.7 km/h')).toBeTruthy();
  expect(screen.getByText('Threshold 80 km/h')).toBeTruthy();
  expect(screen.getByText('Readings #175 to #176')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: /Speed threshold/ }));
  expect(screen.queryByText('Supporting readings')).toBeNull();
  expect(getAnalysis).toHaveBeenCalledTimes(1);
});

test('shows when a stored analysis has no driving events', async () => {
  getAnalysis.mockResolvedValue(analyzeTrip({
    ...trip,
    samples: trip.samples.map(sample => ({ ...sample, speed: 30 })),
  }));
  await render(<DrivingAnalysisScreen />);
  expect(await screen.findByText('No driving events were detected.')).toBeTruthy();
});

test('keeps a missing analysis separate from a load failure and retries the load', async () => {
  getAnalysis.mockRejectedValueOnce(new Error('Connection unavailable')).mockResolvedValueOnce(null);
  await render(<DrivingAnalysisScreen />);
  expect(await screen.findByText('Analysis could not be loaded')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No saved analysis')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back to Trip Details' })).toBeTruthy();
});
