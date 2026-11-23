import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normalizeSuppliedTripCsv } from '../src/lib/trip-csv.ts';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { validateTripQuality } from '../src/lib/trip-quality.ts';
import { calculateTripStatistics } from '../src/lib/trip-statistics.ts';
try {
  if (!process.argv[2]) throw new Error('A private CSV path is required');
  const file = pathToFileURL(resolve(process.argv[2]));
  const raw = readFileSync(file),
    digest = createHash('sha256').update(raw).digest('hex');
  const trip = normalizeSuppliedTripCsv(raw.toString('utf8'), {
    id: 'private-original-check',
    driverProfileId: 'private-profile',
  });
  const before = JSON.stringify(trip);
  const rows = raw.toString('utf8').trimEnd().split(/\r?\n/).slice(1);
  assert.equal(rows.length, 622);
  for (const [index, row] of rows.entries()) {
    const match = row.match(/^"([^"]+)",([^,]*),([^,]*),([^,]*),([^,]*)$/);
    assert.ok(match);
    const sample = trip.samples[index];
    assert.equal(sample.sequence, index);
    assert.equal(sample.latitude, Number(match[2]));
    assert.equal(sample.longitude, Number(match[3]));
    assert.equal(sample.speed, Number(match[4]));
    assert.equal(sample.source, match[5].trim());
    assert.equal(sample.speedUnit, 'km/h');
    const clock = match[1].match(/^(\d+)\/(\d+)\/(\d+),\s*(\d+):(\d+):(\d+)\s*(AM|PM)$/);
    assert.ok(clock);
    const hour = (+clock[4] % 12) + (clock[7] === 'PM' ? 12 : 0);
    const independentTime = `${clock[3]}-${clock[1].padStart(2, '0')}-${clock[2].padStart(2, '0')}T${String(hour).padStart(2, '0')}:${clock[5]}:${clock[6]}-04:00`;
    assert.equal(sample.observedAt, new Date(independentTime).toISOString());
  }
  const quality = validateTripQuality(trip);
  assert.deepEqual(calculateTripStatistics(trip), { durationSeconds: 662, maximumSpeedKmh: 83.7 });
  assert.deepEqual(
    quality.gaps.map((gap) => gap.toSequence),
    [1, 265, 323, 326, 559, 569],
  );
  assert.equal(quality.intervals.filter((interval) => interval.routeEligible).length, 615);
  assert.equal(quality.intervals.filter((interval) => interval.accelerationEligible).length, 615);
  assert.equal(quality.coverage, 1);
  assert.equal(quality.speedCoverage, 1);
  assert.deepEqual(validateTripQuality(JSON.parse(JSON.stringify(trip))), quality);
  assert.equal(JSON.stringify(trip), before);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), digest);
  console.log(
    'PASS: original Azure CSV; all 622 source rows/fields/order/units preserved; independent Toronto timestamps match; 662 seconds; 83.7 km/h; six duplicate-time gaps; 615 eligible intervals; full quality unchanged after serialization; source checksum unchanged.',
  );
} catch {
  console.error('FAIL: private source verification failed. No source readings printed.');
  process.exitCode = 1;
}
