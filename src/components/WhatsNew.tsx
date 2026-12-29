import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { PillButton } from '@/components/ui/PillButton';
import { Sheet } from '@/components/ui/Sheet';
import type { ChangelogEntry } from '@/config/changelog';
import { markWhatsNewSeen, pendingWhatsNew, type WhatsNew } from '@/services/whatsNew';
import { fonts, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';

/** Einträge des Änderungsverlaufs; das erste Wort („Neu:“, „Besser:“, „Behoben:“) hervorgehoben. */
export function ChangelogList({ entries }: { entries: readonly ChangelogEntry[] }) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {entries.map((e) => (
        <View key={e.id} style={styles.entry}>
          <Text style={styles.title} accessibilityRole="header">
            {e.title} <Text style={styles.date}>· {e.date}</Text>
          </Text>
          {e.items.map((item) => {
            const [, kind, rest] = /^(\S+:)\s*(.*)$/.exec(item) ?? [item, '', item];
            return (
              <Text key={item} style={styles.item}>
                {kind ? <Text style={styles.kind}>{kind} </Text> : null}
                {rest}
              </Text>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Fenster „Was ist neu in HomeBeat“: einmal nach einem Update (bzw. bei einer neuen Mitteilung). Liegt im RootLayout. */
/** `onDone`: geschlossen oder nichts zu zeigen – danach darf das nächste Fenster kommen. */
export function WhatsNewSheet({ ready, onDone }: { ready: boolean; onDone?: () => void }) {
  const styles = useStyles();
  const [data, setData] = useState<WhatsNew | null>(null);

  useEffect(() => {
    if (!ready) return;
    pendingWhatsNew()
      .catch(() => null)
      .then((d) => {
        setData(d);
        if (!d) onDone?.();
      });
  }, [ready, onDone]);

  if (!data) return null;
  const close = () => {
    void markWhatsNewSeen(data).catch(() => undefined);
    setData(null);
    onDone?.();
  };
  return (
    <Sheet visible title="Was ist neu in HomeBeat" onClose={close} closeButton={false}>
      {data.news ? <Text style={styles.news}>{data.news.text}</Text> : null}
      <ChangelogList entries={data.entries} />
      <PillButton label="Alles klar" variant="primary" onPress={close} style={styles.button} />
    </Sheet>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  list: { gap: spacing.xl },
  entry: { gap: spacing.sm },
  title: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.bold },
  date: { color: colors.textMuted, fontWeight: fonts.weight.regular },
  item: { color: colors.textMuted, fontSize: fonts.size.body, lineHeight: 20 },
  kind: { color: colors.accentText, fontWeight: fonts.weight.semibold },
  news: { color: colors.text, fontSize: fonts.size.body, lineHeight: 20 },
  button: { minHeight: 48, justifyContent: 'center' },
}));
