module.exports = ({ config }) => {
  if (process.env.EAS_BUILD === 'true') {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
    const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    if (!url || !key)
      throw new Error(
        'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in the Expo build environment.',
      );
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      // Report configuration without printing credentials.
    }
    if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password)
      throw new Error('EXPO_PUBLIC_SUPABASE_URL must be a valid HTTPS project URL.');
  }
  const mapsKey = process.env.GOOGLE_MAPS_API_KEY?.trim();

  if (
    process.env.EAS_BUILD === 'true' &&
    process.env.EAS_BUILD_PLATFORM === 'android' &&
    !mapsKey
  ) {
    throw new Error(
      'Set GOOGLE_MAPS_API_KEY in the Expo build environment before building Android.',
    );
  }

  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['react-native-maps', { androidGoogleMapsApiKey: mapsKey }],
      './plugins/with-android-release',
    ],
  };
};
