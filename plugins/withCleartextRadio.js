// Viele Radiosender (Deutschland: gut ein Drittel) senden nur über http://. Android sperrt das in Release-Builds standardmäßig.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withCleartextRadio(config) {
  return withAndroidManifest(config, (cfg) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults).$['android:usesCleartextTraffic'] = 'true';
    return cfg;
  });
};
