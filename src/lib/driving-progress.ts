import type { Trip } from '../types/trip';
import type { TripAnalysis } from '../types/driving-analysis';
import { timestampMilliseconds } from './trip-statistics.ts';

export type ProgressTrip = Pick<
  Trip,
  'id' | 'driverProfileId' | 'startedAt' | 'endedAt' | 'status' | 'source' | 'isExample'
>;
type SummaryAnalysis<T> = T extends TripAnalysis
  ? Omit<T, 'events'> & { events: Pick<TripAnalysis['events'][number], 'kind'>[] }
  : never;
export type ProgressAnalysis = SummaryAnalysis<TripAnalysis>;
export interface ProgressEntry {
  trip: ProgressTrip;
  analysis: ProgressAnalysis | null;
}
export interface ProgressDates {
  startDate: string;
  endDate: string;
  timeZone?: string;
}
export interface DatePeriod {
  startDate: string;
  endDate: string;
  dayCount: number;
}
const DAY = 86_400_000;
function dayNumber(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
    throw new Error('Use valid dates in YYYY-MM-DD format.');
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value)
    throw new Error('Use valid dates in YYYY-MM-DD format.');
  return ms / DAY;
}
function dateAt(day: number) {
  const value = new Date(day * DAY).toISOString().slice(0, 10);
  dayNumber(value);
  return value;
}
export function progressPeriods(dates: ProgressDates) {
  const start = dayNumber(dates.startDate),
    end = dayNumber(dates.endDate);
  if (end < start) throw new Error('The end date must be on or after the start date.');
  const timeZone = dates.timeZone ?? 'America/Toronto';
  // Validate the named zone; every trip is grouped by its local calendar date.
  new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
  const dayCount = end - start + 1;
  return {
    timeZone,
    selected: { startDate: dates.startDate, endDate: dates.endDate, dayCount },
    previous: { startDate: dateAt(start - dayCount), endDate: dateAt(start - 1), dayCount },
  };
}
function dateFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (value: string | null) => {
    const ms = timestampMilliseconds(value);
    if (ms === null) return null;
    const parts = formatter.formatToParts(ms);
    const part = (type: string) => parts.find((item) => item.type === type)!.value;
    return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
  };
}
function within(date: string, period: DatePeriod) {
  return date >= period.startDate && date <= period.endDate;
}
const nonnegative = (value: number | null) =>
  value !== null && Number.isFinite(value) && value >= 0;
const coverage = (value: number | null) => nonnegative(value) && value! <= 1;
function policyKey(analysis: ProgressAnalysis) {
  const p = analysis.policy;
  return JSON.stringify([
    p.version,
    p.accelerationThresholdMps2,
    p.brakingThresholdMps2,
    p.speedThresholdKmh,
    p.minimumEventIntervals,
    p.maximumScore,
    p.minimumDurationSeconds,
    p.minimumSpeedCoverage,
    p.pointsPerEvent.acceleration,
    p.pointsPerEvent.braking,
    p.pointsPerEvent['speed-threshold'],
  ]);
}
function summarize(entries: readonly ProgressEntry[], period: DatePeriod) {
  // Exclude example trips from driving results.
  const real = entries.filter((entry) => !entry.trip.isExample);
  const analysed = real.filter(
    (entry): entry is ProgressEntry & { analysis: ProgressAnalysis } => entry.analysis !== null,
  );
  const scored = analysed.filter(
    (entry) =>
      entry.analysis.status === 'complete' &&
      nonnegative(entry.analysis.score) &&
      entry.analysis.score! <= entry.analysis.policy.maximumScore,
  );
  let recordedDurationSeconds = 0,
    unknownDurationTripCount = 0;
  for (const { trip } of real) {
    const start = timestampMilliseconds(trip.startedAt),
      end = timestampMilliseconds(trip.endedAt);
    if (start === null || end === null || end < start) unknownDurationTripCount++;
    else recordedDurationSeconds += (end - start) / 1000;
  }
  function weightedCoverage(field: 'routeCoverage' | 'speedCoverage') {
    let duration = 0,
      covered = 0,
      tripCount = 0;
    for (const { analysis } of analysed) {
      if (
        !nonnegative(analysis.durationSeconds) ||
        analysis.durationSeconds === 0 ||
        !coverage(analysis[field])
      )
        continue;
      duration += analysis.durationSeconds!;
      covered += analysis.durationSeconds! * analysis[field]!;
      tripCount++;
    }
    return {
      tripCount,
      durationSeconds: duration,
      coveredSeconds: covered,
      coverage: duration > 0 ? covered / duration : null,
    };
  }
  const eventCounts = analysed.length
    ? { acceleration: 0, braking: 0, 'speed-threshold': 0 }
    : null;
  for (const { analysis } of analysed)
    for (const event of analysis.events) eventCounts![event.kind]++;
  const keys = [...new Set(analysed.map((entry) => policyKey(entry.analysis)))];
  return {
    ...period,
    tripCount: entries.length,
    realTripCount: real.length,
    exampleTripCount: entries.length - real.length,
    importedTripCount: entries.filter((entry) => entry.trip.source === 'csv').length,
    scoredTripCount: scored.length,
    analysedTripCount: analysed.length,
    missingAnalysisTripCount: real.length - analysed.length,
    insufficientTripCount: analysed.filter((entry) => entry.analysis.status === 'insufficient-data')
      .length,
    invalidScoreTripCount:
      analysed.filter((entry) => entry.analysis.status === 'complete').length - scored.length,
    averageScore: scored.length
      ? scored.reduce((sum, entry) => sum + entry.analysis.score!, 0) / scored.length
      : null,
    eventCounts,
    recordedDurationSeconds,
    unknownDurationTripCount,
    route: weightedCoverage('routeCoverage'),
    speed: weightedCoverage('speedCoverage'),
    ruleVersions: [...new Set(analysed.map((entry) => entry.analysis.policy.version))].sort(),
    mixedRules: keys.length > 1,
    policyKeys: keys,
    status:
      entries.length === 0
        ? 'empty'
        : real.length === 0
          ? 'examples-only'
          : scored.length === 0
            ? 'no-scored-trips'
            : 'available',
  };
}
export function calculateDrivingProgress(
  entries: readonly ProgressEntry[],
  driverProfileId: string,
  dates: ProgressDates,
) {
  const periods = progressPeriods(dates),
    localDate = dateFormatter(periods.timeZone);
  const selected: ProgressEntry[] = [],
    previous: ProgressEntry[] = [];
  let undatedTripCount = 0;
  const unique = new Map<string, ProgressEntry>();
  for (const entry of entries) {
    if (entry.trip.driverProfileId !== driverProfileId)
      throw new Error('Progress data does not match the selected driver.');
    if (
      entry.analysis &&
      (entry.analysis.tripId !== entry.trip.id ||
        entry.analysis.driverProfileId !== driverProfileId)
    ) {
      throw new Error('Stored analysis does not match its trip and driver.');
    }
    unique.set(entry.trip.id, entry);
  }
  for (const entry of unique.values()) {
    if (entry.trip.status !== 'saved') continue;
    const date = localDate(entry.trip.startedAt);
    if (!date) {
      undatedTripCount++;
      continue;
    }
    if (within(date, periods.selected)) selected.push(entry);
    else if (within(date, periods.previous)) previous.push(entry);
  }
  const current = summarize(selected, periods.selected),
    prior = summarize(previous, periods.previous);
  const mixedRules = new Set([...current.policyKeys, ...prior.policyKeys]).size > 1;
  const reason =
    current.tripCount === 0 || prior.tripCount === 0
      ? 'empty-period'
      : !current.scoredTripCount || !prior.scoredTripCount
        ? 'no-scored-trips'
        : mixedRules
          ? 'different-rules'
          : null;
  // Return progress summaries without route or event evidence.
  const { policyKeys: _currentKeys, ...selectedResult } = current;
  const { policyKeys: _priorKeys, ...previousResult } = prior;
  return {
    driverProfileId,
    timeZone: periods.timeZone,
    selected: selectedResult,
    previous: previousResult,
    undatedTripCount,
    comparable: reason === null,
    comparisonUnavailableReason: reason,
    averageScoreChange: reason === null ? current.averageScore! - prior.averageScore! : null,
  };
}

export interface ProgressDependencies {
  currentOwner(): Promise<string>;
  ownsProfile(ownerId: string, driverProfileId: string): Promise<boolean>;
  listTrips(driverProfileId: string): Promise<readonly ProgressTrip[]>;
  getAnalysis(driverProfileId: string, tripId: string): Promise<TripAnalysis | null>;
}
export async function loadDrivingProgress(
  deps: ProgressDependencies,
  driverProfileId: string,
  dates: ProgressDates,
) {
  const periods = progressPeriods(dates),
    localDate = dateFormatter(periods.timeZone);
  const owner = await deps.currentOwner();
  if (!owner || !(await deps.ownsProfile(owner, driverProfileId)))
    throw new Error('Choose a driver profile owned by your account.');
  const trips = await deps.listTrips(driverProfileId);
  if (trips.some((trip) => trip.driverProfileId !== driverProfileId))
    throw new Error('Progress data does not match the selected driver.');
  const entries: ProgressEntry[] = trips.map((trip) => ({ trip, analysis: null }));
  // Bound concurrent reads; only retrieve stored results for the two date periods.
  let cursor = 0;
  async function worker() {
    while (cursor < entries.length) {
      const entry = entries[cursor++],
        date = localDate(entry.trip.startedAt);
      if (
        entry.trip.status !== 'saved' ||
        entry.trip.isExample ||
        !date ||
        (!within(date, periods.selected) && !within(date, periods.previous))
      )
        continue;
      entry.analysis = await deps.getAnalysis(driverProfileId, entry.trip.id);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, entries.length) }, () => worker()));
  if ((await deps.currentOwner()) !== owner)
    throw new Error('The signed-in account changed. Reload progress.');
  return calculateDrivingProgress(entries, driverProfileId, dates);
}
