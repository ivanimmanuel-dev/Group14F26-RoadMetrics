import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { normalizeSuppliedTripCsv, TripCsvError } from '../src/lib/trip-csv.ts';
import { createCsvTestTrip, CSV_TEST_TRIP } from '../src/fixtures/csv-test-trip.ts';
import { suppliedTripCsv } from '../src/fixtures/csv-test-trip-data.ts';
import { calculateTripStatistics } from '../src/lib/trip-statistics.ts';

const identity={id:'00000000-0000-4000-8000-000000000076',driverProfileId:'00000000-0000-4000-8000-000000000001'};
const header='Timestamp,Latitude,Longitude,Speed (km/h),Speed source\r\n';
const csv=(rows)=>header+rows.join('\r\n')+'\r\n';
const first='"9/12/2026, 3:18:04 PM",43.4672163,-80.56831702,0,gps';

test('the original 36,206 CSV bytes are retained and bundled unchanged',()=>{
  const bytes=readFileSync(new URL('../src/fixtures/csv/Test Trip-2026-09-12.csv',import.meta.url));
  assert.equal(bytes.length,36206);assert.equal(createHash('sha256').update(bytes).digest('hex'),CSV_TEST_TRIP.sha256);
  assert.deepEqual(Buffer.from(suppliedTripCsv),bytes);
});
test('622 source rows map in source order with the documented Toronto timestamp assumption',()=>{
  const trip=createCsvTestTrip(identity);assert.equal(trip.samples.length,622);
  assert.deepEqual(trip.samples.map(s=>s.sequence),Array.from({length:622},(_,i)=>i));
  assert.equal(trip.startedAt,'2026-09-12T19:18:04.000Z');assert.equal(trip.endedAt,'2026-09-12T19:29:06.000Z');
  assert.equal(trip.source,'csv');assert.equal(trip.isExample,true);
  assert.ok(trip.samples.every(s=>s.speedUnit==='km/h'&&s.source==='gps'));
  assert.equal(trip.samples[0].latitude,43.4672163);assert.equal(trip.samples[0].speed,0);
  assert.deepEqual(trip.samples[0],{...trip.samples[1],sequence:0});
  assert.deepEqual(calculateTripStatistics(trip),{durationSeconds:662,maximumSpeedKmh:83.7});
});
test('the conversion is independent of the host timezone',()=>{
  const script="import {createCsvTestTrip} from './src/fixtures/csv-test-trip.ts';console.log(createCsvTestTrip({id:'t',driverProfileId:'p'}).startedAt)";
  for(const TZ of ['UTC','America/Toronto','Asia/Tokyo']) {
    const output=execFileSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',script],{
      cwd:new URL('..',import.meta.url),env:{...process.env,TZ,NODE_NO_WARNINGS:'1'},encoding:'utf8'});
    assert.equal(output.trim(),'2026-09-12T19:18:04.000Z');
  }
});
test('new identities and returned arrays are independent between fixture uses',()=>{
  const a=createCsvTestTrip(identity),b=createCsvTestTrip({...identity,id:'other',driverProfileId:'other-profile'});
  a.samples[0].speed=999;assert.equal(b.samples[0].speed,0);assert.equal(b.id,'other');assert.equal(b.driverProfileId,'other-profile');
});
test('quoted timestamps, quoted numbers, BOM and LF are accepted without dropping rows',()=>{
  const trip=normalizeSuppliedTripCsv('\uFEFF'+csv([first,first.replace(',0,gps',',"1.5",gps')]).replaceAll('\r\n','\n'),identity);
  assert.equal(trip.samples.length,2);assert.equal(trip.samples[1].speed,1.5);
});
test('missing measurements stay null and finite invalid values are not silently repaired',()=>{
  const t=normalizeSuppliedTripCsv(csv(['"9/12/2026, 3:18:04 PM",,,0,gps','"9/12/2026, 3:18:05 PM",91,-181,-1,gps']),identity);
  assert.equal(t.samples[0].latitude,null);assert.equal(t.samples[0].longitude,null);assert.equal(t.samples[0].speed,0);
  assert.equal(t.samples[1].latitude,91);assert.equal(t.samples[1].longitude,-181);assert.equal(t.samples[1].speed,-1);
  const missing=normalizeSuppliedTripCsv(csv([first.replace(',0,gps',',,gps')]),identity);assert.equal(missing.samples[0].speed,null);
});
test('12 AM and 12 PM are converted explicitly',()=>{
  const t=normalizeSuppliedTripCsv(csv([first.replace('3:18:04 PM','12:00:00 AM'),first.replace('3:18:04 PM','12:00:00 PM')]),identity);
  assert.equal(t.startedAt,'2026-09-12T04:00:00.000Z');assert.equal(t.endedAt,'2026-09-12T16:00:00.000Z');
});
for(const [name,value] of [
  ['empty file',''],['header-only',header],['bad header',csv([first]).replace('Speed (km/h)','Speed')],
  ['unquoted comma timestamp',csv([first.replaceAll('"','')])],['unclosed quote',header+'"unfinished'],
  ['extra text after closing quote',csv([first.replace('PM"','PM"x')])],
  ['different date',csv([first.replace('9/12/2026','12/9/2026')])],['invalid time',csv([first.replace('3:18:04 PM','13:18:04 PM')])],
  ['unsupported source',csv([first.replace('gps','network')])],['invalid number',csv([first.replace(',0,gps',',NaN,gps')])],
  ['interior empty row',csv([first,'',first])],['reversed endpoints',csv([first.replace('3:18:04 PM','3:19:04 PM'),first])],
]) test(`rejects ${name} with a readable error`,()=>assert.throws(()=>normalizeSuppliedTripCsv(value,identity),TripCsvError));
test('missing trip/profile identity is rejected before constructing data',()=>{
  assert.throws(()=>normalizeSuppliedTripCsv(csv([first]),{...identity,id:' '}),/trip ID/);
  assert.throws(()=>normalizeSuppliedTripCsv(csv([first]),{...identity,driverProfileId:''}),/profile/);
});
