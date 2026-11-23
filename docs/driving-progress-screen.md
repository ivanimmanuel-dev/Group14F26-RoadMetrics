# Progress screen (AB#106)

The **Progress** tab shows the selected driver's average score, trips driven, trips scored, driving time and driving events. Its score ring uses the same style as trip analysis. Recorded driving contributes to progress; imported example data remains separate.

Choose **Last 7 days**, **Last 30 days** or **Custom**. Date ranges use inclusive Toronto calendar dates. Custom dates are validated before they replace the applied range. A score change is shown only when the selected and preceding periods have comparable results.

The screen loads on focus and provides refresh and retry controls. The two preset periods share a cached read; changing drivers or accounts clears the previous screen's results. Saves, deletions and manual refresh invalidate cached data. Late responses cannot replace results for a different selection.

Screen and reader tests cover date validation, available and empty results, failed loads, refresh, account changes and period batching. Run the full tests, TypeScript and lint before merging changes.
