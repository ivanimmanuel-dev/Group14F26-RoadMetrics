# Recording recovery acceptance review (AB#116)

Reviewed merged main `8bc6a2d` against story 38 on November 18, 2026. The recorder,
checkpoint and existing pending/cloud save services are already implemented.
No new recording or saving implementation is required for the reviewed behavior.

| Story requirement | Existing implementation and automated evidence |
| --- | --- |
| Stable trip, driver, start and reading order | `createTripRecorder` creates identity once; scoped checkpoints preserve it. Existing termination/retry tests plus the new complete retained-data End test verify IDs, start, sample sequence, units, null/zero speeds and owner-bound saving. |
| Durable checkpoint policy | Startup, each accepted sample and interruptions enqueue serialized full snapshots, shared across Home remounts. `flush()` acknowledges the queue in tests. An abrupt stop may lose writes not yet acknowledged; that limitation is already documented in recording-validation.md. |
| Restore without claiming continuous collection | Initialize restores the last durable snapshot as Interrupted, opens a marker at the last retained observation (or trip start) and does not start GPS. Recovery tests copy acknowledged storage without delivering a teardown callback to the recovered controller. |
| Resume checks access/permission | Existing profile-change, permission-loss and stale-watcher tests cover active sessions. New recovered-session tests deny Resume, preserve samples, then permit Resume with the same identity and next sequence. |
| End and retry use the existing save service | New End-without-Resume test verifies no new watcher or UUID. New account-change-at-End test blocks upload, retains the failed draft and allows the returning owner to retry the original identity/end timestamp. Existing tests exercise the real pending-store service and partial/lost-ack retries. |
| Account/profile isolation | New recovery tests use another account with the same profile ID and another profile in the same account. Neither sees or changes the original checkpoint. Existing pending-store and selection regressions cover related isolation and retry lock behavior. |
| Accurate active/interrupted UI | Home labels recorder phases, checks permission every two seconds/on app activation and interrupts on backgrounding or lost permission. Existing Home tests cover active state, disabled actions and failures. |

## Gaps and next task

Five new focused regression cases close gaps in the specificity of automated
recovery evidence. No production defect was found by those cases. Controlled
tests are not proof of iOS permission changes or OS process termination.

AB#117 must still capture the demonstration iPhone's permission-revocation and
separate force-close/reopen runs. Record the device, commit, retained reading
count/identity, interruption message, denied/permitted Resume and End/save/reopen
results. Background/Interrupted/Resume already has a historical phone observation;
the remaining two cases must not be marked passed until actually exercised.

This review does not depend on new sharing, deletion or staff-activity work.
