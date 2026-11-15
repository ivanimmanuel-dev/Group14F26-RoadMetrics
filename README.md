# RoadMetrics

RoadMetrics records trips on your phone and saves them for reviewing driving behaviour. Built for SENG71000, Fall 2026, by Group 14, Section 2.

## Current features

RoadMetrics records GPS trips. Open a saved trip to see its route, duration, top speed, and driving score. Tap a driving event to see the readings behind it. If a trip save fails, the app keeps a draft so you can retry when you’re back online.

## Technology

React Native, Expo SDK 58, TypeScript and Expo Router provide the mobile application. Supabase Auth and PostgreSQL provide authentication and persistent storage. AsyncStorage retains pending saves and active-session checkpoints on the device.

## Setup

```bash
git clone https://github.com/ivanimmanuel-dev/Group14F26-RoadMetrics.git
cd Group14F26-RoadMetrics
npm ci
```

Copy `.env.example` to `.env.local` and enter your Supabase project URL and publishable key.

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

If you’re setting up a new Supabase project, run the SQL files in `supabase/migrations` in filename order. The last two add the analysis tables and the functions that save and load scores.

Run `npm start`, then open the app in Expo Go on the same Wi-Fi network. We tested this setup on Android. Sign in with a confirmed test account.

## Try it out

On **Home**, tap **Start Trip**, then **End Trip** when you’re done. Open the saved trip under **Trips** to see its route and stats. Once analysis finishes, tap **View driving analysis**. Trips need at least 60 seconds and 70% usable speed coverage to get a score.

To try the score screen without driving, tap **Load CSV test trip** in **Trips** while running the app from Expo. Open the entry labelled **Imported test data**. It should show a score of **96** with a four-point deduction for one speed-threshold event. Tap that event to see the readings, then reopen the trip to check that the score was saved.

## Run the checks

```bash
npm run test:analysis
npm test -- --runInBand
npm run lint
npx tsc --noEmit
```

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
