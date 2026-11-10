# Supplied CSV test trip (AB#76)

`src/fixtures/csv/Test Trip-2026-09-12.csv` is the original attachment on Azure
story #27. It remains byte-for-byte unchanged (36,206 bytes, SHA-256
`a2d106ba613ac800d7d6e012298b0465c15966a07ba08a1ce270903be858ba3e`).
It contains 622 readings, including duplicate timestamps. Rows are never sorted,
deduplicated, interpolated or resampled.

## Timestamp and measurement contract

- The CSV uses month/day/year and a quoted 12-hour timestamp containing a comma.
- Local timestamps are assumed to be America/Toronto on September 12, 2026:
  EDT, UTC-04:00. This is an explicit fixture assumption, not location-based detection.
- Conversion uses UTC arithmetic, independently of the phone/computer's timezone.
  Other dates are rejected because this small fixture converter is not a general
  timezone-aware file uploader.
- The first/last instants are `2026-09-12T19:18:04.000Z` and
  `2026-09-12T19:29:06.000Z`: 662 seconds apart. Maximum speed is 83.7 km/h.
- Trip source is `csv`; each reading retains the original `Speed source` value
  (`gps` in this file) and explicit `km/h` units. Zero stays zero; blank numeric
  measurements stay null. Finite out-of-range measurements remain available for
  the existing quality validator. Invalid numeric text is rejected with its record.
- Sequence is the zero-based source row index. All duplicate/equal observation
  times are retained for the validator to exclude from acceleration as appropriate.
- Callers supply the owned profile and trip identity. Conversion performs no
  authentication, database writes, scoring or event detection.
- `isExample: true` identifies this as test data through the existing saved-trip
  schema; loading and more explicit UI labels belong to task #77.

## Reuse without a native file dependency

`createCsvTestTrip({ id, driverProfileId })` returns a fresh `Trip` with the normal
`TripSample` structure. The app imports a generated TypeScript string rather than
requiring Metro configuration or a new filesystem/asset library.

Run `node scripts/generate-csv-fixture.mjs` to regenerate that string and
`node scripts/generate-csv-fixture.mjs --check` to verify it. The generator refuses
to silently accept changes to the source attachment. Both the original CSV and
the generated string are retained, and tests compare every source byte.

Run converter tests with `node --experimental-strip-types --test tests/trip-csv.test.mjs`.
The parser handles quoted commas/fields, escaped quotes, BOM, CRLF/LF, and missing
measurements. It rejects malformed quoting, wrong headers/field counts, invalid
timestamps, unsupported sources and non-finite numbers instead of dropping rows.
