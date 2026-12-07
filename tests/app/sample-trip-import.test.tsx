import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SampleTripImport from '../../src/components/sample-trip-import';
import { cloudTrips } from '@/storage/cloud-trips';
import { getCurrentDriverProfile } from '@/lib/auth';
import { buildTripHistory } from '@/lib/trip-history';
import { createCsvTestTrip } from '@/fixtures/csv-test-trip';

jest.mock('@/components/driver-profile-context', () => ({
  useSelectedDriverProfile: () => ({
    id: '00000000-0000-4000-8000-000000000002',
    account_id: 'owner',
    display_name: 'Selected driver',
  }),
}));
jest.mock('@/lib/auth', () => ({
  getCurrentDriverProfile: jest.fn(async () => ({ account_id: 'owner' })),
}));
jest.mock('@/storage/cloud-trips', () => ({ cloudTrips: { saveTrip: jest.fn() } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000077' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
const save = jest.mocked(cloudTrips.saveTrip);
const get = jest.mocked(AsyncStorage.getItem),
  set = jest.mocked(AsyncStorage.setItem);
const current = jest.mocked(getCurrentDriverProfile);
jest.setTimeout(120_000);
beforeEach(() => {
  jest.clearAllMocks();
  const values = new Map<string, string>();
  get.mockImplementation(async (k) => values.get(k) ?? null);
  set.mockImplementation(async (k, v) => {
    values.set(k, v);
  });
  save.mockResolvedValue(undefined);
  current.mockResolvedValue({ id: 'current', account_id: 'owner', display_name: 'Current' });
});
afterEach(async () => {
  await cleanup();
});
test('loads the full fixture for the selected owned driver through the current save service', async () => {
  const onImported = jest.fn();
  await render(<SampleTripImport onImported={onImported} />);
  await fireEvent.press(screen.getByText('Load sample trip'));
  expect(await screen.findByText(/Sample trip saved/)).toBeTruthy();
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      driverProfileId: '00000000-0000-4000-8000-000000000002',
      source: 'csv',
      isExample: true,
    }),
    'owner',
  );
  expect(save.mock.calls[0][0].samples).toHaveLength(622);
  expect(onImported).toHaveBeenCalledTimes(1);
});
test('retrying a failed save reuses its original trip identity', async () => {
  save.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(undefined);
  await render(<SampleTripImport />);
  await fireEvent.press(screen.getByText('Load sample trip'));
  expect(await screen.findByText(/The sample trip could not be saved/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Load sample trip'));
  await screen.findByText(/Sample trip saved/);
  expect(save.mock.calls[0][0].id).toBe(save.mock.calls[1][0].id);
});
test('an account switch is rejected before uploading to the save service', async () => {
  current.mockResolvedValue({ id: 'other', account_id: 'other', display_name: 'Other' });
  await render(<SampleTripImport />);
  await fireEvent.press(screen.getByText('Load sample trip'));
  expect(await screen.findByText(/The sample trip could not be saved/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});
test('a failed history refresh does not misreport a successful save', async () => {
  await render(
    <SampleTripImport
      onImported={async () => {
        throw Error('history offline');
      }}
    />,
  );
  await fireEvent.press(screen.getByText('Load sample trip'));
  expect(await screen.findByText(/saved. Pull to refresh/)).toBeTruthy();
  expect(save).toHaveBeenCalledTimes(1);
});
test('test-data labels survive building history with a fresh fixture UUID', () => {
  const [row] = buildTripHistory([
    createCsvTestTrip({ id: 'new-id', driverProfileId: 'owned-profile' }),
  ]);
  expect(row.isExample).toBe(true);
  expect(row.source).toBe('csv');
  expect(row.title).toBe('Example trip');
});


test('sample trip loading is available in release builds with the same account checks', async () => {
  const previous = __DEV__;
  Reflect.set(globalThis, '__DEV__', false);
  try {
    await render(<SampleTripImport />);
    expect(screen.getByRole('header', { name: 'Try a sample trip' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Load sample trip' }));
    await screen.findByText('Sample trip saved. Find it under Imported.');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'csv', isExample: true }), 'owner',
    );
  } finally {
    await cleanup();
    Reflect.set(globalThis, '__DEV__', previous);
  }
});
