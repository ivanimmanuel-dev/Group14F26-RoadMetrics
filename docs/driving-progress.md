# Owned-driver progress calculations (AB#105)

`loadOwnedDriverProgress(profileId, { startDate, endDate, timeZone? })` loads the
selected owned driver's saved trip metadata and current stored analyses.
`calculateDrivingProgress` is the pure equivalent for known saved inputs.
No score is recalculated from readings. No readings are fetched by the metadata
query; existing analysis RPCs supply the current stored result. Four concurrent
analysis reads are allowed, limited to the selected/prior periods and real trips.

Dates use inclusive YYYY-MM-DD display dates and an explicit IANA timezone,
defaulting to America/Toronto. A trip belongs to the local date of its start;
cross-midnight trips are counted once, with their entire duration. The immediately
preceding period has the same number of calendar days, not a fixed elapsed-hour
length. Intl local-date conversion handles Toronto daylight-saving transitions.
Invalid dates/zones or a reversed range fail before data retrieval. Undated saved
trips are counted separately because they cannot be assigned to a period.

## Aggregation and comparison

- Counts use unique trip IDs. Total trip count includes imported examples; their
  count and imported-CSV count are explicit. Examples are excluded from real
  score, event, duration and coverage measures, and an examples-only period has
  its own status. Real imported trips remain eligible.
- Average score is an unweighted arithmetic mean of available, valid complete
  stored scores. Zero is a valid score. Missing, insufficient and invalid complete
  scores have separate counts and never contribute a synthetic zero.
- Event counts sum events in available real-trip analyses, including available
  insufficient-data results. With no available analysis, event counts are null,
  not a claimed zero. Raw counts require the displayed trip/duration context;
  they are not a normalized event rate or proof of improvement.
- Recorded duration sums valid saved-trip start/end durations. Unknown duration
  has its own count. Route/speed coverage is weighted by valid stored analysis
  duration, with contributing trip counts, duration and covered seconds shown.
  Missing coverage/duration is excluded from that denominator; no contributor
  yields null coverage. No unavailable duration is invented.
- Score difference is selected mean minus previous mean. It is unavailable if
  either period is empty, has no real scored trips, or uses different analysis
  policies. Stored version names and full rule parameters are compared; changing
  parameters without changing the version also prevents a misleading comparison.
  Both available means remain visible with their context and version labels.

The loader first verifies the profile belongs to the authenticated owner, scopes
metadata by profile/status, reads all ordered pages, and rechecks the account
after loading. Database RLS remains authoritative. Trip/analysis identity
mismatches or any retrieval failure reject the result; the UI can offer retry.
Returned summaries contain no route coordinates or event evidence. No cached
summary is retained across account/profile changes.

This task supplies calculations and data loading. The Progress screen is AB#106,
the broader verification task is AB#107 and phone acceptance is AB#108. Sharing,
viewer grants, deletion and staff operations are not prerequisites for this
owned-driver calculation and are not changed here.

## Validation

Eleven known-result calculator/loader tests cover totals, zero/missing/insufficient
scores, examples, rule changes, date boundaries (including both Toronto DST
transitions), account changes and failed/mismatched reads. Four actual-reader
tests verify owner/profile predicates, metadata-only requests, pagination and
failure handling. Broader known saved-result verification remains AB#107.

The read-only command below exercised the actual reader against the existing
development project on November 18, 2026. It passed owned-profile loading,
reconciled counts, null empty-period scores, route-free summary output and a
foreign-account rejection. No app records, schema or policies were changed.
Use the private ignored test-account environment from the earlier verification
tools; never commit it or paste credentials into chat.

```sh
node --env-file=.env.verification.local --experimental-strip-types scripts/verify-progress-read.mjs
```

The fixed November demonstration window in this smoke check supports repeatable
verification; the exported calculation/reader accept any valid requested dates.
Controlled fixtures establish exact score/event arithmetic; the live smoke check
establishes integration/ownership, not every possible database snapshot or a UI.
