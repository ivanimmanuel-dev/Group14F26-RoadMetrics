# Using RoadMetrics

## Record a trip

Choose a driver, open **Home**, and tap **Start Trip**. Allow precise location access when asked. In an installed Android build, recording continues when you switch apps or lock the phone. Android shows a recording notification; open RoadMetrics and tap **End Trip** to stop. In Expo Go, keep Home open while recording because it cannot run the Android recording service.

Tap **End Trip** to save. Open **Trips** to review the route, duration and maximum speed. Use the expand button on a saved route to zoom and move around the map.

GPS positions are estimates. They may shift slightly while the phone is stationary, and indoor reception can leave gaps. A saved trip can still be available when there is not enough usable GPS data to draw a route or calculate a score.

## Resume or retry

Force-closing the app, restarting the phone, revoking location permission, or Android stopping the service can interrupt recording. Home explains what happened when you return. Choose **Resume Trip** to continue collecting locations, or **End Trip** to finish with the readings already collected. Trip duration includes the time between the original start and end, including interruptions.

If a save fails, retry from Home or open **Trips** and choose **Retry pending saves**. Pending drafts stay on the device and belong to the account that recorded them. Repeated retries save the same trip rather than creating extra copies.

## Review trips and scores

The **All trips**, **Recorded** and **Imported** filters organize your saved trips. Open a trip and choose **View driving analysis** to see its score and driving events. Select an event to inspect its timestamps and supporting readings. See [how scoring works](scoring.md).

The **Progress** tab compares the selected driver's results over the last 7 days, last 30 days or a custom period. Imported example trips do not contribute to driving progress.

## Manage drivers

Open **Profile** to create, rename or select drivers. Each driver's trips remain separate. Finish and save an active or pending trip before changing drivers. Renaming a driver keeps their existing trips linked to that profile.

To delete a driver, first select a different driver and delete the saved trips belonging to the profile being removed. Finish any active recordings or pending saves for that driver before deleting their profile.

## Share results

Under **Profile > Manage sharing**, enter an existing account's email address. Choose **Summaries only** or **Summaries and routes** for the selected driver. Change or revoke access from the same screen.

Viewers open **Trips > Shared with me**. Where route access is granted, **View route** expands the saved route beneath the trip. Sharing results does not let viewers edit or delete the owner's trips.

## Delete a trip

Open a trip you own, choose **Delete trip**, and confirm. This permanently removes the saved trip, its readings and its analysis. Cancel leaves the trip unchanged.

## Try an example

When running locally in Expo, open **Trips > Load CSV test trip**. This loads a bundled synthetic example with fictional coordinates, labelled as imported test data. It contains 622 readings over 11 minutes 2 seconds, reaches 83.7 km/h and produces a score of 96. Loading it again reuses the saved example; deleting it allows a fresh copy to be loaded.

## Staff activity

Authorized staff can open **Profile > Staff activity** to view aggregate trip and analysis counts for a date range. Reports may update when devices reconnect. Staff access does not grant access to another account's private trip routes. Deployment administrators can follow the [setup guide](setup.md#staff-access) to manage staff access.
