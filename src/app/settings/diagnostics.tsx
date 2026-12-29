import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Share, Text, View } from 'react-native';

import { Group, Row, SettingsPage, useSettingsStyles } from '@/components/settings/SettingsKit';
import { PillButton } from '@/components/ui/PillButton';
import { testSources, testYouTubeLong } from '@/services/DiagnosticsService';
import { recentPlaybackErrors, recentStarts, type PlaybackErrorEntry } from '@/services/errorLog';
import { startLogLines } from '@/services/startLog';
import { toast } from '@/services/toastStore';

/** Diagnose: Quellen testen, letzte Abspielfehler, Bericht teilen. */
export default function DiagnosticsScreen() {
  const settingsStyles = useSettingsStyles();
  const [report, setReport] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [starts, setStarts] = useState<string[]>([]);
  useEffect(() => {
    startLogLines().then(setStarts, () => undefined);
  }, []);

  const run = async (test: () => Promise<string>) => {
    setTesting(true);
    try {
      setReport(await test());
    } catch (e) {
      setReport(`Test fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  const copy = async () => {
    const done = !!report && (await Clipboard.setStringAsync(report).catch(() => false));
    toast.show(done ? 'Bericht kopiert' : 'Kopieren hat nicht geklappt.');
  };

  return (
    <SettingsPage title="Diagnose">
      <Group>
        <Row
          label="Quellen testen"
          desc="Sucht bei jeder Quelle einen bekannten Song und probiert jeden Abrufweg einzeln (bei YouTube jeden Client-Typ). Der Dauertest lädt bei YouTube auf jedem Weg bis zu 10 MB, lass die App dabei offen. Der Bericht enthält auch die letzten Abspielfehler und Ladezeiten.">
          <View style={settingsStyles.buttonRow}>
            <PillButton label={testing ? 'Teste Quellen …' : 'Quellen testen'} onPress={() => void run(testSources)} disabled={testing} />
            <PillButton label="YouTube-Dauertest (3 Min.)" onPress={() => void run(testYouTubeLong)} disabled={testing} />
            <PillButton label="Bericht kopieren" onPress={() => void copy()} disabled={!report || testing} />
            <PillButton label="Bericht teilen" onPress={() => report && Share.share({ message: report })} disabled={!report || testing} />
          </View>
          {report ? (
            <Text style={settingsStyles.report} selectable>
              {report}
            </Text>
          ) : null}
        </Row>
      </Group>
      <Entries title="Letzte Abspielfehler" entries={recentPlaybackErrors()} empty="Seit dem Start der App gab es keine Abspielfehler." />
      <Entries title="Ladezeiten" entries={recentStarts()} empty="Seit dem Start der App wurde noch nichts abgespielt." />
      <Group title="Starts der App">
        <Row desc="Wann und wodurch HomeBeat zuletzt gestartet wurde und ob dabei der Player eingerichtet wurde.">
          <Text style={settingsStyles.report} selectable>
            {starts.slice(1).join('\n')}
          </Text>
        </Row>
      </Group>
    </SettingsPage>
  );
}

function Entries({ title, entries, empty }: { title: string; entries: readonly PlaybackErrorEntry[]; empty: string }) {
  const settingsStyles = useSettingsStyles();
  return (
    <Group title={title}>
      {entries.length === 0 ? (
        <Row desc={empty} />
      ) : (
        entries.map((e, i) => (
          <Row key={`${e.at}-${i}`} label={e.song} desc={`${new Date(e.at).toLocaleString('de-DE')} – ${e.message}`}>
            {e.details.length > 0 ? (
              <Text style={settingsStyles.report} selectable>
                {e.details.join('\n')}
              </Text>
            ) : null}
          </Row>
        ))
      )}
    </Group>
  );
}
