# Private source CSV acceptance (AB#76)

The supplied professor CSV remains an Azure attachment on story 27. The app and
GitHub use the agreed generated synthetic fixture. The original was downloaded
only for local verification outside Git, with no upload to Supabase or GitHub.

Run `node --experimental-strip-types scripts/verify-private-csv.mjs /private/path/to/source.csv`
after downloading the Azure attachment privately. This verifies all 622 source
rows independently against the converter: sequence, coordinates, speed, unit,
source and Toronto EDT timestamp mapping. It checks 662 seconds, 83.7 km/h, six
equal-time gaps and 615 eligible route/acceleration intervals. Serialization must
preserve the complete quality report, and the original checksum must not change.
On failure the tool suppresses source values instead of printing precise GPS
readings. No source path or fixture is embedded in the tool.

## Verified results

On November 15, 2026, against merged main `cdf8491`:

- The private original passed every row/field, timestamp, statistics and quality check.
- Existing event verification passed against both private-original and synthetic
  fixture modules: one speed-threshold episode, sequences 175–186, peak 83.7 km/h.
- Full repeated analysis of both fixtures produced identical results: score 96,
  four deducted points, one speed episode and 100% route/speed coverage. The
  existing local store and saved-trip coordinator preserved the original after
  saving/reopening and retained one current controlled result.
- All 36 focused boundary/quality regression tests passed. Earlier live checks
  in merged PRs #27/#28 established synthetic database round-trip, replacement,
  rollback and account-isolation behavior; the original was not uploaded there.

This completes the remaining local original-file checks for tasks 76, 79, 82 and
85 under the agreed source handling. It does not grant distribution permission
for the original or claim an Android UI run. Raw readings, source clock times,
account identities and credentials are excluded from this report.
