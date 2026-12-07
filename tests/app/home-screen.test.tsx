jest.mock('@/lib/background-recording', () => ({ backgroundRecordingEnabled: false }));
jest.mock('@/components/staff-activity-entry', () => () => null);
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import HomeScreen from '../../src/app/index';
import { DeletedTripError } from '@/lib/pending-trip-store';
import { cloudTrips } from '@/storage/cloud-trips';

jest.mock('expo-router', () => ({
  Link: require('react-native').Text,
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: require('react-native').View,
}));
jest.mock('@/components/selected-driver-card', () => () => null);
jest.mock('@/lib/auth', () => ({
  getCurrentDriverProfile: jest.fn(async () => ({
    id: 'driver',
    account_id: 'owner',
    display_name: 'My driver',
  })),
}));
jest.mock('@/storage/cloud-trips', () => ({
  cloudTrips: { saveTrip: jest.fn(async () => undefined) },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'trip-id' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  watchPositionAsync: jest.fn(),
}));

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const watch = jest.mocked(Location.watchPositionAsync);
const granted = { granted: true } as Location.LocationPermissionResponse;

// Native component initialization can be slow on a cold Windows Jest worker.
jest.setTimeout(120_000);

beforeEach(() => {
  jest.clearAllMocks();
  permission.mockResolvedValue(granted);
});
afterEach(async () => {
  await cleanup();
});

async function measureHome() {
  await fireEvent(screen.getByTestId('home-viewport'), 'layout', {
    nativeEvent: { layout: { width: 360, height: 650 } },
  });
}

async function renderHome() {
  const view = await render(<HomeScreen />);
  await measureHome();
  return view;
}

test('Home waits for its viewport before showing the dashboard', async () => {
  await render(<HomeScreen />);
  expect(screen.queryByText('RoadMetrics')).toBeNull();
  await measureHome();
  expect(screen.getByText('RoadMetrics')).toBeTruthy();
});

test('Home shows active recording, hides Start, and cleans up after unmount', async () => {
  const remove = jest.fn();
  watch.mockResolvedValue({ remove });
  const view = await renderHome();
  await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText('Trip in progress')).toBeTruthy();
  expect(screen.queryByText('Start Trip')).toBeNull();
  expect(screen.getByText('Recording')).toBeTruthy();
  expect(screen.getByText(/^Elapsed time: /)).toBeTruthy();
  expect(screen.getByText('Keep your phone secured while driving.')).toBeTruthy();
  expect(screen.queryByText('Start a trip to record your drive.')).toBeNull();
  expect(screen.queryByText('GPS readings')).toBeNull();
  expect(watch).toHaveBeenCalledTimes(1);
  await view.unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('permission denial is shown on Home and allows another Start', async () => {
  permission.mockResolvedValue({ granted: false } as Location.LocationPermissionResponse);
  await renderHome();
  await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText(/Location permission is required/)).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
  expect(watch).not.toHaveBeenCalled();
});

test('watch startup failure is readable and keeps Home inactive', async () => {
  watch.mockRejectedValue(Error('GPS unavailable'));
  await renderHome();
  await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText('GPS unavailable')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
  expect(screen.queryByText('End Trip')).toBeNull();
});

test('Home hides elapsed time on End and returns to idle three seconds after saving', async () => {
  jest.useFakeTimers();
  try {
    watch.mockResolvedValue({ remove: jest.fn() });
    let finishSave!: () => void;
    const saving = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    jest.mocked(cloudTrips.saveTrip).mockReturnValueOnce(saving);

    await renderHome();
    await screen.findByText('No active trip');
    await fireEvent.press(screen.getByText('Start Trip'));
    await screen.findByText('Trip in progress');
    await fireEvent.press(screen.getByText('End Trip'));
    await screen.findByText('Saving trip...');
    expect(screen.queryByText(/^Elapsed time: /)).toBeNull();
    expect(screen.queryByText('Trip saved')).toBeNull();
    expect(screen.getByText('Start Trip')).toBeDisabled();

    await act(async () => {
      finishSave();
    });
    expect(screen.getByText('Trip saved')).toBeTruthy();
    expect(screen.queryByText(/^Elapsed time: /)).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(2999);
    });
    expect(screen.getByText('Trip saved')).toBeTruthy();
    expect(screen.getByText('Start Trip')).toBeEnabled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByText('No active trip')).toBeTruthy();
    expect(screen.getByText('Start Trip')).toBeEnabled();
  } finally {
    await cleanup();
    jest.useRealTimers();
  }
});

test('successful Retry Save changes Home from Save failed to Trip saved', async () => {
  watch.mockResolvedValue({ remove: jest.fn() });
  jest.mocked(cloudTrips.saveTrip).mockRejectedValueOnce(Error('offline'));
  await renderHome();
  await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  await screen.findByText('Trip in progress');
  await fireEvent.press(screen.getByText('End Trip'));
  await screen.findByText('Save failed');
  expect(screen.getByText('Check your connection and retry.')).toBeTruthy();
  expect(screen.queryByText('Unsaved trip summary')).toBeNull();
  expect(screen.queryByText('Start Trip')).toBeNull();
  expect(screen.queryByText('Retry pending saves')).toBeNull();
  await fireEvent.press(screen.getByText('Retry Save'));
  expect(await screen.findByText('Trip saved')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
});

test('Home Retry Save explains permanent deletion and enables a new recording', async () => {
  watch.mockResolvedValue({ remove: jest.fn() });
  jest
    .mocked(cloudTrips.saveTrip)
    .mockRejectedValueOnce(Error('offline'))
    .mockRejectedValueOnce(new DeletedTripError());
  await renderHome();
  await screen.findByText('No active trip');
  await fireEvent.press(screen.getByText('Start Trip'));
  await screen.findByText('Trip in progress');
  await fireEvent.press(screen.getByText('End Trip'));
  await screen.findByText('Save failed');
  await fireEvent.press(screen.getByText('Retry Save'));
  expect(
    await screen.findByText('This trip was deleted. You can start a new recording.'),
  ).toBeTruthy();
  expect(screen.getByText('No active trip')).toBeTruthy();
  expect(screen.getByText('Start Trip')).toBeEnabled();
  expect(screen.queryByText('Retry Save')).toBeNull();
  await fireEvent.press(screen.getByText('Start Trip'));
  expect(await screen.findByText('Trip in progress')).toBeTruthy();
});


test('restored recording shows current elapsed time before the first interval tick', async () => {
  jest.useFakeTimers();
  const initialTime = Date.parse('2026-12-06T12:00:30Z');
  jest.setSystemTime(initialTime);
  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(JSON.stringify({
    id: 'recovered-timer',
    driverProfileId: 'driver',
    startedAt: '2026-12-06T12:00:00Z',
    endedAt: null,
    source: 'gps',
    status: 'interrupted',
    samples: [],
    interruptions: [],
  }));
  watch.mockResolvedValue({ remove: jest.fn() });
  try {
    await renderHome();
    await screen.findByText('Recording interrupted');
    jest.setSystemTime(initialTime + 60_000);
    await fireEvent.press(screen.getByText('Resume Trip'));
    await screen.findByText('Trip in progress');
    expect(screen.getByText('Elapsed time: 1 min 30 sec')).toBeTruthy();
  } finally {
    await cleanup();
    jest.useRealTimers();
  }
});
