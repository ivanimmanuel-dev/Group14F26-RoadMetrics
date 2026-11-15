# Driver profile controls

AB#70 adds a **Manage drivers** link on Home's selected-driver card. The profile
screen uses the owned profile service to list, create and rename profiles. Select
changes the shared driver context; Trips already keys its history by account and
profile ID, and CSV import uses the same selection. Creating a profile does not
silently switch the driver. Renaming retains the ID and existing trip references.

Selection updates the authenticated profile cache used by the recorder and saves
the chosen profile for a later launch. A fresh load validates the remembered ID
against the signed-in account in the database. A failed device write keeps the old
selection. An account change cannot publish the previous account's selection.

Switching is rejected while GPS starts, a trip is recording/interrupted, or its
save is unresolved. Recorder state retains the lock when leaving Home, and the
durable checkpoint also blocks switching after a restart. Return Home to resume
or end/save that original trip. Home rebuilds its recorder for a newly selected
profile only after the previous recording has ended and saved. Renaming the same
profile remains possible because its identity does not change.

Automated tests cover selection/context changes, create/rename failures, listing
retry, remembered selection, foreign-account rejection, failed device writes,
checkpoint recovery, GPS startup and interruption locks, and saving the original
trip before switching. Live iPhone/Android acceptance and authenticated database
account-isolation testing are not claimed by these tests (AB#71/AB#72).

For device acceptance: create a second named profile, select it, return Home and
check its card, then check Trips shows that driver's history. Rename it and check
the card changes. Start a trip, open Manage drivers and try another selection:
the app must ask you to end/save first. Return Home, end/save, then switch and
confirm the completed trip remains in the original driver's history.
