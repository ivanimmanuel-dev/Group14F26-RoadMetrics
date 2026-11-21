import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import StaffActivityScreen from '@/components/staff-activity-screen';
import StaffActivityEntry from '@/components/staff-activity-entry';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { checkStaffAccess, loadStaffActivity, StaffAccessDeniedError, type StaffActivity } from '@/storage/cloud-staff-activity';
import { type ProgressDates } from '@/lib/driving-progress';

jest.mock('expo-router', () => ({ Link: require('react-native').Text,
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('@/storage/cloud-staff-activity', () => ({ loadStaffActivity: jest.fn(), checkStaffAccess: jest.fn(),
  StaffAccessDeniedError: class StaffAccessDeniedError extends Error {},
  validateStaffDates: (dates: ProgressDates) => { if (require('@/lib/driving-progress').progressPeriods(dates).selected.dayCount > 366) throw Error('Choose an inclusive period of 1 to 366 days.'); },
}));
const load = jest.mocked(loadStaffActivity), access = jest.mocked(checkStaffAccess);
const profile = { id: 'driver', account_id: 'owner', display_name: 'Private name' };
const known = (dates: ProgressDates): StaffActivity => ({ ...dates, timeZone: 'America/Toronto', trips: 4,
  recordedTrips: 2, importedTrips: 2, exampleTrips: 1, completeAnalyses: 1, insufficientAnalyses: 1, missingAnalyses: 2,
  reportedPendingTrips: 0, reportedFailedTrips: 1, unreportedTrips: 1, allTripsHaveReports: false, failedTrips: null });
const ui = (owner = 'owner') => <DriverProfileProvider value={{ ...profile, account_id: owner }}><StaffActivityScreen /></DriverProfileProvider>;
jest.setTimeout(120_000);
beforeEach(() => { jest.resetAllMocks(); load.mockImplementation(async (_, dates) => known(dates)); access.mockResolvedValue(true); });
afterEach(async () => { await cleanup(); });

test('shows operational aggregates, unavailable failure reporting, and applies dates from Done', async () => {
  await render(ui());
  expect(await screen.findByText('Saved trips: 4')).toBeTruthy();
  expect(screen.getByText('Completed analyses: 1')).toBeTruthy();
  expect(screen.getByText('Insufficient analyses: 1')).toBeTruthy();
  expect(screen.getByText('Reported failed trips: 1')).toBeTruthy();
  expect(screen.getByText('Failure reporting is incomplete. An overall failure count is unavailable.')).toBeTruthy();
  expect(screen.queryByText('Private name')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Activity start date'), '2026-11-01');
  await fireEvent.changeText(screen.getByLabelText('Activity end date'), '2026-11-19');
  await fireEvent(screen.getByLabelText('Activity end date'), 'submitEditing', { nativeEvent: { text: '2026-11-19' } });
  expect(await screen.findByText('2026-11-01 to 2026-11-19 (America/Toronto)')).toBeTruthy();
  expect(load).toHaveBeenLastCalledWith('owner', { startDate: '2026-11-01', endDate: '2026-11-19' });
});
test('invalid periods do not request new totals', async () => {
  await render(ui()); await screen.findByText('Saved trips: 4');
  await fireEvent.changeText(screen.getByLabelText('Activity start date'), '2026-02-30');
  await fireEvent.press(screen.getByText('Show activity'));
  expect(screen.getByText('Use valid dates in YYYY-MM-DD format.')).toBeTruthy(); expect(load).toHaveBeenCalledTimes(1);
});
test('failed load is not empty activity; retry and refresh use current results', async () => {
  load.mockRejectedValueOnce(Error('Offline'));
  await render(ui());
  expect(await screen.findByText('Activity is unavailable. Check your connection and try again.')).toBeTruthy();
  expect(screen.queryByText('No saved activity in this period.')).toBeNull();
  await fireEvent.press(screen.getByText('Retry activity')); await screen.findByText('Saved trips: 4');
  load.mockImplementation(async (_, dates) => ({ ...known(dates), trips: 0, recordedTrips: 0, importedTrips: 0, exampleTrips: 0,
    completeAnalyses: 0, insufficientAnalyses: 0, missingAnalyses: 0, reportedPendingTrips: 0, reportedFailedTrips: 0,
    unreportedTrips: 0, allTripsHaveReports: true, failedTrips: 0 }));
  await fireEvent.press(screen.getByText('Refresh activity'));
  expect(await screen.findByText('No saved activity in this period.')).toBeTruthy();
  expect(screen.queryByText('Saved trips: 4')).toBeNull();
});
test('revocation clears existing totals and denies a direct screen load', async () => {
  await render(ui()); await screen.findByText('Saved trips: 4');
  load.mockRejectedValue(new StaffAccessDeniedError());
  await fireEvent.press(screen.getByText('Refresh activity'));
  expect(await screen.findByText('Staff access is required to view activity.')).toBeTruthy();
  expect(screen.queryByText('Saved trips: 4')).toBeNull();
});
test('a late result from another account is ignored', async () => {
  let finish!: (value: StaffActivity) => void;
  load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockRejectedValue(new StaffAccessDeniedError());
  const view = await render(ui()); const dates = load.mock.calls[0][1];
  await view.rerender(ui('other'));
  await screen.findByText('Staff access is required to view activity.');
  await act(async () => { finish(known(dates)); });
  expect(screen.queryByText('Saved trips: 4')).toBeNull();
});
test('entry is hidden for ordinary accounts, errors and late prior-account access', async () => {
  let finish!: (value: boolean) => void;
  access.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue(false);
  const view = await render(<DriverProfileProvider value={profile}><StaffActivityEntry /></DriverProfileProvider>);
  await view.rerender(<DriverProfileProvider value={{ ...profile, account_id: 'other' }}><StaffActivityEntry /></DriverProfileProvider>);
  await act(async () => { finish(true); }); expect(screen.queryByText('Staff activity')).toBeNull();
  await cleanup(); access.mockResolvedValue(true);
  await render(<DriverProfileProvider value={profile}><StaffActivityEntry /></DriverProfileProvider>);
  expect(await screen.findByText('Staff activity')).toBeTruthy();
});
