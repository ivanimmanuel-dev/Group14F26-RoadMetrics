import { fireEvent, render, screen } from '@testing-library/react-native';
import RouteMap from '@/components/trips/route-map';
import type { TripRoute } from '@/lib/trip-route';

jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 24, left: 0 }) }));
jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: React.forwardRef((props: Record<string, unknown>, ref: unknown) => (
      <View {...props} ref={ref} testID="route-map" />
    )),
    Marker: () => null,
    Polyline: () => null,
  };
});

const points = [
  { latitude: 43.65, longitude: -79.38 },
  { latitude: 43.66, longitude: -79.39 },
];

test('the saved route preview expands into a zoomable map and closes back to the preview', async () => {
  const route: TripRoute = { points, segments: [points], locatedReadings: 2, hasGaps: false };
  await render(<RouteMap route={route} />);

  expect(screen.getByTestId('route-map')).toHaveProp('zoomEnabled', false);
  await fireEvent.press(screen.getByRole('button', { name: 'Expand route map' }));
  expect(screen.getByRole('header', { name: 'Recorded route' })).toBeTruthy();
  expect(screen.getByTestId('route-map')).toHaveProp('zoomEnabled', true);
  expect(screen.getByTestId('route-map')).toHaveProp('scrollEnabled', true);

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Expand route map' })).toBeTruthy();
});

test('a trip without a route has no expand control', async () => {
  await render(<RouteMap route={{ points: [], segments: [], locatedReadings: 0, hasGaps: false }} />);
  expect(screen.getByText('Route unavailable')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Expand route map' })).toBeNull();
});
