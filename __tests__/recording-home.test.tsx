jest.mock('@/components/staff-activity-entry', () => () => null);
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import HomeScreen from '../src/app/index';
import { DeletedTripError } from '@/lib/pending-trip-store';
import { cloudTrips } from '@/storage/cloud-trips';

jest.mock('expo-router', () => ({
  Link: require('react-native').Text,
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('@/components/pending-trip-saves', () => ({ onSynced }: {
  onSynced: (ids: string[]) => Promise<void>
}) => {
  const { Button } = require('react-native');
  return <Button title="Retry pending saves" onPress={() => onSynced(['trip-id'])} />;
});
jest.mock('@/components/selected-driver-card', () => () => null);
jest.mock('@/lib/auth', () => ({ getCurrentDriverProfile: jest.fn(async () => ({
  id: 'driver', account_id: 'owner', display_name: 'My driver',
})) }));
jest.mock('@/storage/cloud-trips', () => ({ cloudTrips: { saveTrip: jest.fn(async () => undefined) } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'trip-id' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 }, requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })), watchPositionAsync: jest.fn(),
}));

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const watch = jest.mocked(Location.watchPositionAsync);
const granted = { granted: true } as Location.LocationPermissionResponse;

// Native component initialization can be slow on a cold Windows Jest worker.
jest.setTimeout(120_000);

beforeEach(() => { jest.clearAllMocks(); permission.mockResolvedValue(granted); });
afterEach(async () => { await cleanup(); });

test('Home shows active recording, disables Start, and cleans up after unmount', async () => {
  const remove = jest.fn();
  watch.mockResolvedValue({ remove });
  const view = await render(<HomeScreen />);
  await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText('Trip in progress')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeDisabled();
  expect(watch).toHaveBeenCalledTimes(1);
  await view.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('permission denial is shown on Home and allows another Start', async () => {
  permission.mockResolvedValue({ granted: false } as Location.LocationPermissionResponse);
  await render(<HomeScreen />); await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText(/Location permission is required/)).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
  expect(watch).not.toHaveBeenCalled();
});

test('watch startup failure is readable and keeps Home inactive', async () => {
  watch.mockRejectedValue(Error('GPS unavailable'));
  await render(<HomeScreen />); await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText('GPS unavailable')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
  expect(screen.getByText('End Trip')).toBeDisabled();
});

test('successful pending retry changes Home from Save failed to Trip saved', async () => {
  watch.mockResolvedValue({ remove: jest.fn() });
  jest.mocked(cloudTrips.saveTrip).mockRejectedValueOnce(Error('offline'));
  await render(<HomeScreen />); await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  await screen.findByText('Trip in progress');
  await fireEvent.press(screen.getByText('End Trip'));
  await screen.findByText('Save failed');
  expect(screen.getByText('Start Trip')).toBeDisabled();
  await fireEvent.press(screen.getByText('Retry pending saves'));
  expect(await screen.findByText('Trip saved')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
});


test('Home Retry Save explains permanent deletion and enables a new recording', async () => {
  watch.mockResolvedValue({ remove: jest.fn() });
  jest.mocked(cloudTrips.saveTrip).mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(new DeletedTripError());
  await render(<HomeScreen />); await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip')); await screen.findByText('Trip in progress');
  await fireEvent.press(screen.getByText('End Trip')); await screen.findByText('Save failed');
  await fireEvent.press(screen.getByText('Retry Save'));
  expect(await screen.findByText('This trip was deleted. You can start a new recording.')).toBeTruthy();
  expect(screen.getByText('No active trip')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
  expect(screen.queryByText('Retry Save')).toBeNull();
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText('Trip in progress')).toBeTruthy();
});
