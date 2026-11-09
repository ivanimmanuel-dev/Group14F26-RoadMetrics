# RoadMetrics

RoadMetrics records trips on an Android phone and saves them for reviewing driving behaviour. Built for SENG71000, Fall 2026, by Group 14, Section 2.

## Current features

- Supabase sign-in, session restoration and initial driver-profile selection.
- Manual GPS recording with elapsed time, ordered location/speed readings and explicit missing values.
- Foreground recording with interruption markers, saved checkpoints and Resume/End controls.
- Cloud trip storage, durable offline drafts and retries that reuse the same trip ID.
- Trip history and details with duration, maximum speed, source, reading count and collection coverage.
- Account ownership enforced through database policies.

Recording pauses when the app moves to the background or leaves Home. Reopening an unfinished recording restores its checkpoint; Resume starts collecting again. A successful pending-save retry clears the matching ended checkpoint and makes Start Trip available again.

Route maps, profile creation/editing, event detection, scoring, sharing and progress views are planned work. The route message currently describes whether usable coordinate intervals exist; it does not display a map.

## Technology

React Native, Expo SDK 58, TypeScript and Expo Router provide the Android application. Supabase Auth and PostgreSQL provide authentication and persistent storage. AsyncStorage retains pending saves and active-session checkpoints on the device.

## Setup

Install Node.js and npm, then clone and install:

```bash
git clone https://github.com/ivanimmanuel-dev/Group14F26-RoadMetrics.git
cd Group14F26-RoadMetrics
npm ci
```

Copy `.env.example` to `.env.local` and supply the shared project's URL and publishable key:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

The client uses the publishable key, with record access controlled by database policies. Backend secret keys do not belong in these variables.

The shared backend already has the Sprint 1 migrations. For a new Supabase project, apply the SQL files in `supabase/migrations` in filename order before running the app. They create the core tables, ownership policies, atomic save function, example marker and interruption storage. These files are setup migrations, not scripts to rerun on every app launch.

Start Expo:

```bash
npm start
```

Open the project in Expo Go on an Android phone on the same Wi-Fi network. Sign in with a confirmed test account and continue with its driver profile. Changes to environment variables require restarting Expo.

## Try the trip flow

1. On Home, allow location access and select Start Trip.
2. Select End Trip, wait for saving to finish, then open Trips.
3. Open the saved journey and check its duration, readings and maximum speed.
4. Close and reopen the app to retrieve the same trip.
5. To check offline retry, end a trip without connectivity, reconnect and use Retry pending saves. The same trip is saved once.

Trips can be retained with missing or insufficient GPS readings. Missing speed is shown as unavailable; zero is a valid reading.

## Test data

The existing Save example trip control uses a small calculation fixture: 60 seconds and 72 km/h maximum speed. It stays labelled as example data after saving.

The supplied `Test Trip-2026-09-12.csv` is attached to Azure story #27. Sprint 2 tasks #76-79 will convert and load it through the existing trip contract and save flow for repeatable route and analysis checks. Its 622 rows span 662 seconds, with a maximum speed of 83.7 km/h. CSV data supports testing alongside live GPS recording.

## Checks

```bash
node --experimental-strip-types --test tests/*.test.mjs
npm test -- --runInBand
npm run lint
npx tsc --noEmit
```

Node tests cover recording, quality, statistics, storage, retries and checkpoint recovery. Jest tests cover Home controls, pending-save messages, formatting and navigation helpers. Latest local verification: 93 Node tests and 22 Jest tests passed, with lint and TypeScript passing.

## Sprint plan

- Sprint 1: authentication, recording, storage, history and statistics.
- Sprint 2: driver profiles, CSV test data, route maps, events and score analysis.
- Sprint 3: sharing, progress, deletion, operations and remaining recovery validation.

Azure Boards tracks stories, assigned tasks, estimates and review/testing states. Start new feature work from current main and link its commits and pull requests to the relevant work items.

## Team responsibilities

| Member | Responsibilities |
| --- | --- |
| Ivan Immanuel Shaji | Statistics, event detection, scoring and integration. |
| Rabeh Rabih | Authentication, profiles, database storage and permissions. |
| Leslie Dountio Lontsi | Recording, CSV test data and validation. |
| Navkirat Kaur | Mobile screens, navigation, route maps and analysis views. |
