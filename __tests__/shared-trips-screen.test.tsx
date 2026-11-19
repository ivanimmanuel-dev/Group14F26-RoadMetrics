import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';

import SharedTripsScreen from '@/app/trips/shared';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { cloudSharedResults, type SharedRoutePage, type SharedTripPage } from '@/storage/cloud-shared-results';

jest.mock('expo-router', () => ({
  Link: require('react-native').Text,
  useFocusEffect: (callback: () => void | (() => void)) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('@/components/trips/route-map', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: () => <Text>Shared route map</Text> };
});
jest.mock('@/storage/cloud-shared-results', () => ({
  SharedTripPageSize: 50, SharedRoutePageSize: 500,
  cloudSharedResults: { listDrivers: jest.fn(), listTrips: jest.fn(), getRoute: jest.fn() },
}));

const service = jest.mocked(cloudSharedResults);
const viewer = { id: 'my-driver', account_id: 'viewer', display_name: 'My driver' };
const driver = { id: 'shared-driver', displayName: 'Shared driver', scope: 'summary_and_route' as const };
const summaries: SharedTripPage = { scope: 'summary', trips: [{
  id: 'shared-trip', startedAt: '2026-11-19T12:00:00Z', endedAt: '2026-11-19T12:01:10Z',
  source: 'gps', isExample: false, score: 96, analysisStatus: 'complete', durationSeconds: 70,
}] };
const routePage: SharedRoutePage = {
  tripId: 'shared-trip', driverProfileId: driver.id, source: 'gps',
  startedAt: '2026-11-19T12:00:00Z', endedAt: '2026-11-19T12:01:10Z',
  interruptions: [], samples: [],
};
const openScreen = () => render(<DriverProfileProvider value={viewer}><SharedTripsScreen /></DriverProfileProvider>);

jest.setTimeout(120_000);
beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  service.listDrivers.mockResolvedValue([driver]);
  service.listTrips.mockResolvedValue(summaries);
  service.getRoute.mockResolvedValue(routePage);
});
afterEach(async () => { await cleanup(); jest.restoreAllMocks(); });

test('a summary grant shows shared scores without making a route request', async () => {
  await openScreen();
  await fireEvent.press(await screen.findByText(driver.displayName));
  expect(await screen.findByText('Score 96')).toBeTruthy();
  expect(screen.getByText('Summaries only')).toBeTruthy();
  expect(screen.queryByText('View route')).toBeNull();
  expect(service.getRoute).not.toHaveBeenCalled();
});

test('refresh removes a displayed route after scope reduction and clears results after revocation', async () => {
  service.listTrips.mockResolvedValue({ ...summaries, scope: 'summary_and_route' });
  await openScreen();
  await fireEvent.press(await screen.findByText(driver.displayName));
  await fireEvent.press(await screen.findByText('View route'));
  expect(await screen.findByText('Shared route map')).toBeTruthy();

  service.listTrips.mockResolvedValue(summaries);
  await fireEvent.press(screen.getByText('Refresh shared results'));
  expect(await screen.findByText('Summaries only')).toBeTruthy();
  expect(screen.queryByText('Shared route map')).toBeNull();

  service.listDrivers.mockResolvedValue([]);
  await fireEvent.press(screen.getByText('Refresh shared results'));
  expect(await screen.findByText('Shared result unavailable')).toBeTruthy();
  expect(screen.queryByText('Score 96')).toBeNull();
});
