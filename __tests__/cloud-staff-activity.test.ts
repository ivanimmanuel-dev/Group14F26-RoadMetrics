import {
  checkStaffAccess,
  loadStaffActivity,
  StaffAccessDeniedError,
} from '@/storage/cloud-staff-activity';
import { supabase } from '@/lib/supabase';
jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: jest.fn() }, rpc: jest.fn() },
}));
const session = jest.mocked(supabase.auth.getSession),
  rpc = jest.mocked(supabase.rpc);
const dates = { startDate: '2026-11-19', endDate: '2026-11-19' };
const data = {
  ...dates,
  timeZone: 'America/Toronto',
  trips: 2,
  recordedTrips: 1,
  importedTrips: 1,
  exampleTrips: 0,
  completeAnalyses: 1,
  insufficientAnalyses: 1,
  missingAnalyses: 0,
  reportedPendingTrips: 0,
  reportedFailedTrips: 0,
  unreportedTrips: 1,
  allTripsHaveReports: false,
  failedTrips: null,
};
beforeEach(() => {
  jest.resetAllMocks();
  session.mockResolvedValue({ data: { session: { user: { id: 'owner' } } }, error: null } as never);
  rpc.mockResolvedValue({ data, error: null } as never);
});
test('uses the authorized RPC and preserves unknown failure data', async () => {
  const result = await loadStaffActivity('owner', dates);
  expect(rpc).toHaveBeenCalledWith('staff_activity_totals', {
    start_date: dates.startDate,
    end_date: dates.endDate,
  });
  expect(result.failedTrips).toBeNull();
  expect(result.unreportedTrips).toBe(1);
});
test('rejects stale account identity before requests and after results', async () => {
  await expect(loadStaffActivity('another-owner', dates)).rejects.toBeInstanceOf(
    StaffAccessDeniedError,
  );
  expect(rpc).not.toHaveBeenCalled();
  session
    .mockResolvedValueOnce({ data: { session: { user: { id: 'owner' } } }, error: null } as never)
    .mockResolvedValueOnce({ data: { session: { user: { id: 'other' } } }, error: null } as never);
  await expect(loadStaffActivity('owner', dates)).rejects.toBeInstanceOf(StaffAccessDeniedError);
});
test('access denial and missing deployment remain errors instead of zeroes', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } } as never);
  await expect(loadStaffActivity('owner', dates)).rejects.toBeInstanceOf(StaffAccessDeniedError);
  rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } } as never);
  await expect(loadStaffActivity('owner', dates)).rejects.toThrow('Activity could not be loaded');
});
test.each([
  { ...data, failedTrips: 0 },
  { ...data, trips: -1 },
  { ...data, endDate: '2026-11-20' },
  { ...data, completeAnalyses: 99 },
  { ...data, unreportedTrips: undefined },
])('rejects inconsistent or missing data', async (value) => {
  rpc.mockResolvedValueOnce({ data: value, error: null } as never);
  await expect(loadStaffActivity('owner', dates)).rejects.toThrow('Activity data is unavailable');
});
test('staff entry checks require a boolean server response and reject invalid periods before RPC', async () => {
  rpc.mockResolvedValueOnce({ data: false, error: null } as never);
  expect(await checkStaffAccess('owner')).toBe(false);
  rpc.mockResolvedValueOnce({ data: 'true', error: null } as never);
  await expect(checkStaffAccess('owner')).rejects.toThrow();
  rpc.mockClear();
  await expect(
    loadStaffActivity('owner', { startDate: '2024-01-01', endDate: '2026-11-19' }),
  ).rejects.toThrow('1 to 366');
  expect(rpc).not.toHaveBeenCalled();
});
