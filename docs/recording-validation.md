# Recording, recovery, and data quality

## Implementation scope

PR #5 covers Leslie's AB#19, AB#20, AB#27, AB#38 and tasks AB#44, AB#45,
AB#46, AB#48, AB#49, AB#50, AB#56. The storage API comes from the merged PR #4.

One recorder owns one foreground subscription. Start is locked synchronously before
any asynchronous operation. A generation token invalidates callbacks after End,
backgrounding, leaving Home, permission loss, errors, or teardown. A subscription
that resolves after cancellation is immediately removed. Permission checks run
every two seconds during recording and when the app becomes active; watcher
errors also interrupt collection. Background collection is intentionally disabled.
The driver explicitly resumes an interrupted journey after access/permission checks.

The first permitted session creates its UUID before collection begins. Readings
retain observation timestamps, contiguous sequence numbers, coordinates, source,
and m/s units. Negative/unavailable native speed is stored as null, including
when coordinates are usable. Zero speed remains zero. End removes the watcher
and invalidates its callbacks before taking the end time. Repeated End reuses
the original ID/end time and in-flight save.

## Durable checkpoint policy

The full session is checkpointed after startup, every accepted reading, and each
interruption. AsyncStorage writes are serialized, including across Home remounts.
Process termination can lose observations still awaiting a disk acknowledgement;
the latest acknowledged checkpoint is the recovery boundary. The unknown period
starts at its last retained observation (or original start for an empty session).
Reopening never automatically resumes location collection. A checkpoint failure
stops collection and exposes an error while retaining the memory buffer.

Checkpoints are scoped to both account and driver profile, and normal access checks
precede Start/Resume and save. A finalized checkpoint is retained until the existing
pending/cloud save service confirms success. Offline or lost-acknowledgement retries
reuse the original UUID and reading sequence. The existing save RPC is transactional
and replaces the same ID/readings; it must never create a second trip for a retry.

## Data quality policy and units

Source sample arrays are not mutated by validation. Quality annotations identify
invalid coordinates, unavailable/negative/non-finite speed, and unusable times.
Adjacent readings qualify for route continuity only when coordinates and timestamps
are valid, time increases, sequences are contiguous, and the interval is at most
10 seconds (inclusive). Explicit interruptions exclude intersecting intervals.
Acceleration additionally requires valid speed at both endpoints. Consumers must
convert km/h to m/s before calculating acceleration; the validator only identifies
eligible intervals and does not generate driving events.

Route coverage is the union of eligible time intervals, clipped to the trip's
start/end, divided by elapsed trip time. Overlapping intervals after a clock reversal
are counted once. Empty positive-duration recordings have 0% coverage; missing or
zero duration has unavailable coverage. Missing speed does not erase route coverage.
Intervals expose sequence references, seconds, eligibility, and reasons for future
route rendering and event detection. Home summaries and saved-trip details show
coverage and interruption counts.

## Required database setup

Apply `202611080002_trip_interruptions.sql` through the project's normal Supabase
migration process before validating cloud interruption round trips. It adds an
array-valued `trips.interruptions` column and updates the existing atomic save RPC,
preserving ownership checks and example labels. The migration was applied and its round-trip behavior verified on November 8. Verify with an owned driver and a different account.

## Automated checks

Validated on 2026-11-08: 87 Node tests and 19 Jest tests passed (106 total),
with TypeScript and Expo ESLint passing. The Home suite allows extra time for
cold native component initialization on Windows; it contains no timed sleeps.
Database and phone observations are recorded below. The dependency lockfile is
compact JSON to fit the publishing review limit; team dependency data is retained
with only the existing PR's Expo Location dependency added.

Run `node --experimental-strip-types --test tests/*.test.mjs`, `npm test -- --runInBand`,
`npm run lint`, and `npx tsc --noEmit`.

The recorder tests cover repeated taps, permission denial/rejection, watcher
rejection, late watcher completion, leaving Home, stale errors, empty and partial
buffers, permission loss, process recovery, checkpoint errors, offline saves,
and lost upload acknowledgements. Existing pending-store tests check account
isolation, overlapping writes, draft retention, and retries after reopening.
Quality tests include the 10-second boundary, invalid/missing readings, duplicate
and reversed timestamps, gaps, sequence discontinuities, and interruption markers.

## Verification results - November 8, 2026

- 87 Node tests and 19 Jest tests passed. TypeScript and Expo lint passed again after the GPS sampling change.
- The interruption migration was applied to the test project. The recorder and pending-save modules passed 73 live assertions using controlled GPS observations and two authenticated accounts. Fresh reads preserved trip identity, profile, timestamps, ordered readings, units, missing values, flags and interruptions. Repeated saves retained one trip and reading set; cross-account reads and writes remained blocked. Temporary fixtures were removed.
- On Android, the five-metre distance filter produced only one reading during an indoor recording. With distanceInterval set to zero, the saved trip details showed six readings over eight seconds, 0.7 km/h maximum speed, 61% route coverage and no unusable intervals. The one-second minimum request interval remains in place.
- Ivan confirmed outdoor GPS accuracy and the background / Interrupted / Resume / End / reopen flow on his phone.
- The earlier phone offline-save check retained a draft while offline and saved it after reconnecting. The updated controller also passes automated retry, reopening and lost-acknowledgement checks.

The 61% figure measures eligible time coverage, not location accuracy. The short indoor trip has time before the first and after the last reading.

## Pending-save retry regression

The combined retry flow exposed a stale recorder checkpoint after a successful upload. The fix clears only the matching ended checkpoint in the shared upload path and acknowledges the saved trip on Home. Retrying from Trips therefore also works before Home mounts again.

Latest local checks: 93 Node tests and 22 Jest tests passed, with lint and TypeScript passing. Regression coverage includes successful and partial retries, reopening, unrelated active recordings and account changes. These checks use controlled storage/upload implementations; the earlier 73 live database assertions were not rerun for this local-state change.

## Device verification

Task #57 passed: Ivan confirmed the saved GPS trip retained its displayed times, reading count and maximum speed after closing and reopening the app. Task #57 and story #21 are Done. The earlier live tests checked identity, ordered samples and measurement preservation with controlled observations.

Permission denial/revocation and process termination/recovery are covered by automated tests. They have not been separately confirmed on the phone. Additional device checks should include these cases and an offline save of a GPS trip.
