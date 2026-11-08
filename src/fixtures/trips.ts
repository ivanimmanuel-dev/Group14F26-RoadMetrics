import type { Trip } from '../types/trip';

/** Synthetic development data for the story #22 acceptance example. */
export const statisticsExampleTrip: Trip = {
  id: '00000000-0000-4000-8000-000000000001',
  driverProfileId: '00000000-0000-4000-8000-000000000002',
  startedAt: '2026-11-04T12:00:00.000Z',
  endedAt: '2026-11-04T12:01:00.000Z',
  source: 'csv',
  status: 'saved',
  isExample: true,
  samples: [0, 10, 20].map((speed, index) => ({
    sequence: index,
    observedAt: new Date(Date.UTC(2026, 10, 4, 12, 0, index * 30)).toISOString(),
    latitude: null,
    longitude: null,
    speed,
    speedUnit: 'm/s',
    source: 'csv',
    qualityFlags: ['missing-location'],
  })),
};
