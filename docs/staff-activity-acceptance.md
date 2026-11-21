# Staff activity acceptance (AB#115)

Verified against merged staff query PR #44 and screen PR #46 (base 5f129e1). The integration runs only inside a labelled network-isolated PostgreSQL 17 test container, with a fresh database and fictional coordinates. It changes no hosted project, personal trip, or account role.

Run `python scripts/verify-staff-activity-postgres.py` with the dedicated `roadmetrics-task112-db` container described in `staff-activity-totals.md`. This now invokes `verify-staff-owner-flow.mjs` before revoking the synthetic staff account. The Node runner independently checks the container label, network and absence of exposed ports. It must be invoked through the Python runner, which prepares and destroys the database.

## Actual owner flow and totals

The pipeline saves three fictional CSV trips through `save_trip`, reloads their persisted readings under the owner role and uses the actual `startSavedTripAnalysis` calculator/save flow plus `createAnalysisAttemptReports` durable reporting code. No expected analysis outcomes are inserted directly for this cohort. Two trips have 120 seconds and one has only three seconds.

| Observation | Trips | Complete | Insufficient | Missing saved analysis | Latest failed reports | Latest pending reports |
| --- | --- | --- | --- | --- | --- | --- |
| One success, one short trip, controlled replacement failure | 3 | 1 | 1 | 1 | 1 | 0 |
| Retry held while loading the failed trip | 3 | 1 | 1 | 1 | 0 | 1 |
| Retry completes | 3 | 2 | 1 | 0 | 0 | 0 |
| Reanalysis save fails for an already-scored trip | 3 | 2 | 1 | 0 | 1 | 0 |
| Owner reanalysis succeeds while reporting is offline | 3 | 2 | 1 | 0 | 1 (last received report) | 0 |
| Reporting reconnects and flushes | 3 | 2 | 1 | 0 | 0 | 0 |

The existing score stays 100 after the failed replacement. Offline diagnostics do not turn a saved owner analysis into a failure. Queued reports flush after reconnection, the older failed report is superseded, the retry has a distinct ID, trip totals stay stable, all 246 readings remain and a foreign owner cannot read the cohort. The last-received failed report during offline delivery is intentionally not invented as a new authoritative success.

## Authorization and data minimization

The encompassing PostgreSQL runner verifies ordinary and anonymous query denial, direct private-helper denial, no self-promotion/table access, metadata spoofing rejection, administrator-only provisioning, immediate revocation and retained raw-data owner isolation. It asserts the complete response key allowlist, so routes, driver identities and per-trip records cannot appear. Separate fixtures cover missing reporting as unavailable, a previous/current date boundary, empty periods, Toronto daylight saving, retry ordering and deleted-trip totals.

The merged screen/data-adapter tests cover applied dates, loading, unavailable/retry/empty states, denied access, missing reporting, malformed responses, manual refresh and late results after an account change. These app tests were rerun with this acceptance change, alongside owner analysis/reporting regression tests, TypeScript and lint.

## Remaining hosted/phone checks

Local tests use an auth.uid shim and SQL roles, not hosted Supabase Auth/PostgREST. At verification time authenticated probes still returned PGRST202 for `is_staff` and `delete_trip`, so deployment is not confirmed. Do not mark hosted acceptance passed from a PR merge.

After the administrator applies the merged migrations and provisions a dedicated staff test account, confirm the ordinary account has no Staff activity entry and direct navigation is denied, then open Staff activity as staff and check selected dates, retry and missing-report labels against a controlled cohort. Revoke staff and confirm refreshing removes totals. Preserve the existing recording-recovery evidence trip. Record the exact phone build and observations before closing phone acceptance.
