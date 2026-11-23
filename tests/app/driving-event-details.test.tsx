import { fireEvent, render, screen } from '@testing-library/react-native';
import DrivingAnalysisScreen from '../../src/app/trips/analysis/[tripId]';
import { createCsvTestTrip } from '@/fixtures/csv-test-trip';
import { analyzeTrip } from '@/lib/driving-analysis';
import { formatTimeWithSeconds } from '@/lib/trip-format';
import { cloudTripAnalysis } from '@/storage/cloud-trip-analysis';
import { cloudTrips, savedTripAnalysis } from '@/storage/cloud-trips';

jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => () => void) => require('react').useEffect(callback, [callback]),
  useLocalSearchParams: () => ({ tripId: 'trip', driverProfileId: 'driver' }),
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/trips/score-ring', () => ({ __esModule: true, default: () => null }));
jest.mock('@/storage/cloud-trip-analysis', () => ({
  cloudTripAnalysis: { getAnalysis: jest.fn() },
}));
jest.mock('@/storage/cloud-trips', () => ({
  cloudTrips: { getTrip: jest.fn() },
  savedTripAnalysis: { getPending: jest.fn(), enqueue: jest.fn() },
}));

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
  expect(screen.queryByRole('button', { name: 'Show readings' })).toBeNull();

  await fireEvent.press(event);
  expect(screen.getByText(formatTimeWithSeconds(analysis.events[0].startedAt))).toBeTruthy();
  expect(screen.getByText('Peak speed')).toBeTruthy();
  expect(screen.getByText('83.7 km/h')).toBeTruthy();
  expect(screen.getByText('Event threshold')).toBeTruthy();
  expect(screen.getByText('80 km/h')).toBeTruthy();
  expect(screen.queryByText('Speed (km/h)')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Show readings' }));
  expect(screen.getByText('Speed (km/h)')).toBeTruthy();
  expect(screen.getByText('Time')).toBeTruthy();
  const intervals = analysis.events[0].intervals;
  expect(screen.getByText(formatTimeWithSeconds(intervals[0].endedAt))).toBeTruthy();
  expect(screen.getByText(formatTimeWithSeconds(intervals.at(-1)!.endedAt))).toBeTruthy();
  expect(screen.queryByText('Acceleration (m/s²)')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Hide readings' }));
  expect(screen.queryByText('Speed (km/h)')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: /Speed threshold/ }));
  expect(screen.queryByRole('button', { name: 'Show readings' })).toBeNull();
  expect(getAnalysis).toHaveBeenCalledTimes(1);
});

test.each([
  { kind: 'acceleration', label: 'Rapid acceleration', rate: 3.5 },
  { kind: 'braking', label: 'Hard braking', rate: -3.5 },
] as const)('shows the interval rate for $label', async ({ kind, label, rate }) => {
  const speedEvent = analysis.events[0];
  getAnalysis.mockResolvedValue({
    ...analysis,
    events: [
      {
        ...speedEvent,
        kind,
        unit: 'm/s²',
        threshold: Math.sign(rate) * 3,
        peakValue: rate,
        intervals: speedEvent.intervals
          .slice(0, 1)
          .map((interval) => ({ ...interval, value: rate })),
      },
    ],
  });
  await render(<DrivingAnalysisScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(label) }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show readings' }));

  expect(screen.getByText('Acceleration (m/s²)')).toBeTruthy();
  expect(screen.getByText('—')).toBeTruthy();
  expect(screen.getByText(String(rate))).toBeTruthy();
});

test('shows when a stored analysis has no driving events', async () => {
  getAnalysis.mockResolvedValue(
    analyzeTrip({
      ...trip,
      samples: trip.samples.map((sample) => ({ ...sample, speed: 30 })),
    }),
  );
  await render(<DrivingAnalysisScreen />);
  expect(await screen.findByText('Rapid acceleration')).toBeTruthy();
  expect(screen.getByText('Hard braking')).toBeTruthy();
  expect(screen.getByText('Speed threshold')).toBeTruthy();
  expect(screen.getAllByText('0 events')).toHaveLength(3);
  expect(screen.getAllByText('0 pts')).toHaveLength(3);
  expect(screen.queryByRole('button', { name: /Speed threshold/ })).toBeNull();
});

test('keeps a missing analysis separate from a load failure and retries the load', async () => {
  getAnalysis.mockRejectedValueOnce(new Error('Connection unavailable')).mockResolvedValue(null);
  await render(<DrivingAnalysisScreen />);
  expect(await screen.findByText('Analysis could not be loaded')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No saved analysis')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back to Trip Details' })).toBeTruthy();
});

test('analyzes a saved trip from Driving Analysis and opens the new result', async () => {
  getAnalysis.mockResolvedValue(null);
  jest.mocked(savedTripAnalysis.enqueue).mockImplementation(async () => {
    getAnalysis.mockResolvedValue(analysis);
    return analysis;
  });
  await render(<DrivingAnalysisScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Analyze trip' }));
  expect(await screen.findByText('Driving events')).toBeTruthy();
  expect(savedTripAnalysis.enqueue).toHaveBeenCalledWith('driver', 'trip');
});
