# RoadMetrics

RoadMetrics is a mobile application for recording trips and reviewing driving behaviour. It uses a driver’s existing smartphone to collect journey data, reducing the need for a dedicated vehicle-tracking device.

The application will let drivers review their routes, driving events, and trip scores. Account holders will manage driver profiles and choose which information to share with authorized viewers.

Developed for **SENG71000 — Systems Analysis and Design**, Fall 2026, by **Group 14, Section 2**.

## Current progress

The Android prototype includes:

- Start Trip and End Trip controls with active-session status, start/end times, and a duration summary.
- Local storage for an example trip that remains available after reopening the app.
- A Trips list ordered newest first, grouped by month, with All trips, Live, and Imported filters.
- Saved-trip details showing duration, maximum speed in km/h, a start/end timeline, reading count, and collection notices.
- Loading, empty, missing-data, and failed-retrieval states.

The Home recording controls currently time a session in memory. They are not yet connected to location collection or the saved-trip store. The Trips example provides stored readings for checking statistics and navigation. GPS recording, Supabase authentication and storage, route display, driving-event analysis, scoring, and sharing remain planned work.

## Technology

| Area | Technology |
| --- | --- |
| Mobile application | React Native and Expo |
| Language | TypeScript |
| Navigation | Expo Router |
| Planned backend | Supabase Auth and PostgreSQL |

## Run the project

Install Node.js and npm, then clone the repository:

```bash
git clone https://github.com/ivanimmanuel-dev/Group14F26-RoadMetrics.git
cd Group14F26-RoadMetrics
```

Install the project dependencies:

```bash
npm ci
```

Start the Expo development server:

```bash
npm start
```

For a browser preview:

```bash
npm run web
```

Open the project in Expo Go on an Android phone connected to the same Wi-Fi as the development computer.

To try the Home controls, select **Start Trip**, wait a few seconds, then select **End Trip**. The summary displays the session's start time, end time, and duration.

To try saved-trip review, open **Trips** and select **Save example trip** if the list is empty. Open **Example trip** to see a duration of **1 min 00 sec** and a maximum speed of **72.0 km/h**. Return to the list to try its filters. Close and reopen the project to confirm the example remains saved.

## Checks

```bash
npm run test:statistics
npm test -- --runInBand
npm run lint
npx tsc --noEmit
```

The statistics and storage checks cover timestamp validation, speed-unit conversion, missing and zero readings, saved-trip retrieval, and storage failures. The Jest tests cover trip formatting, history ordering, filters, and collection notices.

## Development plan

1. **Recording and storage:** collect timestamped phone readings, save completed trips, and display history and basic statistics.
2. **Driving analysis:** display recorded routes, detect driving events, and explain trip scores.
3. **Sharing and progress:** implement viewer permissions, progress comparisons, trip deletion, and interruption recovery.

The supplied trip CSV will support development checks alongside readings collected from a phone.

## Team responsibilities

| Member | Responsibilities |
| --- | --- |
| Ivan Immanuel Shaji | Trip statistics, event detection, scoring, and application integration. |
| Rabeh Rabih | Supabase authentication, database relationships, persistent storage, ownership, and sharing permissions. |
| Leslie Dountio Lontsi | Manual trip recording, location permissions, timestamped readings, and interruption handling. |
| Navkirat Kaur | Mobile screens, navigation, route display, and interfaces for reviewing and sharing results. |

Each member will implement and test their assigned features. Integration and review will be shared across the team, with development work tracked in Azure Boards.
