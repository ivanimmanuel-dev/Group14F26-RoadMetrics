# Owned trip deletion (AB#109)

This task adds the cloud deletion service. The confirmation screen belongs to AB#110 and broader user-flow acceptance belongs to AB#111; those follow after their prerequisites merge.

`cloudTrips.deleteTrip(driverProfileId, tripId, expectedOwnerId?)` calls the owner-checked `delete_trip` RPC. Only a saved trip belonging to the signed-in account and supplied profile can be removed. Existing foreign-key cascades remove readings, analysis and driving events in the same transaction. Failed cascades roll back the trip and deletion marker together. Repeating a confirmed deletion, including a second request already waiting on the first deletion, succeeds without changing another trip or its driver profile.

A private, RLS-protected table retains only the account, profile and deleted trip IDs. It contains no route, timestamps, readings or scores, and is not in a Data API exposed schema. Owner-only insert policies prevent marking another account's trip. Before/after trip-write triggers reject stale saves, including saves that were already waiting on a concurrent delete. Analysis cannot recreate a missing parent trip. All functions use SECURITY INVOKER; no service key is added to the app.

After server confirmation, local cleanup marks that account/trip ID as deleted, removes only its matching pending save and completed recording checkpoint, and releases only its matching completed recording lock. Other accounts, profiles, trips and active recordings remain intact. A failed remote deletion leaves local drafts untouched. A save rejected with the specific PT410 deleted-trip response clears its matching completed checkpoint and pending draft, records the local retired ID and reports removal separately from successful saves. Home also handles this permanent response separately: its own Retry Save clears the ended trip without rewriting a failed checkpoint, shows that the trip was deleted and enables a new recording. If device cleanup fails, it keeps an in-memory cleanup retry without adding another failed checkpoint. Ordinary network, authorization and other server errors retain drafts. Cleanup failures can be retried, including a persisted marker with a draft removal failure. If local cleanup fails after server deletion, retry the same deletion to finish cleanup. The optional expected account check prevents a stale screen from deleting after an account switch.

## Deployment

After review/merge, apply `20261119015417_owned_trip_deletion.sql` through the normal database migration process before enabling AB#110's UI. This change has not been applied to the hosted project. Local database tests use PostgreSQL with an auth.uid shim and authenticated roles; they do not replace hosted Supabase Auth or phone acceptance checks.

## Verification

- `node --experimental-strip-types --test tests/trip-deletion.test.mjs tests/pending-trip-store.test.mjs tests/trip-recorder.test.mjs`
- `node node_modules/jest/bin/jest.js --runInBand`
- `node node_modules/typescript/bin/tsc --noEmit`
- `node node_modules/expo/bin/cli lint`

For migration/RLS and concurrent-write verification, start a disposable container with `docker run --name roadmetrics-task109-db --label roadmetrics.task=109 --network none -e POSTGRES_HOST_AUTH_METHOD=trust -d postgres:17`, wait for `pg_isready -U postgres`, then run `python scripts/verify-trip-deletion-postgres.py`. The script rejects unrelated/networked containers, creates a fresh dedicated test database and drops that database afterward. It checks ownership, foreign marker insertion, rollback, cascades, idempotency, stale saves/analysis, real two-connection delete/save and delete/delete races. Stop and remove only this disposable container when finished.
