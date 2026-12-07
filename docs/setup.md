# Setup and deployment

## Run from source

Install Node.js and npm, clone the repository, and run `npm ci`. Copy `.env.example` to `.env.local` and enter your Supabase project URL and publishable key.

For a new Supabase project, apply every SQL file in `supabase/migrations` in filename order. Sign up through RoadMetrics and confirm the account's email before signing in.

Run `npm start`, then open RoadMetrics in Expo Go on the same Wi-Fi network. The app has been checked on Android. GPS recording requires foreground location permission. Expo Go pauses collection when you leave Home. Installed Android builds use a user-started location foreground service and recording notification, so collection can continue across app switches and screen lock.

Use only the publishable key in the app. Keep `.env.local`, account passwords and privileged credentials outside Git.

## Installable Android build

The `preview` profile in `eas.json` produces an APK for direct installation:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

Before building, link the project to your Expo account and configure the build's Supabase environment values. Local `.env.local` files are not uploaded by default.

Standalone Google Maps requires a Maps SDK for Android API key configured for `com.ivanimmanuel.roadmetrics` and the build's signing certificate. `app.config.js` supplies the Maps plugin with `GOOGLE_MAPS_API_KEY`. Set it in the Expo preview environment alongside the two public Supabase settings before building. Restrict it to Maps SDK for Android and the APK package and signing certificate. Verify the route map in the installed APK. Expo Go supplies its own Maps configuration; its working map does not verify the APK setup.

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

## Background recording on Android

The installed Android app uses an Expo location task with a foreground service. Start Trip requests the normal location permission and, on Android 13 or newer, notification permission. The app does not request all-the-time background location access. End Trip stops the service before saving. Signing out also stops collection and retains the interrupted trip on the device.

Use the `development` build profile to install a build with the native task modules:

```bash
npx eas-cli@latest build --platform android --profile development
npx expo start --dev-client --lan
```

On the test phone, start a trip, switch to another app, lock the screen, and then return. Check that readings continued and that ending the trip removes the recording notification. Also check force-close recovery, permission withdrawal, and an offline end followed by retry. Android battery settings can stop long-running services, so record the observed result on the actual test device. An installed build does not rely on Expo Go for background execution.
