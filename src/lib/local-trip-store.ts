import type { Trip, TripSample } from '../types/trip';

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
};

export class SavedTripNotFoundError extends Error {
  constructor() {
    super('No trip has been saved on this device yet.');
    this.name = 'SavedTripNotFoundError';
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nullableNumber(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function sample(value: unknown): value is TripSample {
  return record(value)
    && typeof value.sequence === 'number' && Number.isInteger(value.sequence) && value.sequence >= 0
    && typeof value.observedAt === 'string'
    && nullableNumber(value.latitude) && nullableNumber(value.longitude) && nullableNumber(value.speed)
    && (value.speedUnit === 'm/s' || value.speedUnit === 'km/h')
    && (value.source === 'gps' || value.source === 'csv')
    && Array.isArray(value.qualityFlags) && value.qualityFlags.every(flag => typeof flag === 'string');
}

function savedTrip(value: unknown): value is Trip {
  return record(value)
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.driverProfileId === 'string' && value.driverProfileId.length > 0
    && (value.startedAt === null || typeof value.startedAt === 'string')
    && (value.endedAt === null || typeof value.endedAt === 'string')
    && (value.source === 'gps' || value.source === 'csv')
    && typeof value.status === 'string'
    && ['recording', 'interrupted', 'saving', 'saved', 'save-failed'].includes(value.status)
    && Array.isArray(value.samples) && value.samples.every(sample);
}

function tripKey(driverProfileId: string, tripId: string): string {
  return `roadmetrics:trip:v1:${encodeURIComponent(driverProfileId)}:${encodeURIComponent(tripId)}`;
}

export function createLocalTripStore(storage: Storage) {
  return {
    async saveTrip(trip: Trip): Promise<void> {
      if (!savedTrip(trip)) throw new Error('The trip data is invalid.');
      await storage.setItem(tripKey(trip.driverProfileId, trip.id), JSON.stringify(trip));
    },
    async getTrip(driverProfileId: string, tripId: string): Promise<Trip> {
      const raw = await storage.getItem(tripKey(driverProfileId, tripId));
      if (raw === null) throw new SavedTripNotFoundError();
      let trip: unknown;
      try {
        trip = JSON.parse(raw);
      } catch {
        throw new Error('The saved trip could not be read.');
      }
      if (!savedTrip(trip) || trip.id !== tripId || trip.driverProfileId !== driverProfileId) {
        throw new Error('The saved trip data is invalid.');
      }
      return trip;
    },
  };
}
