# Driving analysis

Sprint 2 reuses the existing interval validator. An interval requires adjacent sequence numbers, valid coordinates and timestamps, positive elapsed time of at most ten seconds, and no overlap with a recorded interruption. A gap or a missing endpoint speed ends an event episode. Speeds are converted to metres per second before calculating acceleration.

The `prototype-v1` policy uses these initial values. The configured speed threshold is a demonstration setting and does not represent the road's posted speed limit.

| Event | Qualifying interval | Points per episode |
| --- | --- | --- |
| Acceleration | At least +3 m/s² | 5 |
| Braking | At most −3 m/s² | 7 |
| Configured speed threshold | Both endpoints exceed 80 km/h | 4 |

Two or more consecutive qualifying intervals of the same kind form one episode. A non-qualifying interval ends it. Each episode retains its times, rule version, threshold, signed peak measurement and the sequence, times and speeds of its supporting intervals. Event kinds can overlap.

A trip needs at least 60 seconds of elapsed time and 70% usable speed coverage to receive a score. Speed coverage is the union of intervals eligible for acceleration, clipped to the trip's recorded bounds. Route coverage can be higher when coordinates are usable but speeds are missing. Insufficient data produces a reason and a null score.

The score starts at 100. Deductions are applied in acceleration, braking and speed-threshold order and capped by the points left. The breakdown therefore adds up even when the score reaches zero. For example, two acceleration episodes and one braking episode deduct 17 points and leave 83.

The shared result in `src/types/driving-analysis.ts` carries trip and profile identity, policy parameters, coverage, events, and either a score breakdown or an insufficient-data reason. `startSavedTripAnalysis` exposes a pending state and a completion result. It loads a saved trip and asks the store to replace the analysis and events together. The store must enforce ownership on reads and perform the replacement atomically. A failed attempt leaves the trip available. Retrying the same trip uses its existing ID.

The storage adapter is supplied by AB#87. The coordinator can be exercised with a test store before connecting the app's live analysis screens and database.
