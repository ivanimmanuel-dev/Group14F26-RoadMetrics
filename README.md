# RoadMetrics

RoadMetrics is a mobile application for recording trips and reviewing driving behaviour. It uses a driver’s existing smartphone to collect journey data, reducing the need for a dedicated vehicle-tracking device.

The application will let drivers review their routes, driving events, and trip scores. Account holders will manage driver profiles and choose which information to share with authorized viewers.

Developed for **SENG71000 — Systems Analysis and Design**, Fall 2026, by **Group 14, Section 2**.

## Current progress

The repository contains an initial React Native prototype with:

- Start Trip and End Trip controls.
- Active-trip status.
- Start and end timestamps.
- A session summary showing trip duration.
- Controls that prevent starting another session while one is active.

The prototype currently retains session information in memory. GPS collection, persistent storage, authentication, and driving analysis are planned development work.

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

To try the current prototype, select **Start Trip**, wait a few seconds, then select **End Trip**. The summary will display the session’s start time, end time, and duration.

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
