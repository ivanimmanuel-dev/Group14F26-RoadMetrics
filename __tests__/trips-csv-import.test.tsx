import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import TripsScreen from '../src/app/trips/index';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { cloudTrips } from '@/storage/cloud-trips';
import { router } from 'expo-router';
import { createCsvTestTrip } from '@/fixtures/csv-test-trip';

jest.mock('expo-router', () => ({ Link: require('react-native').Text, router: { push: jest.fn() },
  useFocusEffect: (callback: () => void) => { const React = jest.requireActual('react'); React.useEffect(callback, [callback]); } }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/pending-trip-saves', () => ({ __esModule: true, default: () => null }));
// The default profile deliberately differs from the selected profile.
jest.mock('@/lib/auth', () => ({ getCurrentDriverProfile: jest.fn(async () => ({ id: 'default-driver', account_id: 'owner', display_name: 'Default' })) }));
jest.mock('@/storage/cloud-trips', () => ({ cloudTrips: { saveTrip: jest.fn(), listTripSummaries: jest.fn() } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000077' }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) }));
const selected = { id: '00000000-0000-4000-8000-000000000002', account_id: 'owner', display_name: 'Selected driver' };
const list = jest.mocked(cloudTrips.listTripSummaries), save = jest.mocked(cloudTrips.saveTrip);
jest.setTimeout(120_000);
beforeEach(() => { jest.clearAllMocks(); list.mockResolvedValue([]); save.mockResolvedValue(undefined); });
afterEach(async () => { await cleanup(); });

test('the real Trips screen saves, refreshes and opens history for the selected driver, not the default', async () => {
  const imported = createCsvTestTrip({ id: 'saved-fixture', driverProfileId: selected.id });
  list.mockResolvedValueOnce([]).mockResolvedValueOnce([imported]);
  await render(<DriverProfileProvider value={selected}><TripsScreen /></DriverProfileProvider>);
  await waitFor(() => expect(list).toHaveBeenCalledWith(selected.id));
  await fireEvent.press(screen.getByText('Load CSV test trip'));
  expect(await screen.findByText(/Imported test trip saved/)).toBeTruthy();
  await screen.findByText('Imported test data');
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ driverProfileId: selected.id }), selected.account_id);
  expect(list.mock.calls.map(args => args[0])).toEqual([selected.id, selected.id]);
  await fireEvent.press(screen.getByText('Example trip'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/trips/[tripId]', params: { tripId: imported.id, driverProfileId: selected.id } });
});

test('a refresh failure reaches the importer while preserving successful-save status', async () => {
  list.mockResolvedValueOnce([]).mockRejectedValueOnce(Error('history offline'));
  await render(<DriverProfileProvider value={selected}><TripsScreen /></DriverProfileProvider>);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByText('Load CSV test trip'));
  expect(await screen.findByText('Imported test trip saved. Pull to refresh your history.')).toBeTruthy();
  expect(screen.getByText('Trips could not be loaded')).toBeTruthy();
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/CSV test trip could not be saved/)).toBeNull();
});

test('history shows a saved score, insufficient data, and missing analysis separately', async () => {
  const savedTrip = createCsvTestTrip({ id: 'scored', driverProfileId: selected.id });
  list.mockResolvedValue([
    { ...savedTrip, analysis: { status: 'complete', score: 0 } },
    { ...savedTrip, id: 'insufficient', analysis: { status: 'insufficient-data', score: null } },
    { ...savedTrip, id: 'missing', analysis: null },
  ]);

  await render(<DriverProfileProvider value={selected}><TripsScreen /></DriverProfileProvider>);

  expect(await screen.findByText('Analysis complete')).toBeTruthy();
  expect(screen.getByText('0')).toBeTruthy();
  expect(screen.getByText('Insufficient data for a score')).toBeTruthy();
  expect(screen.getByText('No saved analysis')).toBeTruthy();
  expect(screen.getAllByText('--')).toHaveLength(2);
});
