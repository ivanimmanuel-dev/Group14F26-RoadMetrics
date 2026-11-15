import { writeFile } from 'node:fs/promises';

// Entirely generated: no source attachment, observed route, or observation
// timestamps are read. Coordinates describe a fictional path near (0, 0).
const duplicates = new Set([1, 265, 323, 326, 559, 569]);
let elapsed = 0;
const rows = ['Timestamp,Latitude,Longitude,Speed (km/h),Speed source'];
for (let sequence = 0; sequence < 622; sequence++) {
  if (sequence > 0 && !duplicates.has(sequence)) elapsed += sequence >= 100 && sequence <= 146 ? 2 : 1;
  const minute = Math.floor(elapsed / 60), second = elapsed % 60;
  const clock = `12:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')} PM`;
  const latitude = (elapsed * 0.00001).toFixed(6);
  const longitude = (Math.sin(elapsed / 100) * 0.001).toFixed(6);
  let speed = sequence < 64 ? 0 : Math.round((30 + 10 * Math.sin(sequence / 30)) * 10) / 10;
  if (sequence >= 175 && sequence <= 186) speed = sequence === 180 ? 83.7 : 81;
  rows.push(`"9/12/2026, ${clock}",${latitude},${longitude},${speed},csv`);
}
if (elapsed !== 662) throw Error('Synthetic fixture duration changed.');
await writeFile(new URL('../src/fixtures/csv/Synthetic Test Trip.csv', import.meta.url), rows.join('\r\n') + '\r\n');
console.log('Generated fictional 622-reading trip; no attachment data was used.');
