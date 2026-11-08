# Sprint 1 backend validation

Tasks: #39, #40, #42, #53, #54, #55, #65.

## Previously checked on web

- Sign-up/email confirmation and valid sign-in reached Home with an owned driver profile.
- Refresh restored the signed-in session; sign-out returned to sign-in.
- The saved example reopened with the same trip ID, 60-second duration, 72 km/h maximum speed, and three readings.

## Automated queue checks

Run `node --experimental-strip-types --test tests/pending-trip-store.test.mjs`.
The tests cover durable draft restoration in a new store instance, complete reading preservation,
original IDs after a lost acknowledgement, account-scoped drafts, failed retry retention,
storage-write failure before network send, concurrent distinct drafts, selective removal,
and a snapshot independent of caller mutation.

The in-memory fake storage simulates reopening by sharing persisted values with a new store.
A real browser/device reopening test is also required below.

## Required live checks before Done

- #42: an incorrect password shows an error; valid credentials succeed.
- #40/#42/#55: switch from A to B; B history is empty and A's direct trip URL is unavailable.
- #55: direct authenticated requests as B cannot read, update, insert into, or delete A's profiles/trips/readings. UI filtering alone is insufficient.
- #54: disconnect the network, end a Home trip, and confirm a pending draft appears.
- #54: reload while offline with a still-valid session; the pending draft returns.
- #54: reconnect and choose Retry pending saves; the original ID is stored once and the pending entry disappears.
- #65: create at least two trips with different timestamps and verify newest first for the signed-in profile.
- Commit/push the implementation and database migrations, open a PR, and record the results on the relevant cards.

## Scope

Home recording is currently a timer and saves no GPS readings. It explicitly labels timer-only trips.
The existing imported example remains a synthetic three-reading data fixture.
GPS recording is a separate integration task. Navkirat owns the final profile-selection UI (#41).
The Supabase client uses the project URL and publishable key from .env.local; never stage that file.

## Database reproduction

Run migrations in timestamp order for a new project. The core schema is in the existing #52 migration.
The backend policies/RPC migration records the SQL already applied during setup.
The RPC uses the authenticated caller's RLS permissions and replaces readings in one transaction.
