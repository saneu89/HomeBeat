import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { DragList } from '@/components/ui/DragList';
import { parseLayout, sectionTitle, type HomeLayout } from '@/services/home';
import { getHomeLayout, setHomeLayout } from '@/services/HomeService';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

/** Startseite anpassen: Abschnitte ein- und ausblenden, Reihenfolge per Griff. */
export default function HomeSettingsScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [layout, setLayout] = useState<HomeLayout | null>(null);

  useEffect(() => {
    getHomeLayout().then(setLayout, () => setLayout(parseLayout(null)));
  }, []);

  const change = (next: HomeLayout) => {
    setLayout(next);
    setHomeLayout(next).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000));
  };

  return (
    <DetailScreen title="Startseite anpassen">
      {layout ? (
        <DragList
          items={layout.order}
          keyOf={(id) => id}
          labelOf={sectionTitle}
          onReorder={(order) => change({ ...layout, order })}
          header={<Text style={styles.hint}>Zum Sortieren am Griff ziehen. Abschnitte ohne Inhalt erscheinen nicht auf der Startseite.</Text>}
          renderRow={(id, handle) => (
            <View style={styles.row}>
              <Text style={styles.label}>{sectionTitle(id)}</Text>
              <Switch
                value={!layout.hidden.includes(id)}
                onValueChange={(on) => change({ ...layout, hidden: on ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id] })}
                trackColor={{ true: colors.accent, false: colors.border }}
                thumbColor={colors.thumb}
                accessibilityLabel={`${sectionTitle(id)} anzeigen`}
              />
              {handle}
            </View>
          )}
        />
      ) : null}
    </DetailScreen>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  hint: { color: colors.textMuted, fontSize: fonts.size.caption, lineHeight: 18, marginBottom: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: 56,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
  },
  label: { flex: 1, color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
}));
