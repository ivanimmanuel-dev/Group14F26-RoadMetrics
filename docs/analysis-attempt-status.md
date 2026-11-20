# Retained analysis attempts (AB#113)

Each saved-trip analysis run has a UUID and an owner-scoped, durable diagnostic report. States are pending, complete, insufficient-data and failed. Failed reports contain only an allowlisted category: connection, access, load-failed, calculation-failed or save-failed. Raw exception text, locations, readings and credentials are never included in these reports.

Reporting is independent of the score replacement transaction. A failed replacement preserves the previously stored successful analysis and records a failed attempt separately. The normal retry runs analysis again with a new attempt identity. Fast successful attempts may reach the server as terminal states without a separately observed pending state. A missing attempt record means unreported/unknown, not a confirmed failure or zero failures. Existing trips are not backfilled with invented attempt outcomes.

## Offline and account behavior

Reports are persisted before asynchronous upload. The same account replays them when the signed-in app returns to the foreground, every 30 seconds while active, and through Retry pending saves. Reporting never re-saves a trip or recalculates its score. A slow reporting request does not block analysis. A late acknowledgement removes a local report only when its exact stored snapshot still matches; it cannot erase a newer terminal state. Reports survive app termination and wait while a different account is signed in.

A persistent per-account device clock orders retries across reopening and backward local clock changes. `started_at` is client-reported attempt chronology; `reported_at` is server receipt time. Across devices, client clock skew can affect the apparent ordering. These records are diagnostic owner reports, not trusted proof of processing or a staff authorization source. Actual completed/insufficient analysis counts must come from stored `trip_analysis`, independently of attempt state. Local storage failures or a killed process before terminal persistence can leave an unknown/pending outcome; staff views must label unavailable reporting rather than infer success or zero failures.

## Database contract

`analysis_attempts` retains one row per attempt. Select the latest reported attempt per trip by `started_at DESC, id DESC` for the current diagnostic status; do not count historical failed attempts as current failures after a later successful retry. Keep historical failure counts separate if needed. Replaying the same UUID is idempotent. A terminal state cannot be downgraded by a delayed pending report. The immutable UUID/trip/start association prevents a replay from moving an attempt to another trip.

The reporting RPC requires an owned driver profile and a saved trip, uses SECURITY INVOKER, and has no anonymous execute grant. RLS independently restricts rows to the owner. It locks the trip during reporting, and attempt rows reference it with ON DELETE CASCADE. Missing/deleted trip reports return false and are removed locally without recreating a trip or analysis. Foreign ownership errors are retained for retry and cannot write another account's data. No staff access is added here; AB#112 supplies server-controlled staff authorization and aggregates after this prerequisite merges.

## Deployment and verification

After review/merge, apply `20261120025010_analysis_attempt_status.sql` before using the updated app. No hosted schema changes were made during implementation. Until deployed, the existing owner analysis flow still works and reports remain queued locally.

Run `node --experimental-strip-types --test tests/analysis-attempts.test.mjs tests/saved-trip-analysis.test.mjs`, the full Jest suite, TypeScript and Expo lint. For real migration/RLS tests, start `docker run --name roadmetrics-task113-db --label roadmetrics.task=113 --network none -e POSTGRES_HOST_AUTH_METHOD=trust -d postgres:17`, wait for PostgreSQL readiness, then run `python scripts/verify-analysis-attempts-postgres.py`. It rejects unrelated/networked containers, uses a fresh disposable database and drops it afterward. Stop this container after testing.

The database checks cover owner/foreign access, replay and late pending reports, distinct retry identities, current-status selection, safe category validation, saved score preservation, deletion cascades and missing-trip reports. Local role simulation and automated foreground/background checks do not constitute hosted Supabase Auth or phone acceptance. Staff provisioning/count/permission acceptance remains AB#112/114/115.
