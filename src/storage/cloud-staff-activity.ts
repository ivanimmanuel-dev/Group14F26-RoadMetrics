import { supabase } from '@/lib/supabase';
import { progressPeriods, type ProgressDates } from '@/lib/driving-progress';

export class StaffAccessDeniedError extends Error {
  constructor() {
    super('Staff access is required to view activity.');
  }
}
const countKeys = [
  'trips',
  'recordedTrips',
  'importedTrips',
  'exampleTrips',
  'completeAnalyses',
  'insufficientAnalyses',
  'missingAnalyses',
  'reportedPendingTrips',
  'reportedFailedTrips',
  'unreportedTrips',
] as const;
type CountKey = (typeof countKeys)[number];
export type StaffActivity = Record<CountKey, number> &
  ProgressDates & {
    timeZone: 'America/Toronto';
    allTripsHaveReports: boolean;
    failedTrips: number | null;
  };
export function validateStaffDates(dates: ProgressDates) {
  if (
    progressPeriods(dates).selected.dayCount > 366 ||
    dates.startDate < '1900-01-01' ||
    dates.endDate > '9999-12-30'
  ) {
    throw Error('Choose an inclusive period of 1 to 366 days.');
  }
}
async function requireOwner(owner: string) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw Error('Activity could not be loaded. Try again.');
  if (!owner || data.session?.user.id !== owner) throw new StaffAccessDeniedError();
}
export async function checkStaffAccess(owner: string): Promise<boolean> {
  await requireOwner(owner);
  const { data, error } = await supabase.rpc('is_staff');
  await requireOwner(owner);
  if (error) throw Error('Staff access could not be checked. Try again.');
  if (typeof data !== 'boolean') throw Error('Staff access could not be checked. Try again.');
  return data;
}
export async function loadStaffActivity(
  owner: string,
  dates: ProgressDates,
): Promise<StaffActivity> {
  validateStaffDates(dates);
  await requireOwner(owner);
  const { data, error } = await supabase.rpc('staff_activity_totals', {
    start_date: dates.startDate,
    end_date: dates.endDate,
  });
  await requireOwner(owner);
  if (error?.code === '42501') throw new StaffAccessDeniedError();
  if (error) throw Error('Activity could not be loaded. Try again.');
  const value = data as Partial<StaffActivity> | null;
  if (
    !value ||
    value.startDate !== dates.startDate ||
    value.endDate !== dates.endDate ||
    value.timeZone !== 'America/Toronto' ||
    countKeys.some((key) => !Number.isSafeInteger(value[key]) || value[key]! < 0) ||
    value.allTripsHaveReports !== (value.unreportedTrips === 0) ||
    (value.unreportedTrips! > 0
      ? value.failedTrips !== null
      : value.failedTrips !== value.reportedFailedTrips) ||
    value.recordedTrips! + value.importedTrips! !== value.trips ||
    value.completeAnalyses! + value.insufficientAnalyses! + value.missingAnalyses! !==
      value.trips ||
    value.reportedPendingTrips! + value.reportedFailedTrips! + value.unreportedTrips! >
      value.trips ||
    value.exampleTrips! > value.trips!
  )
    throw Error('Activity data is unavailable. Try again.');
  return value as StaffActivity;
}
