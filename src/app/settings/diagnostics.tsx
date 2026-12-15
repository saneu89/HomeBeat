import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Share, Text, View } from 'react-native';

import { Group, Row, SettingsPage, useSettingsStyles } from '@/components/settings/SettingsKit';
import { PillButton } from '@/components/ui/PillButton';
import { testSources } from '@/services/DiagnosticsService';
import { recentPlaybackErrors } from '@/services/errorLog';
import { toast } from '@/services/toastStore';

/** Diagnose: Quellen testen, letzte Abspielfehler, Bericht teilen. */
export default function DiagnosticsScreen() {
  const settingsStyles = useSettingsStyles();
  const [report, setReport] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const errors = recentPlaybackErrors();

  const run = async () => {
    setTesting(true);
    try {
      setReport(await testSources());
    } catch (e) {
      setReport(`Quellentest fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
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
          desc="Sucht bei jeder Quelle einen bekannten Song und probiert jeden Abrufweg einzeln (bei YouTube jeden Client-Typ). Der Bericht enthält auch die letzten Abspielfehler.">
          <View style={settingsStyles.buttonRow}>
            <PillButton label={testing ? 'Teste Quellen …' : 'Quellen testen'} onPress={run} disabled={testing} />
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
      <Group title="Letzte Abspielfehler">
        {errors.length === 0 ? (
          <Row desc="Seit dem Start der App gab es keine Abspielfehler." />
        ) : (
          errors.map((e, i) => (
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
    </SettingsPage>
  );
}
