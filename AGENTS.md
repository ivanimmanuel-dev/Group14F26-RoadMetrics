# RoadMetrics

React Native app using Expo SDK 58, TypeScript and Expo Router.

## Working in this project

- Keep routes in `src/app`, shared UI in `src/components`, calculations in `src/lib` and persistence adapters in `src/storage`.
- Check the installed Expo version and its versioned documentation before changing Expo, React Native or Router APIs. Start at https://docs.expo.dev/versions/v58.0.0/ or https://docs.expo.dev/llms.txt.
- Install native packages with `npx expo install` to match the SDK.
- Configure native behavior through `app.json` and config plugins. The `ios` and `android` folders are generated.
- Add database changes as new files in `supabase/migrations`. Preserve existing migrations.
- Keep device credentials and local configuration outside Git.

## Checks

```bash
node --experimental-strip-types --test "tests/*.test.mjs"
npm test -- --runInBand
npm run lint
npx tsc --noEmit
```

Run lint and TypeScript checks before finishing changes. Run the tests covering the changed behavior. Use `npx expo-doctor` for SDK or configuration changes.

## Builds

Use EAS for installable builds. The `preview` profile in `eas.json` produces an Android APK. Expo Go can check the UI, but native configuration such as standalone Maps and launcher icons needs an installed build. See `docs/setup.md`.
