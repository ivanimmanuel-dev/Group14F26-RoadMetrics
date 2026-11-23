# How driving scores work

RoadMetrics starts each scored trip at **100** and deducts points for detected driving events.

| Event              | Detection rule                         | Deduction per event |
| ------------------ | -------------------------------------- | ------------------- |
| Rapid acceleration | Acceleration of at least 3 m/s squared | 5 points            |
| Hard braking       | Deceleration of at least 3 m/s squared | 7 points            |
| Speed threshold    | Consecutive readings above 80 km/h     | 4 points            |

An event needs at least two consecutive qualifying intervals. A break in the readings ends the event. Overlapping event types are counted separately, and the score never falls below zero.

The **80 km/h threshold is a fixed demonstration setting**, not the posted speed limit for the road. A score of 100 means no qualifying events were detected in the usable data.

## When a score is unavailable

A trip needs a valid duration of at least **60 seconds** and usable speed data covering at least **70%** of the trip. Invalid timestamps, missing speeds and recording interruptions can reduce the usable data. The trip remains available even when it cannot receive a score.

## Driving progress

Progress uses saved results for the selected driver. Example trips are excluded. Average scores use the scored trips in the chosen period, and a change is shown only when the preceding period has comparable scoring rules and results. Missing scores stay unavailable rather than being counted as zero.

## Event details

Open a driving event to see its time, the threshold used and the readings supporting the detection. RoadMetrics uses the policy stored with each result, so an existing score can be interpreted using the rules that produced it.
