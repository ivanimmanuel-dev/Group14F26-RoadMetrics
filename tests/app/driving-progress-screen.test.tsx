import { AccessibilityInfo } from 'react-native';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import DrivingProgressScreen from '@/components/driving-progress-screen';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import {
  calculateDrivingProgress,
  progressPeriods,
  type ProgressDates,
} from '@/lib/driving-progress';
import { PROTOTYPE_ANALYSIS_POLICY } from '@/lib/driving-analysis';
import { loadOwnedDriverProgress } from '@/storage/cloud-driving-progress';
import type { DriverProfile } from '@/lib/auth';

jest.mock('expo-router', () => ({
  Link: require('react-native').Text,
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: require('react-native').View,
}));
jest.mock('@/storage/cloud-driving-progress', () => ({ loadOwnedDriverProgress: jest.fn() }));
const load = jest.mocked(loadOwnedDriverProgress);
const profile = { id: 'driver', account_id: 'owner', display_name: 'Test driver' };
function known(id: string, dates: ProgressDates) {
  const prior = progressPeriods(dates).previous;
  const entries = [dates.startDate, prior.startDate].map((date, i) => ({
    trip: {
      id: String(i),
      driverProfileId: id,
      startedAt: `${date}T12:00:00Z`,
      endedAt: `${date}T12:10:00Z`,
      source: 'gps' as const,
      status: 'saved' as const,
    },
    analysis: {
      tripId: String(i),
      driverProfileId: id,
      policy: PROTOTYPE_ANALYSIS_POLICY,
      durationSeconds: 600,
      routeCoverage: 1,
      speedCoverage: 1,
      status: 'complete' as const,
      score: i === 0 ? 80 : 60,
      events: [],
      deductions: [],
    },
  }));
  return calculateDrivingProgress(entries, id, dates);
}
const ui = (driver: DriverProfile = profile) => (
  <ThemeProvider value={DefaultTheme}>
    <DriverProfileProvider value={driver}>
      <DrivingProgressScreen />
    </DriverProfileProvider>
  </ThemeProvider>
);
jest.setTimeout(120_000);
beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  load.mockReset();
  load.mockImplementation(async (id, dates) => known(id, dates));
});
afterEach(async () => {
  await cleanup();
  jest.restoreAllMocks();
});

test('shows selected driver, both periods, stored measures and applies a requested range', async () => {
  await render(ui());
  await screen.findByLabelText('AVERAGE SCORE 80 out of 100');
  expect(screen.queryByText('Driver: Test driver')).toBeNull();
  expect(screen.getByText('↑ 20 points')).toBeTruthy();
  await fireEvent.press(screen.getByText('Custom'));
  await fireEvent.changeText(screen.getByLabelText('Progress start date'), '2026-11-01');
  await fireEvent.changeText(screen.getByLabelText('Progress end date'), '2026-11-07');
  await fireEvent.press(screen.getByText('Apply dates'));
  await screen.findByText('November 1, 2026 – November 7, 2026');
  expect(load).toHaveBeenLastCalledWith('driver', {
    startDate: '2026-11-01',
    endDate: '2026-11-07',
  });
});
test('Last 30 days applies an inclusive range without opening the date form', async () => {
  await render(ui());
  await screen.findByLabelText('AVERAGE SCORE 80 out of 100');
  expect(progressPeriods(load.mock.calls[0][1]).selected.dayCount).toBe(7);
  await fireEvent.press(screen.getByText('Last 30 days'));
  await screen.findByText('↑ 20 points');
  expect(progressPeriods(load.mock.calls[1][1]).selected.dayCount).toBe(30);
  expect(screen.queryByLabelText('Progress start date')).toBeNull();
});

test('invalid dates show validation without requesting misleading results', async () => {
  await render(ui());
  await screen.findByLabelText('AVERAGE SCORE 80 out of 100');
  await fireEvent.press(screen.getByText('Custom'));
  await fireEvent.changeText(screen.getByLabelText('Progress start date'), '2026-02-30');
  await fireEvent.press(screen.getByText('Apply dates'));
  expect(await screen.findByText('Use valid dates in YYYY-MM-DD format.')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});
test('failed load offers retry and an empty period keeps score unavailable', async () => {
  load
    .mockRejectedValueOnce(Error('Offline'))
    .mockImplementation(async (id, dates) => calculateDrivingProgress([], id, dates));
  await render(ui());
  await screen.findByText('Offline');
  await fireEvent.press(screen.getByText('Retry progress'));
  expect(await screen.findByText('No trips in this period.')).toBeTruthy();
  expect(screen.getByLabelText('AVERAGE SCORE unavailable')).toBeTruthy();
});
test('manual refresh removes a now-deleted trip from displayed totals', async () => {
  await render(ui());
  await screen.findByLabelText('AVERAGE SCORE 80 out of 100');
  load.mockImplementation(async (id, dates) => calculateDrivingProgress([], id, dates));
  await fireEvent.press(screen.getByText('Refresh progress'));
  await screen.findByText('No trips in this period.');
  expect(screen.queryByLabelText('AVERAGE SCORE 80 out of 100')).toBeNull();
});
test('a late result from a previous account/driver cannot appear after selection changes', async () => {
  let resolve!: (value: ReturnType<typeof calculateDrivingProgress>) => void;
  const pending = new Promise<ReturnType<typeof calculateDrivingProgress>>((done) => {
    resolve = done;
  });
  load
    .mockReturnValueOnce(pending)
    .mockImplementation(async (id, dates) => calculateDrivingProgress([], id, dates));
  const view = await render(ui());
  const oldDates = load.mock.calls[0][1];
  await view.rerender(
    ui({ id: 'other-driver', account_id: 'other-owner', display_name: 'Other driver' }),
  );
  await screen.findByText('No trips in this period.');
  await act(async () => {
    resolve(known('driver', oldDates));
    await pending;
  });
  expect(screen.queryByText('Driver: Other driver')).toBeNull();
  expect(screen.queryByLabelText('AVERAGE SCORE 80 out of 100')).toBeNull();
});

test('keyboard Done applies the custom range and closes the date form', async () => {
  await render(ui());
  await screen.findByLabelText('AVERAGE SCORE 80 out of 100');
  await fireEvent.press(screen.getByText('Custom'));
  await fireEvent.changeText(screen.getByLabelText('Progress start date'), '2026-11-01');
  await fireEvent.changeText(screen.getByLabelText('Progress end date'), '2026-11-19');

  await fireEvent(screen.getByLabelText('Progress end date'), 'submitEditing', {
    nativeEvent: { text: '2026-11-19' },
  });
  expect(await screen.findByText('November 1, 2026 – November 19, 2026')).toBeTruthy();
  expect(screen.getByText('↑ 20 points')).toBeTruthy();
  expect(screen.queryByLabelText('Progress start date')).toBeNull();
});

test('phone progress durations are readable while stored comparison values remain exact', async () => {
  load.mockImplementation(async (id, dates) => {
    const result = known(id, dates);
    result.selected.recordedDurationSeconds = 26.987000000000002;
    result.selected.route.durationSeconds = 26.987000000000002;
    result.selected.speed.coveredSeconds = 0;
    return result;
  });
  await render(ui());
  await screen.findByLabelText('AVERAGE SCORE 80 out of 100');
  expect(screen.getByText('0 hr 0 min')).toBeTruthy();
  expect(screen.queryByText(/26.987000/)).toBeNull();
  expect(screen.getByText('↑ 20 points')).toBeTruthy();
});
