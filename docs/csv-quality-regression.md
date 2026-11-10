# Supplied CSV quality baseline — AB#79

This regression suite exercises the merged validator without changing its policy. Task #78 must still review that policy before #79 can be accepted. It follows the fixture (#76) and loader (#77) PRs.

The 622 source readings produce 621 adjacent intervals. Six have duplicate timestamps (to-sequences 1, 265, 323, 326, 559, 569); they remain in the trip and are excluded as invalid intervals. The other 615 intervals are eligible for routes and acceleration. Covered time is 662 seconds (100%); there are no collection gaps over the current ten-second limit. No source reading has a quality flag. There are 64 valid zero-speed readings. Duration is 662 seconds and maximum speed is 83.7 km/h.

Tests compare every source row to normalized coordinates, speed, unit, GPS source, sequence and America/Toronto wall-clock time. They verify repeatable validation without mutation and injected missing/invalid measurements. The persistence regression uses the existing loader, pending-save queue and local trip store with controlled disk/backend storage: offline failure, process-like reconstruction, retry, reopen and repeated import retain one identity and the complete baseline.

Run `node --experimental-strip-types --test tests/*.test.mjs`. This is automated controlled-storage evidence, not a claim of live Supabase or phone verification.

Remaining acceptance: after #78 review and prerequisite PR merges, import from Trips in a development build using an owned profile. Reopen the app and trip, confirm the Imported test data label, 622 readings, 11 min 02 sec and 83.7 km/h, and compare the quality baseline above. Retry an interrupted/offline save and confirm one trip. Record observations before moving #79 to Done. Profile creation/selection integration remains a separate teammate dependency.
