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
preserving ownership checks and example labels. No live database migration has
been applied by this change. Verify with an owned driver and a different account.

## Automated checks

Validated on 2026-11-08: 87 Node tests and 19 Jest tests passed (106 total),
with TypeScript and Expo ESLint passing. The Home suite allows extra time for
cold native component initialization on Windows; it contains no timed sleeps.
Database and device results below remain pending. The dependency lockfile is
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

## Phone and live integration checks — pending

These checks require a signed-in demonstration device and configured Supabase.
They have not been executed by the automated controller tests.

| Check | Expected result | Result |
| --- | --- | --- |
| Start twice rapidly while allowing permission | One trip and one active subscription | Pending device test |
| Deny location, then permit and retry | Inactive with explanation, then recording | Pending device test |
| Force GPS startup failure | Readable error and working retry | Pending device test |
| Walk outdoors for 30 seconds, End twice | Ordered real readings, one ID/end, no later readings | Pending device test |
| Leave Home during GPS startup and during recording | No collection after leaving; latest checkpoint recoverable | Pending device test |
| Revoke location permission | Interrupted, buffer retained, End works | Pending device test |
| Background, reopen, resume | Explained gap, same ID, continued sequence | Pending device test |
| Terminate process during recording and reopen | Latest checkpoint, explicit resume or End | Pending device test |
| End with no readings | Empty saved payload, missing speed unavailable | Pending device test |
| Save offline, terminate/reopen, retry online | Same trip and readings once | Pending device/live test |
| Lose upload acknowledgement after server acceptance, retry | One trip and reading set | Pending live RPC test |
| Save/reopen an interrupted trip after migration | Interruption metadata preserved | Pending live database test |
| Attempt reads/writes using another account | Denied by ownership policies | Pending live database test |

Keep device-dependent tasks and stories open until these results are recorded.
