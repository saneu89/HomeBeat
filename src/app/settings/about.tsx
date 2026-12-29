import Constants from 'expo-constants';
import { Image } from 'expo-image';
import * as Updates from 'expo-updates';
import { useCallback, useState } from 'react';
import { Platform, Share, Text, View } from 'react-native';

import { ActionRow, Group, Row, SettingsPage, SwitchRow, useSettingsStyles } from '@/components/settings/SettingsKit';
import { ABOUT } from '@/config/about';
import licenses from '@/config/licenses.json';
import { songRecognitionAvailable } from '@/providers/shazam';
import { DirectReportSheet } from '@/components/DirectReportSheet';
import { diagnosisReport } from '@/services/DiagnosticsService';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { SOURCE_NAMES } from '@/types/UnifiedItem';

const YT_VERSION = licenses.find((l) => l.name === 'youtubei.js')?.version ?? '–';

/** z. B. „samsung SM-A546B, Android 14“. */
function deviceText(): string {
  if (Platform.OS !== 'android') return `${Platform.OS} ${String(Platform.Version)}`;
  const c = Platform.constants as { Brand?: string; Model?: string; Release?: string };
  return `${[c.Brand, c.Model].filter(Boolean).join(' ') || 'Android-Gerät'}, Android ${c.Release ?? String(Platform.Version)}`;
}

/** Über HomeBeat (Plan v9.0, A5). */
export default function AboutScreen() {
  const settingsStyles = useSettingsStyles();
  const styles = useStyles();
  const version = Constants.expoConfig?.version ?? '–';
  // Bei der eingebauten Fassung ist das der Tag des APK-Builds, sonst der des Updates.
  const date = Updates.createdAt ? Updates.createdAt.toLocaleDateString('de-DE') : null;
  const [withReport, setWithReport] = useState(true);
  const [direct, setDirect] = useState(false);
  const diagnosis = useCallback(async () => (withReport ? diagnosisReport() : ''), [withReport]);

  const feedback = async () =>
    Share.share({
      message: [
        'Feedback zu HomeBeat:',
        '',
        '(Hier schreiben, was dir aufgefallen ist.)',
        '',
        '—',
        `HomeBeat ${version}${date ? ` (Stand ${date})` : ''}`,
        `Gerät: ${deviceText()}`,
        ...(withReport ? ['', await diagnosisReport()] : []),
      ].join('\n'),
    });

  return (
    <SettingsPage title="Über HomeBeat">
      <View style={styles.hero}>
        <View style={styles.logoTile}>
          <Image source={require('@/assets/images/logo-header.png')} style={styles.logo} contentFit="contain" accessibilityLabel="HomeBeat Logo" />
        </View>
        <Text style={styles.name}>
          Home<Text style={styles.accent}>Beat</Text>
        </Text>
        <Text style={settingsStyles.desc}>
          Version {version}
          {date ? ` · Stand ${date}` : ''}
        </Text>
        <Text style={settingsStyles.desc}>YouTube-Baustein youtubei.js {YT_VERSION}</Text>
        <Text style={settingsStyles.text}>Entwickelt von {ABOUT.developer}</Text>
      </View>

      <Group title="Hinweise">
        <Row
          desc={
            'HomeBeat ist eine private App für Familie und Freunde. Keine Weitergabe, kein Verkauf, keine Veröffentlichung in App-Stores. ' +
            'Nutzung ohne Gewähr. Alle Musikinhalte gehören den jeweiligen Rechteinhabern und kommen von öffentlich zugänglichen Quellen.'
          }
        />
      </Group>

      <Group title="Datenschutz">
        <Row
          desc={
            'Keine Konten, keine Werbung, keine Nutzungsstatistik. Playlists, Favoriten, Verlauf und Einstellungen bleiben auf diesem Handy. ' +
            'Zum Suchen und Abspielen fragt die App die Musikquellen direkt an – ohne eigenen Server dazwischen. ' +
            'Nur wenn du zustimmst (Einstellungen → Privatsphäre), gehen über Expo an Sascha: Meldungen zu Abstürzen und endgültigen Abspielfehlern, ' +
            'einmal am Tag Zahlen zur Wiedergabe (Anzahl Songs, Ladezeiten, Abrufwege) und die Startzeit der App, dazu App-Version, Handy-Modell, Sprache und ungefähres Land – ' +
            'ohne Playlists, Verlauf, Songtitel oder Suchen. In der privaten Sitzung geht nichts raus. Dasselbe gilt für Berichte, die du selbst sendest.'
          }
        />
        {songRecognitionAvailable() ? (
          <Row
            label="Songerkennung"
            desc={
              'Das Mikrofon läuft nur, solange „Hört zu …“ zu sehen ist. Der Ton bleibt auf dem Handy; an den Erkennungsdienst von Shazam ' +
              'geht nur ein Fingerabdruck der Musik (Frequenzspitzen, keine Aufnahme) mit Uhrzeit und Zeitzone, kein Standort.'
            }
          />
        ) : null}
      </Group>

      <Group title="Musikquellen">
        <Row value="alle aktiv" desc="Werden bei jeder Suche automatisch gemeinsam durchsucht.">
          <View style={settingsStyles.chips}>
            {SOURCE_NAMES.map((s) => (
              <Text key={s.id} style={settingsStyles.chip}>
                {s.name}
              </Text>
            ))}
          </View>
        </Row>
      </Group>

      <Group>
        <ActionRow label="Open-Source-Lizenzen" desc="Verwendete Bibliotheken" href="/settings/licenses" />
      </Group>

      <Group title="Feedback">
        <SwitchRow
          label="Diagnose-Bericht anhängen"
          desc="Version, Update-Stand und die letzten Abspielfehler – hilft bei der Fehlersuche."
          value={withReport}
          onChange={setWithReport}
        />
        <ActionRow label="Feedback senden" desc="Öffnet das Teilen-Menü, z. B. für WhatsApp oder E-Mail" onPress={feedback} />
        <ActionRow label="Bericht direkt senden" desc="Ohne Teilen-Menü, mit Vorschau. Geht an Sascha über Expo." onPress={() => setDirect(true)} />
      </Group>
      <DirectReportSheet visible={direct} onClose={() => setDirect(false)} diagnosis={diagnosis} />
    </SettingsPage>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  hero: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  logoTile: {
    width: 72,
    height: 72,
    borderRadius: radius.lg,
    backgroundColor: colors.logoTile,
    borderWidth: 1.5,
    borderColor: colors.accentBorder,
    padding: 6,
  },
  logo: { width: '100%', height: '100%' },
  name: { color: colors.text, fontSize: fonts.size.xxl, fontWeight: fonts.weight.heavy },
  accent: { color: colors.accent },
}));
