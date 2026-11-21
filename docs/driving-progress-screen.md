# Progress screen (AB#106)



Home's View driving progress entry opens the selected owned driver's progress

inside the Trips stack. Explicit Back to Home and Back to Trips links keep the

history reachable. The form defaults to the most recent seven Toronto calendar

dates and accepts an inclusive YYYY-MM-DD start/end range. Show progress validates

the draft before applying it; previously applied dates remain visible on invalid

input. The timezone is explicitly labelled America/Toronto.



Selected and preceding equal-length periods show dates, trip/scored/example

counts, missing/insufficient/invalid results, available mean scores, event counts,

recorded duration and coverage with contributing durations/trip counts. Unavailable

values are not zero. Empty/example-only periods and unavailable score comparisons

have explanations. Rule-version/settings differences prevent a score difference

claim; method/context labels explain unweighted means, weighted coverage, excluded

test data and raw event counts.



The view loads on focus and offers manual refresh and failed-load retry. Returning

after a trip deletion reloads current results. Driver/account/date changes remount

the result area so old data disappears, and late requests from the previous view

are ignored. No trip deletion or sharing implementation is included here.



Five screen tests cover applying dates/known measures, validation, failed-load

retry/empty values, changed totals after refresh and ignoring late results after

an account/profile change. This PR builds on the calculation service in PR #32;

target that branch until #32 merges. AB#107 remains the broader saved-result

verification task and AB#108 must record the actual phone walkthrough. Neither

is marked complete by these component tests.



## Phone date submission follow-up (AB#108)



The iPhone walkthrough showed edited November 1–19 fields while the applied result still displayed the default November 13–19 period. The form now forwards keyboard-visible taps to its controls, dismisses the keyboard on valid submission, supports Done on either date field, and identifies unapplied edits. Six screen tests pass, including the exact November 1–19 keyboard submission and 19-day comparison label. The subsequent phone retest confirmed the applied dates and equal-length comparison period.



## Final checks (AB#108)

The iPhone retest displayed November 1-19 and preceding October 13-31 correctly (19 days each). Switching from Sasha to Test Driver showed four real trips, matched by the user against history. Offline refresh/retry and reversed-date validation passed. Those trips had insufficient data, so they could not establish a numeric score comparison.

Progress durations now display one decimal place without changing the underlying sums: 26.987000000000002 seconds becomes 27.0 seconds. Seven screen tests pass. The submitted iPhone screenshots confirm the rounded labels: 120.0 seconds in both periods.

`scripts/verify-progress-phone.mjs --plan` checks two fictional imports locally: November 19 scores 100; November 18 scores 96; the expected change is +4. Each has 121 readings, 120 seconds and fixed fictional 0,0 coordinates, with no personal location data. The separate Progress check (synthetic) profile identifies their purpose. They use isExample=false so progress includes them; they must not be represented as actual driving evidence.

After explicit approval, run --setup using the existing ignored test-account environment to create only that profile and its two fixed-ID trips. --verify reads stored results and checks one trip per period and the expected comparison. Fixture creation and the phone comparison have now been observed; a local --plan run alone does not prove hosted or phone acceptance. Keep credentials outside Git.


The user approved the isolated synthetic fixtures on November 20, 2026. --setup succeeded against the existing development project and the actual owned-driver progress reader verified one saved trip per period, means 100 and 96, +4 points and a 120-second selected duration. Existing profiles/trips were not changed. Only fictional fixed coordinates were added. The submitted IMG_0569 and IMG_0570 screenshots confirm November 19 selected (one trip, average 100.0) versus November 18 previous (one trip, average 96.0), a +4.0-point change, 120.0-second durations and 100.0% route/speed coverage. The previous trip shows one speed-threshold event. These are controlled fictional imports, not actual driving. The UI's Real trips label means non-example records in this fixture and must not be used to describe them as real journeys. Tested phone checkout: 5d2916d (contains formatting change b414b99); device is an iPhone, exact model/iOS awaiting confirmation. Screenshots were inspected in the conversation and are not copied into the repository.
