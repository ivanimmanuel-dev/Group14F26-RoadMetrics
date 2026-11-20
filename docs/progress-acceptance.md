# Progress totals acceptance (AB#107)

Verified against the merged AB#105/106 implementation. Run `npm run test:progress` for 16 calculator/loader checks, then the actual-reader and screen suites with `npx jest --runInBand __tests__/driving-progress-reader.test.ts __tests__/driving-progress-screen.test.tsx`.

The independent mixed fixture has six selected-period trips: five real trips and one synthetic example. Three real complete scores are 80, 0 and 100, giving a mean of 60. The two preceding-period scores are 60 and 40, giving 50 and a displayed change of +10. The unscored and insufficient trips are counted separately. The example contributes to total/imported counts and contributes no score or events; a real imported CSV trip remains eligible.

Expected selected events: one acceleration, three braking and one speed-threshold event. Recorded real-trip duration is 2,280 seconds. Stored analysis duration contributing coverage is 2,160 seconds, with 1,380 route-covered seconds and 1,806 speed-covered seconds. These distinct denominators are checked explicitly.

Boundary checks include Toronto start/end milliseconds, a trip starting before midnight and ending afterward, both DST transitions, equal preceding periods across month/year boundaries, leap day, and Kathmandu's fractional UTC offset. Unsaved and out-of-period trips are excluded. Missing/invalid scores, empty/example-only periods, missing duration and mixed policy parameters remain explicit rather than becoming invented zeroes or improvement claims.

Reloading after replacing a stored 80 score with 95 changes the selected mean from 60 to 65 and the comparison from +10 to +15 without changing event counts. This proves that the progress loader consumes current saved analysis rather than rescoring events. Driver switches load independent scores and an empty profile does not inherit the prior driver's result. Existing loader checks reject foreign profiles, changed accounts, mismatched stored identities and failed requests.

The live reader verification uses the existing ignored test-account configuration and reads existing app data only. It checks owned-profile loading, count reconciliation, unavailable empty-period scores, route-free summaries and foreign-account rejection. Fixed synthetic fixtures prove exact arithmetic; the live read proves the database integration. Neither substitutes for AB#108's phone navigation/display acceptance, which remains pending while the phone is unavailable.
