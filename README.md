# RoadMetrics
<p align="center">
  <img src="https://github.com/user-attachments/assets/7b7a9a87-73e2-475a-9b49-7fb5afefdc41" alt="RoadMetrics" width="128" />
</p>

<p align="center">
  <strong>Your journey, measured.</strong>
</p>

Record your drives, look back at your routes, and understand your driving habits. RoadMetrics brings your trips, driving scores, and progress together in one place.

### Your trips, with more detail



https://github.com/user-attachments/assets/43893940-1bb1-472d-a00d-6a3a4c624908



Save a trip and revisit its route, duration, and top speed. See where rapid acceleration, hard braking, or speed-threshold events occurred, with the readings behind each event.

A driving score helps you review each trip, while **Progress** lets you compare your results over time.

### Made for more than one driver

Create separate driver profiles to keep each driver’s trips and results together. Choose a profile before recording, then find its saved journeys in **Trips**.

You decide what to share. Give another account access to trip summaries or include routes, and change or revoke that access whenever you need to. Results shared with you appear under **Trips → Shared with me**.

### Keep what you recorded

If recording is interrupted, reopen RoadMetrics to resume or end the trip. When a save fails, the app keeps a draft on your device so you can retry after reconnecting.

You can delete saved trips from their details screen.

## Try RoadMetrics

Select a driver profile on **Home** and tap **Start Trip**. Installed Android builds can keep recording while you switch apps or lock your phone; in Expo Go, keep Home open. Tap **End Trip** when you finish, then open the saved trip in **Trips** to review it.

To explore without recording a drive, use **Trips → Load sample trip**. The sample appears under **Imported** as an **Example trip**.

See the [user guide](docs/user-guide.md) for more, or read [how scoring works](docs/scoring.md).

## Run locally

```bash
git clone https://github.com/ivanimmanuel-dev/Group14F26-RoadMetrics.git
cd Group14F26-RoadMetrics
npm ci
```

Copy `.env.example` to `.env.local` and enter your Supabase project URL and publishable key:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

For a new database, apply the SQL files in `supabase/migrations` in filename order.

```bash
npm start
```

Open the project in Expo Go on the same Wi-Fi network and sign in with a confirmed account.

See [setup and deployment](docs/setup.md) for full instructions, Android builds, and staff access. Staff accounts can view aggregate trip and analysis counts under **Profile → Staff activity**.

## Technology

Built with React Native, Expo SDK 58, Expo Router, and TypeScript. Supabase provides authentication and cloud storage. AsyncStorage keeps recording checkpoints and pending saves on the device.

## Checks

```bash
npm run test:core
npm test -- --runInBand
npm run lint
npx tsc --noEmit
```

Tests live in `tests/core` for business logic and `tests/app` for screens and storage adapters.

## Team

| Member | Contributions |
| --- | --- |
| Ivan Immanuel Shaji | Statistics, event detection, scoring, sharing, offline recovery verification, and integration. |
| Rabeh Rabih | Authentication, profiles, database storage, and permissions. |
| Leslie Dountio Lontsi | Recording, CSV test data, driving progress, trip deletion, staff activity, and validation. |
| Navkirat Kaur | Mobile screens, navigation, route maps, and analysis views. |
