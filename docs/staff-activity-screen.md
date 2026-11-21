# Staff activity screen (AB#114)

Requires merged AB#112 (PR #44) and deployment of its migration. No staff account is promoted by the app. Administrator provisioning is documented in `staff-activity-totals.md`.

Home shows Staff activity only after a successful server `is_staff` response. Ordinary accounts and failed access checks hide the entry. The direct `/trips/staff` screen remains protected by the staff totals RPC even if someone opens its URL. Session identity is checked before and after requests; account changes, blur, refreshed dates and late old results clear/ignore previous totals.

The screen applies inclusive Toronto dates from Show activity or keyboard Done, identifies unapplied edits, rejects invalid/reversed/overlong periods and displays the actual applied range. Loading, failed/unavailable, denied, empty, retry and manual refresh states stay separate. Responses with missing fields, mismatched periods or inconsistent counts are rejected rather than defaulting to zero.

Saved trips, recorded/imported/example counts and current completed/insufficient/missing saved analyses appear separately from received attempt reports. The screen labels missing failure reporting as incomplete/unavailable, shows known reported failures and pending reports, and explains retry replacement and delivery limitations. No profile names, identities, routes, coordinates or per-trip records are shown.

## Verification

Run the staff screen/data-adapter suites and the existing recording-home suite. They cover ordinary and staff entry behavior, dates/Done submission, operational aggregates, missing reports, failed-load retry, empty results after refresh, revocation, invalid server responses, and late data after account changes. Run TypeScript and Expo lint before review. Broader controlled staff activity acceptance is AB#115 after this screen merges; hosted Auth, deployment and phone acceptance are not claimed here.
