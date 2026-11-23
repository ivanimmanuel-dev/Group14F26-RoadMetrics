import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';

import SharedTripsScreen from '@/components/trips/shared-trips-screen';
import { router } from 'expo-router';
import { DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import {
  cloudSharedResults,
  type SharedRoutePage,
  type SharedTripPage,
} from '@/storage/cloud-shared-results';

jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: { title: string } }) => {
      const { Text } = require('react-native');
      return <Text accessibilityRole="header">{options.title}</Text>;
    },
  },
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => void | (() => void)) =>
    require('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: require('react-native').View,
}));
jest.mock('@/components/trips/route-map', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: () => <Text>Shared route map</Text> };
});
jest.mock('@/storage/cloud-shared-results', () => ({
  SharedTripPageSize: 50,
  SharedRoutePageSize: 500,
  cloudSharedResults: { listDrivers: jest.fn(), listTrips: jest.fn(), getRoute: jest.fn() },
}));

const service = jest.mocked(cloudSharedResults);
const viewer = { id: 'my-driver', account_id: 'viewer', display_name: 'My driver' };
const driver = {
  id: 'shared-driver',
  displayName: 'Shared driver',
  scope: 'summary_and_route' as const,
};
const summaries: SharedTripPage = {
  scope: 'summary',
  trips: [
    {
      id: 'shared-trip',
      startedAt: '2026-11-19T12:00:00Z',
      endedAt: '2026-11-19T12:01:10Z',
      source: 'gps',
      isExample: false,
      score: 96,
      analysisStatus: 'complete',
      durationSeconds: 70,
    },
  ],
};
const routePage: SharedRoutePage = {
  tripId: 'shared-trip',
  driverProfileId: driver.id,
  source: 'gps',
  startedAt: '2026-11-19T12:00:00Z',
  endedAt: '2026-11-19T12:01:10Z',
  interruptions: [],
  samples: [],
};
const renderScreen = (driverId?: string) => (
  <ThemeProvider value={DefaultTheme}>
    <DriverProfileProvider value={viewer}>
      <SharedTripsScreen driverId={driverId} />
    </DriverProfileProvider>
  </ThemeProvider>
);

jest.setTimeout(120_000);
beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  service.listDrivers.mockResolvedValue([driver]);
  service.listTrips.mockResolvedValue(summaries);
  service.getRoute.mockResolvedValue(routePage);
});
afterEach(async () => {
  await cleanup();
  jest.restoreAllMocks();
});

test('a summary grant shows shared scores without making a route request', async () => {
  const view = await render(renderScreen());
  await fireEvent.press(await screen.findByText(driver.displayName));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/trips/shared/[driverId]',
    params: { driverId: driver.id },
  });
  await view.rerender(renderScreen(driver.id));
  expect(await screen.findByText('96')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Shared by Shared driver' })).toBeTruthy();
  expect(screen.getByText('Summaries only')).toBeTruthy();
  expect(screen.queryByText('View route')).toBeNull();
  expect(service.getRoute).not.toHaveBeenCalled();
});

test('refresh removes a displayed route after scope reduction and clears results after revocation', async () => {
  service.listTrips.mockResolvedValue({
    ...summaries,
    scope: 'summary_and_route',
    trips: [...summaries.trips, { ...summaries.trips[0], id: 'other-trip', score: 82 }],
  });
  await render(renderScreen(driver.id));
  await fireEvent.press((await screen.findAllByText('View route'))[0]);
  expect(await screen.findByText('Shared route map')).toBeTruthy();
  expect(screen.getByText('82')).toBeTruthy();
  await fireEvent.press(screen.getByText('Hide route'));
  expect(screen.queryByText('Shared route map')).toBeNull();
  expect(screen.getByText('82')).toBeTruthy();
  await fireEvent.press((await screen.findAllByText('View route'))[0]);
  expect(await screen.findByText('Shared route map')).toBeTruthy();

  service.listTrips.mockResolvedValue(summaries);
  await fireEvent.press(screen.getByText('Refresh shared results'));
  expect(await screen.findByText('Summaries only')).toBeTruthy();
  expect(screen.queryByText('Shared route map')).toBeNull();

  service.listDrivers.mockResolvedValue([]);
  await fireEvent.press(screen.getByText('Refresh shared results'));
  expect(await screen.findByText('Shared result unavailable')).toBeTruthy();
  expect(screen.queryByText('96')).toBeNull();
});
