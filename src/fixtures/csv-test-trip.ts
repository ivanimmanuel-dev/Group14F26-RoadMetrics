import { normalizeSuppliedTripCsv, type CsvTripIdentity } from '../lib/trip-csv.ts';
import { suppliedTripCsv } from './csv-test-trip-data.ts';

export const CSV_TEST_TRIP = {
  version: 'test-trip-2026-09-12-v1',
  filename: 'Test Trip-2026-09-12.csv',
  timeZone: 'America/Toronto',
  utcOffset: '-04:00',
  sha256: 'a2d106ba613ac800d7d6e012298b0465c15966a07ba08a1ce270903be858ba3e',
} as const;

/** Each caller supplies its own owned profile and stable trip identity. */
export function createCsvTestTrip(identity: CsvTripIdentity) {
  return normalizeSuppliedTripCsv(suppliedTripCsv, identity);
}
