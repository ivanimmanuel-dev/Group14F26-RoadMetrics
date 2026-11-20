# Owned-trip deletion controls (AB#110)

An owned saved trip offers Delete trip at the bottom of its detail screen. Confirmation names the selected driver and trip date/time and explains that readings and analysis are removed permanently. Cancel performs no deletion. The action is unavailable for an unsaved trip, a different selected profile, and shared-viewer screens.

The control passes the captured owner, driver and trip to the merged AB#109 service. Confirmation is guarded against overlapping taps. A failed request retains the visible detail and confirmation with Retry deletion and Cancel. A late result after account/profile change cannot navigate the new screen.

After successful deletion, the detail is cleared before replacing it with Trips. History and driving progress already reload on focus; trip detail and analysis now also clear cached results when blurred and reload on focus. This prevents returning to an old route or score after deletion. RLS and the server RPC remain authoritative even if a UI route is constructed manually.

The AB#109 migration must be applied to the hosted project before using this UI. This PR does not change hosted data or schema. Automated tests cover confirmation identity, cancellation, failure/retry, owner context, overlapping taps, late account-change responses and the actual detail-to-history transition. Broader database/service acceptance belongs to AB#111 after this PR merges. A phone confirmation/cancel/delete/history/progress walkthrough is still required; no deletion was performed on the user's recovered trip during implementation.
