# Analysis storage verification (AB#89)

The live verifier exercises the existing saved-trip and analysis RPCs using two
distinct signed-in test accounts, their own publishable-key clients and a fresh
client for reopening. It never uses administrator privileges or changes policies.
It creates one temporary profile and synthetic CSV trip per account, then checks:

- The complete 622-reading CSV analysis reopens with score 96 and matching evidence.
- Reanalysis with a verification policy produces zero speed events, retaining one
  current analysis row and removing the former event set; the normal policy is restored.
- An invalid evidence array reaches the event-insert CHECK after upsert/deletion.
  SQLSTATE 23514 is required and every prior analysis/event row and ID must survive.
- Foreign RPC and direct-table reads are hidden; RPC replacement and direct
  inserts are forbidden; direct updates/deletes affect no rows. Checks run in
  both account directions, with positive owner controls and unchanged snapshots.

It removes only its generated trip/profile UUIDs, including on failure. Trip
deletion cascades to the run's readings, analysis and events. It may bootstrap an
accounts row for an existing authenticated user, as normal app sign-in does; that
row and the users themselves are retained. A failed cleanup prints only the
temporary record IDs for recovery. Use dedicated test accounts without real data.

## Run the live check

Use Node with TypeScript stripping support (the project's Node 22+ environment).
Keep credentials out of Git and chat. Set these in a private, ignored
`.env.verification.local` file on your computer:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
ROADMETRICS_TEST_EMAIL_A=YOUR_FIRST_TEST_ACCOUNT_EMAIL
ROADMETRICS_TEST_PASSWORD_A=YOUR_FIRST_TEST_ACCOUNT_PASSWORD
ROADMETRICS_TEST_EMAIL_B=YOUR_SECOND_TEST_ACCOUNT_EMAIL
ROADMETRICS_TEST_PASSWORD_B=YOUR_SECOND_TEST_ACCOUNT_PASSWORD
ROADMETRICS_VERIFY_WRITES=allow-test-records
```

Both accounts must already exist and be confirmed. This command does not create
Auth users or send email. The explicit writes flag documents the temporary test
data this command will create; use the development/test project.

```sh
node --env-file=.env.verification.local --experimental-strip-types scripts/verify-analysis-storage.mjs
```

Only a final PASS after cleanup and a zero exit code count as a successful run.
No password, access token or email is intentionally printed. A failed check exits
nonzero. Resolve any cleanup warning before running again.

## Evidence status

The verifier's contract tests deliberately inject stale events, failed rollback,
incorrect reopen results, leaked reads and unauthorized writes to ensure it fails
those cases. The adapter tests check the app's actual RPC names, arguments and
failure handling. Neither set executes database policies or proves live rollback.

On November 15, 2026, all 179 core tests (including 17 verifier contract tests),
five focused app-adapter tests, TypeScript and Expo lint passed. The command's
missing-configuration preflight was also checked; it exits before any requests.

Live execution passed on November 15, 2026, against the configured development
project at verifier commit `b82b7676dc8547ac64cb17cf6dc2e3f1ef393726`, using two
distinct confirmed accounts and the publishable key. The command exited zero:

```text
PASS: two authenticated accounts; synthetic CSV reopen; one current row;
matching replaced event sets; late-failure rollback; foreign RPC/direct-table
reads, inserts, updates and deletes blocked in both directions;
temporary record cleanup confirmed.
```

The live result verifies the deployed RPCs and ownership policies at that time,
including the late CHECK failure preserving the prior rows and event IDs.
Both temporary profiles/trips were confirmed absent after cleanup. Credentials,
account identities and tokens are excluded from this evidence. AB#89 is ready
for review; no phone UI or original professor-provided CSV acceptance is claimed.
