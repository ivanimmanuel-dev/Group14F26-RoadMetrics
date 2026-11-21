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

The iPhone walkthrough showed edited November 1–19 fields while the applied result still displayed the default November 13–19 period. The form now forwards keyboard-visible taps to its controls, dismisses the keyboard on valid submission, supports Done on either date field, and identifies unapplied edits. Six screen tests pass, including the exact November 1–19 keyboard submission and 19-day comparison label. This is a candidate correction for the observed native interaction; the phone retest remains required before declaring AB#108 passed.
