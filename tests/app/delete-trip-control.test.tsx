import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import DeleteTripControl from '@/components/trips/delete-trip-control';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { cloudTrips } from '@/storage/cloud-trips';
import type { Trip } from '@/types/trip';
import SavedTripScreen from '@/app/trips/[tripId]';
import { router } from 'expo-router';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';

jest.mock('@/storage/cloud-trips', () => ({
  cloudTrips: { deleteTrip: jest.fn(), getTrip: jest.fn() },
}));
let mockRouteParams: { tripId?: string; driverProfileId?: string } = {};

jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  useLocalSearchParams: () => mockRouteParams,
  useFocusEffect: (callback: () => () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: require('react-native').View,
}));
jest.mock('@/components/trips/route-map', () => () => null);
const profile = { id: 'driver', account_id: 'owner', display_name: 'Test Driver' };
const trip: Trip = {
  id: 'trip',
  driverProfileId: 'driver',
  status: 'saved',
  source: 'gps',
  samples: [],
  startedAt: '2026-11-19T12:00:00Z',
  endedAt: '2026-11-19T12:01:00Z',
};
const deleted = jest.fn();
const ui = (value = profile, data = trip) => (
  <DriverProfileProvider value={value}>
    <DeleteTripControl trip={data} onDeleted={deleted} />
  </DriverProfileProvider>
);
beforeEach(() => {
  jest.resetAllMocks();
  mockRouteParams = { tripId: 'trip', driverProfileId: 'driver' };
  jest.mocked(cloudTrips.deleteTrip).mockResolvedValue(undefined);
  jest.mocked(cloudTrips.getTrip).mockResolvedValue(trip);
});
afterEach(async () => {
  await cleanup();
});
jest.setTimeout(120_000);

test('confirmation explains permanent deletion and cancellation never calls the service', async () => {
  await render(ui());
  await fireEvent.press(screen.getByText('Delete trip'));
  expect(screen.getByText('Delete this trip?')).toBeTruthy();
  expect(screen.getByText(/This permanently removes the trip/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Cancel'));
  expect(cloudTrips.deleteTrip).not.toHaveBeenCalled();
  expect(deleted).not.toHaveBeenCalled();
  expect(screen.getByText('Delete trip')).toBeTruthy();
});
test('failed deletion remains visible with retry; success sends captured ownership and clears the detail', async () => {
  jest.mocked(cloudTrips.deleteTrip).mockRejectedValueOnce(Error('Connection unavailable'));
  await render(ui());
  await fireEvent.press(screen.getByText('Delete trip'));
  await fireEvent.press(screen.getByText('Confirm deletion'));
  expect(await screen.findByText('Connection unavailable')).toBeTruthy();
  expect(deleted).not.toHaveBeenCalled();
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
  jest.mocked(cloudTrips.deleteTrip).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const view = await render(ui());
  await fireEvent.press(screen.getByText('Delete trip'));
  const button = screen.getByText('Confirm deletion');
  await fireEvent.press(button);
  await fireEvent.press(screen.getByText(/Deleting trip/));
  expect(cloudTrips.deleteTrip).toHaveBeenCalledTimes(1);
  await view.rerender(ui({ ...profile, account_id: 'other-account' }));
  await act(async () => {
    finish();
  });
  expect(deleted).not.toHaveBeenCalled();
});
test('confirmed deletion clears the actual trip detail and returns to history', async () => {
  await render(
    <DriverProfileProvider value={profile}>
      <SavedTripScreen />
    </DriverProfileProvider>,
  );
  await fireEvent.press(await screen.findByText('Delete trip'));
  await fireEvent.press(screen.getByText('Confirm deletion'));
  expect(router.replace).toHaveBeenCalledWith('/trips');
  expect(screen.queryByText('View driving analysis')).toBeNull();
  expect(screen.getByText('Trip not available')).toBeTruthy();
});

test('a stale direct detail link shows unavailable without a delete action', async () => {
  jest.mocked(cloudTrips.getTrip).mockRejectedValue(new SavedTripNotFoundError());
  await render(
    <DriverProfileProvider value={profile}>
      <SavedTripScreen />
    </DriverProfileProvider>,
  );
  expect(await screen.findByText('Trip not available')).toBeTruthy();
  expect(screen.queryByText('Delete trip')).toBeNull();
  expect(screen.queryByText('View driving analysis')).toBeNull();
  expect(cloudTrips.deleteTrip).not.toHaveBeenCalled();
});

test.each([
  { offsets: [0, 1, 2], paused: false, notice: null },
  { offsets: [0, 1, 30, 31], paused: false, notice: 'Some sections of this route are missing.' },
  { offsets: [0, 1, 30, 31], paused: true, notice: 'Location tracking paused during this trip' },
  { offsets: [], paused: true, notice: null },
])(
  'shows the relevant notice for a saved route ($offsets, interrupted: $paused)',
  async ({ offsets, paused, notice }) => {
    const at = (second: number) =>
      new Date(Date.parse(trip.startedAt!) + second * 1000).toISOString();
    jest.mocked(cloudTrips.getTrip).mockResolvedValue({
      ...trip,
      interruptions: paused ? [{ startedAt: at(2), endedAt: at(29), reason: 'Paused' }] : [],
      samples: offsets.map((second, sequence) => ({
        sequence,
        observedAt: at(second),
        latitude: 43.65 + sequence / 10000,
        longitude: -79.38,
        speed: 25,
        speedUnit: 'km/h',
        source: 'gps',
        qualityFlags: [],
      })),
    });

    await render(
      <DriverProfileProvider value={profile}>
        <SavedTripScreen />
      </DriverProfileProvider>,
    );
    await screen.findByText('Trip timeline');
    const notices = screen.queryAllByText(
      /Some sections of this route are missing|Location tracking paused/,
    );
    expect(notices).toHaveLength(notice ? 1 : 0);
    if (notice) expect(screen.getByText(notice)).toBeTruthy();
  },
);


test.each([{ tripId: 'trip' }, { driverProfileId: 'driver' }, {}])(
  'incomplete trip links show unavailable without fetching example records: %j',
  async (params) => {
    mockRouteParams = params;
    await render(
      <DriverProfileProvider value={profile}>
        <SavedTripScreen />
      </DriverProfileProvider>,
    );
    expect(await screen.findByText('Trip not available')).toBeTruthy();
    expect(cloudTrips.getTrip).not.toHaveBeenCalled();
  },
);
