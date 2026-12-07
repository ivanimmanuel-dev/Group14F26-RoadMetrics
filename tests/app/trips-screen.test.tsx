import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import TripsScreen from '../../src/app/trips/index';
import { DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { cloudTrips } from '@/storage/cloud-trips';
import { router } from 'expo-router';
import { createCsvTestTrip } from '@/fixtures/csv-test-trip';

jest.mock('expo-router', () => ({
  Link: require('react-native').Text,
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/pending-trip-saves', () => ({ __esModule: true, default: () => null }));
// The default profile deliberately differs from the selected profile.
jest.mock('@/lib/auth', () => ({
  getCurrentDriverProfile: jest.fn(async () => ({
    id: 'default-driver',
    account_id: 'owner',
    display_name: 'Default',
  })),
}));
jest.mock('@/storage/cloud-trips', () => ({
  cloudTrips: { saveTrip: jest.fn(), listTripSummaries: jest.fn() },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000077' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));
const selected = {
  id: '00000000-0000-4000-8000-000000000002',
  account_id: 'owner',
  display_name: 'Selected driver',
};
const list = jest.mocked(cloudTrips.listTripSummaries),
  save = jest.mocked(cloudTrips.saveTrip);
jest.setTimeout(120_000);
beforeEach(() => {
  jest.clearAllMocks();
  list.mockResolvedValue([]);
  save.mockResolvedValue(undefined);
});
afterEach(async () => {
  await cleanup();
});

test('the real Trips screen saves, refreshes and opens history for the selected driver, not the default', async () => {
  const imported = createCsvTestTrip({ id: 'saved-fixture', driverProfileId: selected.id });
  list.mockResolvedValueOnce([]).mockResolvedValueOnce([imported]);
  await render(
    <ThemeProvider value={DefaultTheme}>
      <DriverProfileProvider value={selected}>
        <TripsScreen />
      </DriverProfileProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(list).toHaveBeenCalledWith(selected.id));
  expect(screen.queryByText('Save example trip')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: 'Recorded' }));
  await fireEvent.press(screen.getByText('Load sample trip'));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByText('Load sample trip')).toBeNull());
  expect(screen.getByRole('tab', { name: 'Recorded', selected: true })).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Imported' }));
  expect(await screen.findAllByText('Imported')).toHaveLength(2);
  expect(screen.getByRole('tab', { name: 'Imported', selected: true })).toBeTruthy();
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ driverProfileId: selected.id }),
    selected.account_id,
  );
  expect(list.mock.calls.map((args) => args[0])).toEqual([selected.id, selected.id]);
  await fireEvent.press(screen.getByText('Example trip'));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/trips/[tripId]',
    params: { tripId: imported.id, driverProfileId: selected.id },
  });
});

test('a refresh failure reaches the importer while preserving successful-save status', async () => {
  list.mockResolvedValueOnce([]).mockRejectedValueOnce(Error('history offline'));
  await render(
    <ThemeProvider value={DefaultTheme}>
      <DriverProfileProvider value={selected}>
        <TripsScreen />
      </DriverProfileProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByText('Load sample trip'));
  expect(
    await screen.findByText('Sample trip saved. Pull to refresh your history.'),
  ).toBeTruthy();
  expect(screen.getByText('Trips could not be loaded')).toBeTruthy();
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/CSV test trip could not be saved/)).toBeNull();
});

test('history shows score values without extra analysis badges', async () => {
  const savedTrip = createCsvTestTrip({ id: 'scored', driverProfileId: selected.id });
  list.mockResolvedValue([
    { ...savedTrip, analysis: { status: 'complete', score: 0 } },
    { ...savedTrip, id: 'insufficient', analysis: { status: 'insufficient-data', score: null } },
    { ...savedTrip, id: 'missing', analysis: null },
  ]);

  await render(
    <ThemeProvider value={DefaultTheme}>
      <DriverProfileProvider value={selected}>
        <TripsScreen />
      </DriverProfileProvider>
    </ThemeProvider>,
  );

  expect(await screen.findByText('0')).toBeTruthy();
  expect(screen.queryByText('Analysis complete')).toBeNull();
  expect(screen.queryByText('Insufficient data')).toBeNull();
  expect(screen.queryByText('No saved analysis')).toBeNull();
  expect(screen.getAllByText('--')).toHaveLength(2);
  expect(screen.getAllByText('Score')).toHaveLength(3);
});


test('recorded trips keep the sample loader available, including under the Imported filter', async () => {
  const sample = createCsvTestTrip({ id: 'recorded', driverProfileId: selected.id });
  list.mockResolvedValue([{ ...sample, source: 'gps', isExample: false }]);
  await render(
    <ThemeProvider value={DefaultTheme}>
      <DriverProfileProvider value={selected}>
        <TripsScreen />
      </DriverProfileProvider>
    </ThemeProvider>,
  );
  expect(await screen.findByText('Load sample trip')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Imported' }));
  expect(screen.getByText('No matching trips')).toBeTruthy();
  expect(screen.getByText('Load sample trip')).toBeTruthy();
});

test('an existing imported trip hides the sample loader even when the Recorded filter is empty', async () => {
  list.mockResolvedValue([createCsvTestTrip({ id: 'imported', driverProfileId: selected.id })]);
  await render(
    <ThemeProvider value={DefaultTheme}>
      <DriverProfileProvider value={selected}>
        <TripsScreen />
      </DriverProfileProvider>
    </ThemeProvider>,
  );
  await screen.findByText('Example trip');
  expect(screen.queryByText('Load sample trip')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: 'Recorded' }));
  expect(screen.getByText('No matching trips')).toBeTruthy();
  expect(screen.queryByText('Load sample trip')).toBeNull();
});
