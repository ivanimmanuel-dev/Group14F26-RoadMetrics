# Setup and deployment

## Run from source

Install Node.js and npm, clone the repository, and run `npm ci`. Copy `.env.example` to `.env.local` and enter your Supabase project URL and publishable key.

For a new Supabase project, apply every SQL file in `supabase/migrations` in filename order. Sign up through RoadMetrics and confirm the account's email before signing in.

Run `npm start`, then open RoadMetrics in Expo Go on the same Wi-Fi network. The app has been checked on Android. GPS recording requires foreground location permission; collection pauses when you leave the recording screen.

Use only the publishable key in the app. Keep `.env.local`, account passwords and privileged credentials outside Git.

## Installable Android build

The `preview` profile in `eas.json` produces an APK for direct installation:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

Before building, link the project to your Expo account and configure the build environment values. Local `.env.local` files are not uploaded by default.

Standalone Google Maps requires a Maps SDK for Android API key configured for `com.ivanimmanuel.roadmetrics` and the build's signing certificate. `app.config.js` reads `GOOGLE_MAPS_API_KEY` into the Maps plugin. Set that value in the Expo **preview** environment alongside `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Restrict the key to **Maps SDK for Android**, the package name above, and the signing certificate used by the APK. Verify the route map in the installed APK. Expo Go supplies its own Maps configuration; its working map does not verify the APK setup.

## Staff access

A database administrator grants access to an existing confirmed account. Sign in to that account once, then verify its UUID in Supabase Authentication and confirm the matching row exists in `public.accounts`.

Run the following in the administrator SQL editor, replacing the placeholder with that verified UUID:

```sql
INSERT INTO roadmetrics_private.staff_accounts(account_id)
VALUES ('<verified-account-uuid>'::uuid)
ON CONFLICT (account_id) DO NOTHING;
```

The account can then open **Profile > Staff activity**. To revoke access:

```sql
DELETE FROM roadmetrics_private.staff_accounts
WHERE account_id = '<verified-account-uuid>'::uuid;
```

Keep `roadmetrics_private` outside the exposed Data API schemas. Staff membership enables aggregate activity totals, not access to another account's raw trips, readings or routes. These changes belong in an administrator session, not app code.

## Verification

Run the checks listed in the README before submitting changes. `scripts/` also contains repeatable database and CSV checks, separate from the app.

The hosted analysis-storage check requires `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `ROADMETRICS_TEST_EMAIL_A`, `ROADMETRICS_TEST_PASSWORD_A`, `ROADMETRICS_TEST_EMAIL_B` and `ROADMETRICS_TEST_PASSWORD_B`. The CSV round-trip check needs only account A. Both require `ROADMETRICS_VERIFY_WRITES=allow-test-records` and create isolated synthetic records, then remove the records they created. Use dedicated test accounts and keep their credentials outside Git.

```bash
node --experimental-strip-types scripts/verify-analysis-storage.mjs
node --experimental-strip-types scripts/verify-csv-storage.mjs
```

The bundled CSV is synthetic and contains no observed journey. `scripts/generate-csv-fixture.mjs --check` checks that its generated module matches the source fixture. The database runners in `scripts/` use dedicated disposable local containers; inspect each runner's container checks before running it. They do not apply migrations to a hosted project.
