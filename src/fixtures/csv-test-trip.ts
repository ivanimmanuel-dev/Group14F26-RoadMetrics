import { normalizeSuppliedTripCsv, type CsvTripIdentity } from '../lib/trip-csv.ts';
import { bundledTripCsv } from './csv-test-trip-data.ts';

export const CSV_TEST_TRIP = {
  version: 'synthetic-trip-v1',
  synthetic: true,
  filename: 'Synthetic Test Trip.csv',
  timeZone: 'America/Toronto',
  utcOffset: '-04:00',
  sha256: 'c4d5682212feabdec1d97d67b6ff2202da2e716f782ec45bbf69803b0843601f',
} as const;

/** Each caller supplies its own owned profile and stable trip identity. */
export function createCsvTestTrip(identity: CsvTripIdentity) {
  return normalizeSuppliedTripCsv(bundledTripCsv, identity);
}
