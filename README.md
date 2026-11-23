# RoadMetrics

RoadMetrics is a mobile driving tracker. Record a trip, revisit its route and driving events, and compare your results over time.

## What you can do

- **Record and review trips.** Select a driver profile, then use **Start Trip** and **End Trip** on Home. Open a saved trip in **Trips** to see its route, duration, and top speed. **View driving analysis** shows your score and the readings behind each driving event.
- **Track your progress.** Open the **Progress** tab to compare your results with the previous period.
- **Share driving results.** Under **Profile → Manage sharing**, give an existing account access to **Summaries only** or **Summaries and routes** for the selected driver. You can change or revoke access anytime. Viewers find shared results under **Trips → Shared with me**.
- **Pick up after an interruption.** Reopen the app to resume or end an interrupted recording. If a save fails, RoadMetrics keeps a draft you can retry when you reconnect.
- **Manage saved trips.** Open a trip you own and tap **Delete trip** to remove it. Staff accounts can also view aggregate trip and analysis counts under **Profile → Staff activity**.

## Run RoadMetrics

```bash
git clone https://github.com/ivanimmanuel-dev/Group14F26-RoadMetrics.git
cd Group14F26-RoadMetrics
npm ci
```

Copy `.env.example` to `.env.local` and add your Supabase project URL and publishable key.

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

For a new Supabase project, apply the SQL files in `supabase/migrations` in filename order. Run `npm start`, open the project in Expo Go on the same Wi-Fi network, and sign in with a confirmed account. See [setup and deployment](docs/setup.md) for staff access and installable Android builds.

To explore the app without driving, open **Trips → Load CSV test trip** while running locally with Expo. The sample appears as **Imported test data**.

Read the [user guide](docs/user-guide.md) for recording, recovery, profiles and sharing, or see [how scoring works](docs/scoring.md).

## Built with

RoadMetrics uses React Native, Expo SDK 58, Expo Router, and TypeScript. Supabase handles sign-in and cloud storage, and AsyncStorage keeps recording checkpoints and pending saves on the device.

### Checks

Tests are grouped under `tests/core` for business logic and `tests/app` for screens and app adapters.

```bash
npm run test:core
npm test -- --runInBand
npm run lint
npx tsc --noEmit
```

## Team

| Member                | Work                                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| Ivan Immanuel Shaji   | Statistics, event detection, scoring, sharing, offline recovery verification, and integration. |
| Rabeh Rabih           | Authentication, profiles, database storage, and permissions.                                   |
| Leslie Dountio Lontsi | Recording, CSV test data, driving progress, trip deletion, staff activity, and validation.     |
| Navkirat Kaur         | Mobile screens, navigation, route maps, and analysis views.                                    |
