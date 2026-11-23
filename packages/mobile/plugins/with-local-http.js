/**
 * Fork builds talk to the dev stack on the Mac over plain HTTP (http://10.0.2.2:8794 and the base-anvil RPC), which
 * Android release builds refuse by default. NOREN_ALLOW_HTTP=1 at prebuild time allows cleartext traffic for such a
 * build; without it (any mainnet build) the app stays HTTPS-only.
 */
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withLocalHttp(config) {
  if (process.env.NOREN_ALLOW_HTTP !== "1") return config;
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = "true";
    return c;
  });
};
