# Deletion acceptance (AB#111)

Checked against merged PRs #34, #39 and #41. Controlled fixtures use fictional coordinates in a disposable, network-isolated PostgreSQL 17 container; no hosted trips were deleted.

## Automated evidence

Run `python scripts/verify-trip-deletion-postgres.py` using the labelled container described in `trip-deletion.md`. The auth shim now includes the email fields required by the merged viewer migrations; this is still not hosted Supabase Auth.

- A route-authorized viewer can read the shared list but cannot delete through either the RPC or direct table requests, or poison another owner's deleted-ID marker.
- Forced cascade failure rolls back the trip, readings, analysis, events, attempt and deletion marker together.
- Confirmed and repeated deletion remove readings, analysis, events and pending attempt reports, while keeping siblings, their attempts, profiles and sharing grants.
- A late terminal attempt report returns false; stale analysis and save requests cannot recreate the removed trip. Real two-connection delete/save and delete/delete races are checked.
- Shared lists exclude the deleted trip and its stale route link returns no route.

Run `node --experimental-strip-types --test tests/trip-deletion.test.mjs tests/pending-trip-store.test.mjs tests/trip-recorder.test.mjs` for device queue, checkpoint, owner isolation, failed cleanup and late acknowledgement checks.

Run `node node_modules/jest/bin/jest.js --runInBand __tests__/trip-deletion-control.test.tsx` for confirmation identity, cancellation, failed deletion/retry, duplicate taps, account changes, navigation after success and stale direct detail links.

## Remaining phone acceptance

After the deletion migration is deployed, use a separate disposable saved trip and preserve the recording-recovery evidence trip. Open its detail and cancel deletion: it must remain. Confirm deletion: return to history, refresh progress and reopen the old detail/analysis links; the deleted trip must remain unavailable and its score must leave aggregates. Confirm another saved trip still opens. A controlled failed request should retain the detail and offer Retry deletion. Do not claim these phone observations until actually performed.

TypeScript and Expo lint are also required. Automated passes support review; they do not close the remaining phone checks.
