// Adds values that must not be committed to app.json. GOOGLE_MAPS_API_KEY is an
// Android Maps SDK key, restricted to this app's package name in Google Cloud and
// supplied at build time as an EAS environment variable.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    config: { ...config.android?.config, googleMaps: { apiKey: process.env.GOOGLE_MAPS_API_KEY } },
  },
});
