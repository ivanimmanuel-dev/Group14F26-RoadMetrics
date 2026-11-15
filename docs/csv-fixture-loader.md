# Development CSV loader (AB#77)

In a development build, open Trips and use **Load CSV test trip**. The action
imports the bundled synthetic 622-reading fixture for the selected driver from the owned
profile context. It uses the existing `cloudTrips.saveTrip` service with the
expected account ID, including its pending-save queue and database ownership
checks. There is no general file-upload screen, new dependency or schema change.
The control is absent when `__DEV__` is false.

Before any upload, one UUID is saved under an account/profile/fixture-version key
in AsyncStorage. Retries, repeated taps and reopening reuse that identity; another
profile or account gets its own identity. Allocation is serialized across component
remounts, and concurrent calls within one loader share an upload. Uploads retain
the complete normalized payload. Failed storage does not permit an upload with an
unrecoverable identity, and a corrupt saved ID is reported rather than overwritten.

The selected account/profile is checked again after allocating the UUID. The
current save service verifies the expected owner, and the existing server-side
ownership policy remains authoritative for the actual profile. No service-role
key, permission change or ownership reassignment is introduced.

The existing `isExample` field survives cloud save/reopen. History and details
show **Imported test data** for imported examples while retaining the prior
example title and source labels. The normal Imported history filter applies.
Successful saving and failed history refresh are reported separately, and failed
saves remain available through the existing pending-save controls.

The factory/converter is in task #76's PR, which this PR is based on. Merge #76
first, then retarget this PR to main so each task remains separately reviewable.

Verification includes normal imports, full payload/owner selection, failed-save
retry, repeated calls, reopening, different account/profile identities, concurrent
remounts, changed selection, storage failures and durable test-data labels.
Tests use the existing service interfaces and in-memory storage; they do not claim
live Supabase verification. The deferred live checks remain in the project checklist.

Review fix: Trips history, example saves, CSV saves and navigation now use the same selected-profile context. The keyed screen resets on account/profile changes. Import-triggered refresh errors propagate to the importer, which reports successful saving separately from failed history refresh. Real-screen tests cover a selected profile different from the account default. The original observed route/timestamps are not bundled; see csv-test-trip.md.
