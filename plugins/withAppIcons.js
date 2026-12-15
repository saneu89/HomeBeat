// App-Symbol zur Auswahl (Standard, Dunkel, Bunt): Statt der MainActivity stehen drei Activity-Aliase auf dem
// Startbildschirm, von denen immer einer an ist. Umgeschaltet wird im Modul `system` (gleiche Namen!).
// Die Bilder „Dunkel“ und „Bunt“ liegen in modules/system/android/src/main/res (npm run icons).
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const ICONS = [
  { name: 'Standard', icon: '@mipmap/ic_launcher', round: '@mipmap/ic_launcher_round' },
  { name: 'Dunkel', icon: '@mipmap/homebeat_dunkel' },
  { name: 'Bunt', icon: '@mipmap/homebeat_bunt' },
];
const LAUNCHER = 'android.intent.category.LAUNCHER';

module.exports = function withAppIcons(config) {
  return withAndroidManifest(config, (cfg) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !f.category?.some((c) => c.$['android:name'] === LAUNCHER));
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    const others = (app['activity-alias'] ?? []).filter((a) => !a.$['android:name'].startsWith('.Icon'));
    app['activity-alias'] = [
      ...others,
      ...ICONS.map(({ name, icon, round }, i) => ({
        $: {
          'android:name': `.Icon${name}`,
          'android:targetActivity': '.MainActivity',
          'android:enabled': String(i === 0),
          'android:exported': 'true',
          'android:label': '@string/app_name',
          'android:icon': icon,
          'android:roundIcon': round ?? icon,
        },
        'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': LAUNCHER } }] }],
      })),
    ];
    return cfg;
  });
};
