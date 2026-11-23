import type { Trip, TripSample } from '../types/trip';

export const CSV_FIXTURE_TIME_ZONE = 'America/Toronto';
// The bundled September 12, 2026 fixture uses Toronto EDT (UTC-04:00).
const FIXTURE_DATE = '2026-09-12';
const TORONTO_OFFSET_MINUTES = -240;
const HEADERS = ['Timestamp', 'Latitude', 'Longitude', 'Speed (km/h)', 'Speed source'];

export class TripCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TripCsvError';
  }
}

/** Handles quoted commas, escaped quotes and CRLF without sorting or deduplicating. */
function records(csv: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  const text = csv.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += char;
      continue;
    }
    if (char === ',') {
      row.push(field);
      field = '';
      closed = false;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      result.push(row);
      row = [];
      field = '';
      closed = false;
    } else if (char === '"' && field === '' && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new TripCsvError('Malformed CSV quoting.');
      field += char;
    }
  }
  if (quoted) throw new TripCsvError('The CSV contains an unclosed quoted field.');
  if (row.length || field !== '' || closed) {
    row.push(field);
    result.push(row);
  }
  while (result.at(-1)?.length === 1 && result.at(-1)?.[0] === '') result.pop();
  return result;
}

function observedAt(value: string, record: number): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}), (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/.exec(
    value.trim(),
  );
  if (!match)
    throw new TripCsvError(`CSV record ${record}: timestamp must include a date and AM/PM time.`);
  const [, month, day, year, hour, minute, second, meridiem] = match;
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  if (date !== FIXTURE_DATE)
    throw new TripCsvError(
      `CSV record ${record}: expected September 12, 2026 for the documented Toronto offset.`,
    );
  if (+hour < 1 || +hour > 12 || +minute > 59 || +second > 59) {
    throw new TripCsvError(`CSV record ${record}: timestamp has an invalid clock time.`);
  }
  const hours = (+hour % 12) + (meridiem === 'PM' ? 12 : 0);
  return new Date(
    Date.UTC(+year, +month - 1, +day, hours, +minute - TORONTO_OFFSET_MINUTES, +second),
  ).toISOString();
}

function measurement(value: string, column: string, record: number): number | null {
  const text = value.trim();
  if (text === '') return null;
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ||
    !Number.isFinite(Number(text))
  ) {
    throw new TripCsvError(`CSV record ${record}: ${column} must be a finite number or blank.`);
  }
  return Number(text);
}

export interface CsvTripIdentity {
  id: string;
  driverProfileId: string;
}

/** Missing measurements stay null; invalid finite measurements are left for the shared validator. */
export function normalizeSuppliedTripCsv(csv: string, identity: CsvTripIdentity): Trip {
  if (!identity.id.trim() || !identity.driverProfileId.trim())
    throw new TripCsvError('A trip ID and driver profile are required.');
  const [header, ...rows] = records(csv);
  if (
    !header ||
    header.length !== HEADERS.length ||
    !header.every((name, index) => name === HEADERS[index])
  ) {
    throw new TripCsvError(
      'The CSV header must be Timestamp, Latitude, Longitude, Speed (km/h), Speed source.',
    );
  }
  if (!rows.length) throw new TripCsvError('The CSV contains no readings.');
  const samples: TripSample[] = rows.map((row, sequence) => {
    const record = sequence + 2;
    if (row.length !== HEADERS.length)
      throw new TripCsvError(`CSV record ${record}: expected five fields.`);
    const source = row[4].trim();
    if (source !== 'gps' && source !== 'csv')
      throw new TripCsvError(`CSV record ${record}: unsupported speed source.`);
    return {
      sequence,
      observedAt: observedAt(row[0], record),
      latitude: measurement(row[1], 'latitude', record),
      longitude: measurement(row[2], 'longitude', record),
      speed: measurement(row[3], 'speed', record),
      speedUnit: 'km/h',
      source,
      qualityFlags: [],
    };
  });
  const startedAt = samples[0].observedAt,
    endedAt = samples[samples.length - 1].observedAt;
  if (Date.parse(endedAt) < Date.parse(startedAt))
    throw new TripCsvError('The last reading precedes the first reading.');
  return {
    ...identity,
    startedAt,
    endedAt,
    source: 'csv',
    status: 'saved',
    isExample: true,
    interruptions: [],
    samples,
  };
}
