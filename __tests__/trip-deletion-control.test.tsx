import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import DeleteTripControl from '@/components/trips/delete-trip-control';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { cloudTrips } from '@/storage/cloud-trips';
import type { Trip } from '@/types/trip';
import SavedTripScreen from '@/app/trips/[tripId]';
import { router } from 'expo-router';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';

jest.mock('@/storage/cloud-trips', () => ({ cloudTrips: { deleteTrip: jest.fn(), getTrip: jest.fn() } }));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() },
  useLocalSearchParams: () => ({ tripId: 'trip', driverProfileId: 'driver' }),
  useFocusEffect: (callback: () => (() => void)) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('@/components/trips/route-map', () => () => null);
jest.mock('@/components/trips/trip-analysis-status', () => ({ TripAnalysisStatus: () => null }));
const profile = { id: 'driver', account_id: 'owner', display_name: 'Test Driver' };
const trip: Trip = { id: 'trip', driverProfileId: 'driver', status: 'saved', source: 'gps', samples: [],
  startedAt: '2026-11-19T12:00:00Z', endedAt: '2026-11-19T12:01:00Z' };
const deleted = jest.fn();
const ui = (value = profile, data = trip) => <DriverProfileProvider value={value}>
  <DeleteTripControl trip={data} onDeleted={deleted} />
</DriverProfileProvider>;
beforeEach(() => { jest.resetAllMocks(); jest.mocked(cloudTrips.deleteTrip).mockResolvedValue(undefined); jest.mocked(cloudTrips.getTrip).mockResolvedValue(trip); });
afterEach(async () => { await cleanup(); });
jest.setTimeout(120_000);

test('confirmation identifies date and driver; cancellation never calls the deletion service', async () => {
  await render(ui()); await fireEvent.press(screen.getByText('Delete trip'));
  expect(screen.getByText('Driver: Test Driver')).toBeTruthy();
  expect(screen.getByText(/November 19, 2026 at/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Cancel'));
  expect(cloudTrips.deleteTrip).not.toHaveBeenCalled(); expect(deleted).not.toHaveBeenCalled();
  expect(screen.getByText('Delete trip')).toBeTruthy();
});
test('failed deletion remains visible with retry; success sends captured ownership and clears the detail', async () => {
  jest.mocked(cloudTrips.deleteTrip).mockRejectedValueOnce(Error('Connection unavailable'));
  await render(ui()); await fireEvent.press(screen.getByText('Delete trip'));
  await fireEvent.press(screen.getByText('Confirm deletion'));
  expect(await screen.findByText('Connection unavailable')).toBeTruthy(); expect(deleted).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Retry deletion'));
  expect(cloudTrips.deleteTrip).toHaveBeenLastCalledWith('driver', 'trip', 'owner');
  expect(deleted).toHaveBeenCalledTimes(1);
});
test('no delete action appears for a different driver or an unsaved trip', async () => {
  const view = await render(ui({ ...profile, id: 'other-driver' }));
  expect(screen.queryByText('Delete trip')).toBeNull();
  await view.rerender(ui(profile, { ...trip, status: 'recording' }));
  expect(screen.queryByText('Delete trip')).toBeNull();
});
test('double confirmation sends one request and a late response cannot navigate after account change', async () => {
  let finish!: () => void;
  jest.mocked(cloudTrips.deleteTrip).mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  const view = await render(ui()); await fireEvent.press(screen.getByText('Delete trip'));
  const button = screen.getByText('Confirm deletion');
  await fireEvent.press(button);
  await fireEvent.press(screen.getByText(/Deleting trip/));
  expect(cloudTrips.deleteTrip).toHaveBeenCalledTimes(1);
  await view.rerender(ui({ ...profile, account_id: 'other-account' }));
  await act(async () => { finish(); });
  expect(deleted).not.toHaveBeenCalled();
});
test('confirmed deletion clears the actual trip detail and returns to history', async () => {
  await render(<DriverProfileProvider value={profile}><SavedTripScreen /></DriverProfileProvider>);
  await fireEvent.press(await screen.findByText('Delete trip'));
  await fireEvent.press(screen.getByText('Confirm deletion'));
  expect(router.replace).toHaveBeenCalledWith('/trips');
  expect(screen.queryByText('0 readings recorded')).toBeNull();
  expect(screen.getByText('Trip not available')).toBeTruthy();
});

test('a stale direct detail link shows unavailable without a delete action', async () => {
  jest.mocked(cloudTrips.getTrip).mockRejectedValue(new SavedTripNotFoundError());
  await render(<DriverProfileProvider value={profile}><SavedTripScreen /></DriverProfileProvider>);
  expect(await screen.findByText('Trip not available')).toBeTruthy();
  expect(screen.queryByText('Delete trip')).toBeNull();
  expect(screen.queryByText('0 readings recorded')).toBeNull();
  expect(cloudTrips.deleteTrip).not.toHaveBeenCalled();
});
