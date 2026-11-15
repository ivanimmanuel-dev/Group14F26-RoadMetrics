# CSV quality verification - task 79

## Review status

Policy review #78 is Done. PR #13 now bundles a synthetic fixture because clearance for the original observed route and timestamps is unconfirmed. PR #14 fixes selected-profile history refresh and propagates refresh errors. Both parent PRs are now merged into main. This PR targets main and contains only the quality regression suite and this acceptance record.

The automated baseline below is for the synthetic app fixture. It is not evidence that the original Azure attachment has been imported into a phone or saved/reopened in the live backend. Do not mark task #79 Done based on matching synthetic statistics.

## Automated synthetic baseline

622 generated readings produce 621 intervals. Equal-time to-sequences are 1, 265, 323, 326, 559 and 569; all six remain stored and are excluded as invalid intervals. The other 615 intervals are eligible for route/acceleration calculations. Covered time is 662 seconds (100%). All 64 zero-speed readings are valid. Duration is 662 seconds and maximum generated speed is 83.7 km/h. Coordinates and timestamps are fictional; source fields are csv.

Tests compare every synthetic source row with normalized coordinates, speed, source, sequence and Toronto wall-clock time. They verify nonmutation, deterministic validation, missing/invalid values and controlled offline pending-save retry/reopen with one retained trip identity.

Run node --experimental-strip-types --test tests/*.test.mjs. UI tests in trips-csv-import.test.tsx exercise the actual Trips screen using a selected profile different from the default and verify that refresh errors reach the importer after a successful save.

## Pending Android acceptance (review request)

Use the merged main development build and an owned test profile. These items are not yet verified on a phone:

- [ ] Select a profile different from the account default; import the synthetic fixture from Trips.
- [ ] Confirm the same selected profile receives the trip and displays its history.
- [ ] Confirm Imported test data, 622 readings, 11 min 02 sec and 83.7 km/h.
- [ ] Close/reopen the app and reopen that trip; compare identity, label and statistics.
- [ ] Interrupt connectivity during saving, reconnect/retry and confirm one trip without duplicate readings.
- [ ] After successful saving, fail the history refresh and confirm the saved/Pull to refresh message instead of a save-failed claim.

Record Android model, build/commit, tester, date and observed results before accepting this checklist. iPhone verification may be recorded separately; it does not replace the requested Android check.

For the original supplied CSV, first obtain explicit data-owner clearance for the intended local/device/backend processing. Keep its source attachment in Azure. A separate authorized local converter/import workflow must preserve its original rows and verify the original statistics after live save/reopen. The bundled synthetic fixture alone cannot satisfy that original-file acceptance requirement.

## Readiness update - November 15, 2026

PRs #13 and #14 are merged. The focused converter/loader/quality suite passes 34 tests against merged main. Android observations above remain unchecked. Only an iPhone is currently available to this tester; iPhone results may be recorded as additional evidence, but Android completion or reviewer acceptance of an alternative must be explicit. Task #79 is not declared complete, and no reviewer approval or device result is inferred.
