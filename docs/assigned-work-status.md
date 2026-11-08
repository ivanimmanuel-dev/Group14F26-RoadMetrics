# Leslie's assigned RoadMetrics work

This maps the 11 open assignments confirmed in Azure Boards' Assigned to me view
on 2026-11-08 to the implementation in PR #5. All 11 currently show In Progress.
Tasks 45, 46, 48, 49, 50 and 56 were moved from New to In Progress after checking
the implementation and automated evidence; the saved states were verified after
reloading the board. Supabase migration and live database testing remain deferred
at Leslie's request. No item is marked complete solely because its code exists.

| Item | Assigned work | Implementation and automated evidence | Remaining |
| --- | --- | --- | --- |
| AB#19 | Start recording a trip | One session ID; profile/access and permission checks; ordered readings; Home status and controls. Controller and Home tests cover startup, denial, errors, duplicate taps and cleanup. | Real phone GPS continuity and review. |
| AB#20 | End a trip | Stops subscription before taking the end time; repeated End reuses the same payload; full readings and markers pass to the existing save service. Empty/partial recordings and retry identity are tested. | Live storage confirmation after migration; phone flow. |
| AB#27 | Identify gaps and invalid readings | Validation flags invalid coordinates, unavailable speed and unusable times; excludes duplicate/reversed time intervals; exposes route and acceleration eligibility plus coverage. Tests cover boundaries, interruptions, sequence gaps and invalid timestamps. | Team review of the documented quality policy. |
| AB#38 | Recover recording after interruption | Per-account/profile checkpoints; recovery retains the ID, sequence and buffer; explicit Resume or End; gaps are explained and retained. Tests simulate reopening, interrupted collection, queued writes and disk errors. | Demonstration-phone background/process-termination checks; live save of recovered trips. |
| AB#44 | Request location permission and collect readings | Permission and watcher failures are caught; native GPS watcher feeds the session; cancellation removes late subscriptions. Permission, startup and teardown tests pass. | Real permitted/denied phone sessions and continued GPS updates. |
| AB#45 | Attach readings to the active trip | Readings retain observation time, contiguous sequence, coordinates, m/s units, source and missing-speed semantics. The early-startup callback and single-session guard are tested. | PR review and integration into the main branch. |
| AB#46 | Update recording when permission changes | A permission check and watcher error path interrupt collection without discarding the buffer. Resume and End retain the session. Controller tests cover permission loss and stale callbacks. | Revoke permission on the demonstration phone and verify UI/collection behavior. |
| AB#48 | Stop collection and finalize the trip | Subscription removal/callback invalidation precede the end timestamp. Repeated End shares the in-flight result and preserves identity. Tests cover late callbacks and repeated End. | PR review and demonstration-phone confirmation. |
| AB#49 | Finalize complete and partial data | Final payload retains ordered readings, timestamps, units, source and interruption metadata; empty and partial data keep unavailable measurements. Automated tests pass. | Database interruption round trip after the deferred migration. |
| AB#50 | Test recording controls and interruptions | Automated tests cover repeated taps, denial/errors, stopping, empty recordings, permission loss, leaving Home and recovery. | Execute and record the required phone checks. |
| AB#56 | Test saved-trip retry and reopening | Tests exercise the real pending-store module with normal/failed saves, simulated lost upload acknowledgement, reopening, owner isolation and duplicate prevention. | Live Supabase/RPC checks and device offline/reopen/retry checks, deferred with the database work. |

## Verified automated results

- 87 Node tests passed.
- 19 Jest tests across three suites passed.
- TypeScript and Expo lint passed.

See [recording-validation.md](recording-validation.md) for the checkpoint/quality
policies, migration prerequisite and step-by-step device/live checklist.

## Completion order

1. Review the software implementation in PR #5 without merging unverified requirements.
2. Run the phone-only checks; record actual observations rather than inferring them from unit tests.
3. When the deferred Supabase work resumes, apply the migration and verify live saving, recovery and account isolation.
4. Update each board item using its own acceptance evidence; complete a parent story only after all its criteria pass.
