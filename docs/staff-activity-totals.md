# Staff authorization and activity totals (AB#112)

## Authorization and deployment

After review and merge, apply `20261121035403_staff_activity_totals.sql` through the normal migration process, after the merged analysis-attempt migration. No hosted schema or account privilege has been changed by this task.

A trusted database administrator provisions a dedicated verified RoadMetrics test account. Create/sign in to that account normally first, then independently verify its UUID in Auth and its `public.accounts` row. In the administrator SQL editor only, substitute that exact UUID:

```sql
INSERT INTO roadmetrics_private.staff_accounts(account_id)
VALUES ('<verified-test-account-uuid>'::uuid)
ON CONFLICT (account_id) DO NOTHING;
```

To remove access immediately, run as administrator:

```sql
DELETE FROM roadmetrics_private.staff_accounts
WHERE account_id = '<verified-test-account-uuid>'::uuid;
```

There is no app endpoint for promotion. The private allowlist has RLS and no anonymous/authenticated table privileges or client policies. Editable profile data and JWT user/app metadata are not consulted. Each query checks the current database allowlist, so revocation does not wait for token refresh. `public.is_staff()` returns only the caller's own access flag; a hidden entry is not the security boundary.

The public RPCs use SECURITY INVOKER. Their private implementations use SECURITY DEFINER because cross-account aggregation and the protected allowlist cannot be read through ordinary owner RLS. Both private functions pin an empty search path, qualify relations and check the caller identity; aggregate access checks authorization before querying totals. PUBLIC/anon execution is revoked. Staff membership does not broaden raw trip, reading, driver, route or analysis policies. Keep `roadmetrics_private` outside exposed Data API schemas.

## Query contract

Call `staff_activity_totals` with `start_date` and `end_date` as inclusive dates, for example:

```ts
const { data, error } = await supabase.rpc('staff_activity_totals', {
  start_date: '2026-11-01', end_date: '2026-11-19',
});
```

The window is 1 to 366 calendar days in America/Toronto. Invalid/null/infinite or reversed dates are rejected. The indexed, half-open UTC bounds honor daylight-saving changes. The query counts currently saved trips by their trip start date, across all accounts, not by upload or analysis receipt date. Trips lacking a start date or not in saved state are excluded. Deleted trips leave these totals. Example imports are included as operational activity and separately counted; these are not driving-quality measures.

The response contains only dates, timezone and aggregate counts: `trips`, `recordedTrips` (GPS), `importedTrips` (CSV), `exampleTrips`, `completeAnalyses`, `insufficientAnalyses`, `missingAnalyses`, `reportedPendingTrips`, `reportedFailedTrips`, `unreportedTrips`, `allTripsHaveReports` and nullable `failedTrips`. No identities, emails, profiles, per-trip values, scores, events or coordinates are returned.

Saved analysis outcomes come from `trip_analysis`. Latest attempt diagnostics come separately from `analysis_attempts`, ordered per trip by client `started_at DESC, id DESC`. A newer retry replaces an old failed attempt in these counts; an old saved score may coexist with a failed reanalysis. A reported success never manufactures a saved result. These are current outcomes for the selected trip cohort, not a historical count of every attempt.

Attempt diagnostics are client-reported and can be missing, offline or affected by cross-device clock skew; they are not authoritative backend processing telemetry. `reportedFailedTrips` is the number of latest received failed reports. `failedTrips` is null whenever any trip has no report, so the UI must show unavailable/incomplete reporting rather than turn missing reports into zero failures. `allTripsHaveReports` describes report coverage only, not verified delivery or completeness of future updates. Pending reports remain separately visible. An empty period returns zero activity. Network, authorization or missing-migration errors must stay errors, not zero-activity results. The staff screen is AB#114, after this PR merges.

## Verification

Create only the dedicated disposable test container:

```text
docker run --name roadmetrics-task112-db --label roadmetrics.task=112 --network none -e POSTGRES_HOST_AUTH_METHOD=trust -d postgres:17
python scripts/verify-staff-activity-postgres.py
```

Wait for `pg_isready -U postgres` before the script. The runner verifies label/network/no ports, applies every migration to a fresh dedicated database and drops it afterward. It checks ordinary/anonymous/direct-helper denial, self-promotion and metadata spoofing, cross-owner aggregate-only data, raw-owner RLS preservation, actual versus reported results, unknown reporting, retry replacement, deletion, empty/invalid periods, the 25-hour Toronto fall-back day, and immediate staff revocation. It also checks the new table RLS and function privileges/search paths locally. These catalog checks are not a hosted Supabase Advisor audit; local tests use an auth.uid shim rather than hosted Supabase Auth. TypeScript and Expo lint are required too. No hosted staff account is promoted automatically.
