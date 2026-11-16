# CSV database round-trip verification (AB#79)

This complements the merged normalization regression checks with live database
evidence. It uses the bundled **synthetic** fixture; the professor's original
route/timestamps remain in Azure and are not uploaded by this verifier.

The command signs into test account A using the publishable key, creates one
temporary owned profile and two distinct test trips, and saves each twice with
the same ID. A fresh authenticated client reopens every reading in sequence order
across seven pages. The complete fixture and a copy with null speed/coordinates
must each retain all 622 readings, units, timestamps, raw quality flags, imported
test-data marker, identity and source values. Complete quality reports before and
after saving must match, including every interval's eligibility and reason.

The normal baseline is 662 seconds, maximum speed 83.7 km/h, 64 zero-speed
readings, 615 eligible route intervals and 100% route coverage. Equal timestamps
at sequences 1, 265, 323, 326, 559 and 569 remain present and ineligible. The
incomplete copy retains nulls and excludes only the affected speed/route intervals.
Neither saving nor validation may mutate the source trip.

Use the same private ignored environment file described in
`analysis-storage-verification.md` (if checking out this branch independently,
set EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
ROADMETRICS_TEST_EMAIL_A, ROADMETRICS_TEST_PASSWORD_A and
ROADMETRICS_VERIFY_WRITES=allow-test-records). Keep credentials out of Git/chat.

```sh
node --env-file=.env.verification.local --experimental-strip-types scripts/verify-csv-database-roundtrip.mjs
```

Only its generated UUIDs are deleted afterward; reads confirm temporary trips and
the profile are absent before a final PASS. As normal sign-in does, it may create
an accounts row for the existing authenticated user; that row/user is retained.
No schema, policy or production profile/trip is changed.

Live execution passed on November 15, 2026, against the configured development
project using test account A and the publishable key. Both complete and incomplete
fixtures passed two saves and fresh-client reopens each. The final PASS confirmed
all 622 readings, 662 seconds, 83.7 km/h, duplicate timestamps, null values,
unchanged interval eligibility, one row per trip ID and temporary record cleanup.
No account identity, password or token is included in this evidence.

The 66 focused CSV normalization, quality and statistics regression checks also
passed, along with TypeScript and Expo lint. This verifies synthetic-fixture
database persistence, not native phone layout or final acceptance of the original
professor-provided file. Those remaining acceptance distinctions still apply to
the board task; the new verification evidence is ready for review.
