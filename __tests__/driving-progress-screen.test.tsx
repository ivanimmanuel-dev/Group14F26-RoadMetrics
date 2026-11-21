import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import DrivingProgressScreen from '@/components/driving-progress-screen';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { calculateDrivingProgress, progressPeriods, type ProgressDates } from '@/lib/driving-progress';
import { PROTOTYPE_ANALYSIS_POLICY } from '@/lib/driving-analysis';
import { loadOwnedDriverProgress } from '@/storage/cloud-driving-progress';
import type { DriverProfile } from '@/lib/auth';

jest.mock('expo-router', () => ({ Link: require('react-native').Text,
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('@/storage/cloud-driving-progress', () => ({ loadOwnedDriverProgress: jest.fn() }));
const load = jest.mocked(loadOwnedDriverProgress);
const profile = { id: 'driver', account_id: 'owner', display_name: 'Test driver' };
function known(id: string, dates: ProgressDates) {
  const prior = progressPeriods(dates).previous;
  const entries = [dates.startDate, prior.startDate].map((date, i) => ({
    trip: { id: String(i), driverProfileId: id, startedAt: `${date}T12:00:00Z`, endedAt: `${date}T12:10:00Z`, source: 'gps' as const, status: 'saved' as const },
    analysis: { tripId: String(i), driverProfileId: id, policy: PROTOTYPE_ANALYSIS_POLICY,
      durationSeconds: 600, routeCoverage: 1, speedCoverage: 1, status: 'complete' as const, score: i === 0 ? 80 : 60, events: [], deductions: [] },
  }));
  return calculateDrivingProgress(entries, id, dates);
}
const ui = (driver: DriverProfile = profile) => <DriverProfileProvider value={driver}><DrivingProgressScreen /></DriverProfileProvider>;
jest.setTimeout(120_000);
beforeEach(() => { load.mockReset(); load.mockImplementation(async (id, dates) => known(id, dates)); });
afterEach(async () => { await cleanup(); });

test('shows selected driver, both periods, stored measures and applies a requested range', async () => {
  await render(ui()); await screen.findByText('Average score: 80.0');
  expect(screen.getByText('Driver: Test driver')).toBeTruthy();
  expect(screen.getByText('Previous period')).toBeTruthy(); expect(screen.getByText('Average score: 60.0')).toBeTruthy();
  expect(screen.getByText('Average score change: +20.0 points')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Progress start date'), '2026-11-01');
  await fireEvent.changeText(screen.getByLabelText('Progress end date'), '2026-11-07');
  await fireEvent.press(screen.getByText('Show progress'));
  await screen.findByText('2026-11-01 to 2026-11-07');
  expect(load).toHaveBeenLastCalledWith('driver', { startDate: '2026-11-01', endDate: '2026-11-07' });
});
test('invalid dates show validation without requesting misleading results', async () => {
  await render(ui()); await screen.findByText('Average score: 80.0');
  await fireEvent.changeText(screen.getByLabelText('Progress start date'), '2026-02-30');
  await fireEvent.press(screen.getByText('Show progress'));
  expect(await screen.findByText('Use valid dates in YYYY-MM-DD format.')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});
test('failed load offers retry and an empty period keeps score unavailable', async () => {
  load.mockRejectedValueOnce(Error('Offline')).mockImplementation(async (id, dates) => calculateDrivingProgress([], id, dates));
  await render(ui()); await screen.findByText('Offline');
  await fireEvent.press(screen.getByText('Retry progress'));
  expect(await screen.findAllByText('No trips in this period.')).toHaveLength(2);
  expect(screen.getAllByText('Average score: Unavailable')).toHaveLength(2);
});
test('manual refresh removes a now-deleted trip from displayed totals', async () => {
  await render(ui()); await screen.findByText('Average score: 80.0');
  load.mockImplementation(async (id, dates) => calculateDrivingProgress([], id, dates));
  await fireEvent.press(screen.getByText('Refresh progress'));
  await screen.findAllByText('No trips in this period.');
  expect(screen.queryByText('Average score: 80.0')).toBeNull();
});
test('a late result from a previous account/driver cannot appear after selection changes', async () => {
  let resolve!: (value: ReturnType<typeof calculateDrivingProgress>) => void;
  const pending = new Promise<ReturnType<typeof calculateDrivingProgress>>(done => { resolve = done; });
  load.mockReturnValueOnce(pending).mockImplementation(async (id, dates) => calculateDrivingProgress([], id, dates));
  const view = await render(ui());
  const oldDates = load.mock.calls[0][1];
  await view.rerender(ui({ id: 'other-driver', account_id: 'other-owner', display_name: 'Other driver' }));
  await screen.findAllByText('No trips in this period.');
  await act(async () => { resolve(known('driver', oldDates)); await pending; });
  expect(screen.getByText('Driver: Other driver')).toBeTruthy();
  expect(screen.queryByText('Average score: 80.0')).toBeNull();
});


test('keyboard Done applies the phone test range and clears the pending-date notice', async () => {
  await render(ui()); await screen.findByText('Average score: 80.0');
  await fireEvent.changeText(screen.getByLabelText('Progress start date'), '2026-11-01');
  await fireEvent.changeText(screen.getByLabelText('Progress end date'), '2026-11-19');
  expect(screen.getByText('Dates changed. Tap Show progress or Done to apply them.')).toBeTruthy();
  await fireEvent(screen.getByLabelText('Progress end date'), 'submitEditing', { nativeEvent: { text: '2026-11-19' } });
  expect(await screen.findByText('2026-11-01 to 2026-11-19')).toBeTruthy();
  expect(screen.getByText('Comparison uses the preceding 19 calendar days.')).toBeTruthy();
  expect(screen.queryByText('Dates changed. Tap Show progress or Done to apply them.')).toBeNull();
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
  expect(await screen.findByText('Recorded duration: 27.0 s · Unknown duration: 0 trips')).toBeTruthy();
  expect(screen.getByText(/27.0 s analysed/)).toBeTruthy();
  expect(screen.getByText(/\(1 trips, 0\.0 usable seconds\)/)).toBeTruthy();
  expect(screen.queryByText(/26.987000/)).toBeNull();
  expect(screen.getByText('Average score change: +20.0 points')).toBeTruthy();
});
