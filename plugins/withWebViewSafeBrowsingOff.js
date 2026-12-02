// Safe Browsing der Android-WebView aus (wie NewPipe für die PO-Token-WebView; react-native-webview hat dafür keine Eigenschaft).
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withWebViewSafeBrowsingOff(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'android.webkit.WebView.EnableSafeBrowsing', 'false');
    return cfg;
  });
};
