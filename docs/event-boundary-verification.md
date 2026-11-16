# Event boundary verification — task 82

The prerequisite detector (task 81) and policy review (task 78) are Done. These checks use the merged `prototype-v1` rules, without changing thresholds or choosing a desired CSV event count.

Run `node --experimental-strip-types --test tests/event-boundaries.test.mjs`.
The 32 checks cover acceleration/braking just below, exactly at and above 3 m/s²; strict speed boundaries around 80 km/h; both m/s and km/h; both speed endpoints; elapsed time; long and separated episodes; final episode flushing; overlapping event kinds and evidence order. Missing/negative speed, invalid coordinates/time, sequence gaps, duplicate/reversed time and interruptions must break episodes. Exactly ten seconds remains continuous, while a longer gap splits episodes. Input data remains unchanged.

Known synthetic sequences establish expected counts independently of the supplied CSV. For example, speeds 0, 3, 6, 6, 9, 12 m/s at one-second intervals produce two acceleration episodes, while 0, 3, 6, 9, 12 produce one.

## Supplied CSV check

Run `node --experimental-strip-types scripts/verify-csv-events.mjs`. The fixture and quality PRs have merged; the default module now contains the generated synthetic trip. The original professor-provided route remains in Azure and is not bundled. The script does not alter or upload data.

The supplied 622-reading trip produces zero acceleration episodes, zero braking episodes and one configured-speed episode, spanning source sequences 175–186 inclusive (11 adjacent intervals), with peak 83.7 km/h. The script pins this baseline, checks every supporting interval is eligible, repeats detection and checks the normalized input is unchanged. This is a demonstration speed threshold, not a road's posted speed limit or a safety judgement.

The 32 boundary checks and CSV command were rerun against current main and its merged synthetic fixture on November 15, 2026. This PR is ready for review. Task 79 still has board acceptance to reconcile; these checks establish the synthetic regression baseline rather than original-file distribution clearance. They do not claim live phone/database verification or cross-account storage validation (task 89).
