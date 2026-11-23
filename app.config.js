module.exports = ({ config }) => {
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
    ],
  };
};
