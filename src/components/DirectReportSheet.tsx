import { getNetworkStateAsync } from 'expo-network';
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';

import { PillButton } from '@/components/ui/PillButton';
import { Sheet } from '@/components/ui/Sheet';
import { getConsent, MAX_MESSAGE, MAX_NAME, needsRestart, reportPreview, sendReport, setConsent } from '@/services/observe';
import { usePrivateSession } from '@/services/privacy';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

type Step = 'write' | 'preview';

/**
 * „Bericht direkt senden“ (v9.3, Block 7): Nachricht, Name freiwillig, Vorschau dessen, was wirklich geht.
 * `diagnosis` liefert den Diagnose-Bericht (Versionen, letzte Fehler, Starts); Kopieren und Teilen bleiben daneben.
 */
export function DirectReportSheet({ visible, onClose, diagnosis }: { visible: boolean; onClose: () => void; diagnosis: () => Promise<string> }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const isPrivate = usePrivateSession();
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [report, setReport] = useState('');
  const [step, setStep] = useState<Step>('write');
  const [consent, setConsentState] = useState<'granted' | 'missing' | 'restart'>('missing');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setStep('write');
    diagnosis().then(setReport, () => setReport(''));
    getConsent().then(
      (c) => setConsentState(needsRestart() ? 'restart' : c === 'granted' ? 'granted' : 'missing'),
      () => setConsentState('missing'),
    );
  }, [visible, diagnosis]);

  const preview = reportPreview({ message, name, report });

  const send = async () => {
    setSending(true);
    try {
      if (consent === 'missing') await setConsent('granted');
      const online = (await getNetworkStateAsync().catch(() => null))?.isInternetReachable !== false;
      const result = await sendReport({ message, name, report }, online);
      onClose();
      setMessage('');
      toast.show(
        result === 'handed'
          ? 'Bericht abgeschickt. Ob er angekommen ist, meldet das Handy nicht.'
          : result === 'queued'
            ? 'Wird gesendet, sobald Internet da ist.'
            : 'In der privaten Sitzung wird nichts gesendet.',
        5000,
      );
    } catch (e) {
      toast.show(`Senden fehlgeschlagen: ${errorText(e)}`, 4000);
    } finally {
      setSending(false);
    }
  };

  const blocked = isPrivate ? 'In der privaten Sitzung sendet HomeBeat nichts.' : consent === 'restart' ? 'Die Fehlerberichte waren in dieser Sitzung aus (ausgeschaltet oder private Sitzung). Senden geht erst wieder nach einem Neustart der App.' : null;

  return (
    <Sheet visible={visible} title="Bericht direkt senden" onClose={onClose}>
      {step === 'write' ? (
        <>
          <View>
            <Text style={styles.label}>Was ist passiert?</Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder="z. B. Der Song bricht nach einer Minute ab"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, styles.multi]}
              accessibilityLabel="Nachricht"
              multiline
              maxLength={MAX_MESSAGE}
            />
            <Text style={styles.hint}>
              {message.length} / {MAX_MESSAGE} Zeichen
            </Text>
          </View>
          <View>
            <Text style={styles.label}>Dein Name (freiwillig)</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="damit Sascha weiß, von wem der Bericht kommt"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              accessibilityLabel="Name, freiwillig"
              maxLength={MAX_NAME}
            />
          </View>
          <Text style={styles.hint}>Mitgeschickt wird der Diagnose-Bericht (Versionen, letzte Abspielfehler, Starts der App). Playlists und Verlauf gehören nicht dazu.</Text>
          <PillButton label="Vorschau" variant="primary" onPress={() => setStep('preview')} disabled={!message.trim()} style={styles.button} />
        </>
      ) : (
        <>
          <Text style={styles.label}>So geht der Bericht raus</Text>
          <ScrollView style={styles.preview} nestedScrollEnabled>
            <Text style={styles.previewText}>
              {[`Nachricht: ${preview.message}`, preview.name ? `Name: ${preview.name}` : 'Name: –', '', preview.report].join('\n')}
            </Text>
          </ScrollView>
          {consent === 'missing' && !blocked ? (
            <Text style={styles.hint}>Mit dem Senden schaltest du die Fehlerberichte ein (Einstellungen → Privatsphäre, dort jederzeit wieder aus).</Text>
          ) : null}
          {blocked ? <Text style={styles.hint}>{blocked}</Text> : null}
          <View style={styles.row}>
            <PillButton label="Zurück" onPress={() => setStep('write')} style={styles.flex} />
            <PillButton
              label={sending ? 'Wird gesendet …' : consent === 'missing' ? 'Zustimmen und senden' : 'Senden'}
              variant="primary"
              onPress={() => void send()}
              disabled={sending || !!blocked}
              style={styles.flex}
            />
          </View>
        </>
      )}
    </Sheet>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  label: { color: colors.textMuted, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold, marginBottom: 5 },
  hint: { color: colors.textMuted, fontSize: fonts.size.sm, lineHeight: 16 },
  input: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md + 1,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    color: colors.text,
    fontSize: fonts.size.md,
    minHeight: 44,
  },
  multi: { minHeight: 100, textAlignVertical: 'top' },
  preview: { maxHeight: 260, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  previewText: { color: colors.text, fontSize: fonts.size.caption },
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1, minHeight: 44, justifyContent: 'center' },
  button: { minHeight: 44, justifyContent: 'center' },
}));
