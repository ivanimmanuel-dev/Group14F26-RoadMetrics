# Event boundary verification — task 82

The prerequisite detector (task 81) and policy review (task 78) are Done. These checks use the merged `prototype-v1` rules, without changing thresholds or choosing a desired CSV event count.

Run `node --experimental-strip-types --test tests/event-boundaries.test.mjs`.
The 32 checks cover acceleration/braking just below, exactly at and above 3 m/s²; strict speed boundaries around 80 km/h; both m/s and km/h; both speed endpoints; elapsed time; long and separated episodes; final episode flushing; overlapping event kinds and evidence order. Missing/negative speed, invalid coordinates/time, sequence gaps, duplicate/reversed time and interruptions must break episodes. Exactly ten seconds remains continuous, while a longer gap splits episodes. Input data remains unchanged.

Known synthetic sequences establish expected counts independently of the supplied CSV. For example, speeds 0, 3, 6, 6, 9, 12 m/s at one-second intervals produce two acceleration episodes, while 0, 3, 6, 9, 12 produce one.

## Supplied CSV check

Run `node --experimental-strip-types scripts/verify-csv-events.mjs` after the separate fixture PR merges. Before that, pass the absolute path to `src/fixtures/csv-test-trip.ts` in the fixture review checkout as the first argument. The script reads that module; it does not copy, alter or upload its raw GPS data.

The supplied 622-reading trip produces zero acceleration episodes, zero braking episodes and one configured-speed episode, spanning source sequences 175–186 inclusive (11 adjacent intervals), with peak 83.7 km/h. The script pins this baseline, checks every supporting interval is eligible, repeats detection and checks the normalized input is unchanged. This is a demonstration speed threshold, not a road's posted speed limit or a safety judgement.

This CSV check was run locally against the fixture review checkout and the current merged detector. Fixture/loader/quality PRs remain unmerged, and task 79 still needs final acceptance. Task 82 therefore stays open pending that prerequisite and review. These checks do not claim live phone or database verification, score acceptance (task 85), or cross-account storage validation (task 89).
