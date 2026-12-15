import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { PillButton } from '@/components/ui/PillButton';
import { SearchField } from '@/components/ui/SearchField';
import { Sheet } from '@/components/ui/Sheet';
import { RADIO_COUNTRIES, RADIO_GENRES, RADIO_LANGUAGES, RADIO_ORDERS, type StationOrder } from '@/config/radio';
import { foldText } from '@/services/matching';
import { DEFAULT_FILTER, type RadioFilter } from '@/services/radioView';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

/** „Filtern“ im Radio-Tab. Wird bei jedem Öffnen neu eingehängt, der Entwurf beginnt also beim aktuellen Filter. */
export function RadioFilterSheet({ filter, onApply, onClose }: { filter: RadioFilter; onApply: (f: RadioFilter) => void; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [draft, setDraft] = useState(filter);
  const [picking, setPicking] = useState(false);
  const [countryText, setCountryText] = useState('');
  const change = (patch: Partial<RadioFilter>) => setDraft((d) => ({ ...d, ...patch }));

  if (picking) {
    const wanted = foldText(countryText);
    const hits = RADIO_COUNTRIES.filter((c) => foldText(c.label).includes(wanted));
    return (
      <Sheet visible title="Land wählen" onClose={() => setPicking(false)}>
        <SearchField value={countryText} onChangeText={setCountryText} placeholder="Land suchen …" accessibilityLabel="Land suchen" />
        <View style={styles.rows}>
          {hits.map((c) => (
            <ChoiceRow
              key={c.code}
              label={c.label}
              selected={c.code === draft.country}
              onPress={() => {
                change({ country: c.code });
                setCountryText('');
                setPicking(false);
              }}
            />
          ))}
          {hits.length === 0 ? <Text style={styles.hint}>Kein Land gefunden.</Text> : null}
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet visible title="Sender filtern" onClose={onClose}>
      <Group label="Land">
        <Pressable
          onPress={() => setPicking(true)}
          accessibilityRole="button"
          accessibilityLabel={`Land: ${RADIO_COUNTRIES.find((c) => c.code === draft.country)?.label}. Ändern`}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
          <Text style={styles.rowText}>{RADIO_COUNTRIES.find((c) => c.code === draft.country)?.label}</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>
      </Group>
      <Group label="Genre (mehrere möglich)">
        <View style={styles.chips}>
          {RADIO_GENRES.map((g) => {
            const on = draft.tags.includes(g.tag);
            return (
              <Chip
                key={g.tag}
                label={g.label}
                active={on}
                onPress={() => change({ tags: on ? draft.tags.filter((t) => t !== g.tag) : [...draft.tags, g.tag] })}
              />
            );
          })}
        </View>
      </Group>
      <Group label="Sprache">
        <View style={styles.chips}>
          {RADIO_LANGUAGES.map((l) => (
            <Chip key={l.language} label={l.label} active={l.language === draft.language} onPress={() => change({ language: l.language })} />
          ))}
        </View>
      </Group>
      <View style={styles.rows}>
        <ChoiceRow label="Beliebt (die 200 meistgehörten)" multi selected={draft.popular} onPress={() => change({ popular: !draft.popular })} />
        <ChoiceRow label="Nur hohe Qualität (ab 128 kbps)" multi selected={draft.highQuality} onPress={() => change({ highQuality: !draft.highQuality })} />
        <ChoiceRow label="Nur meine Lieblingssender" multi selected={draft.favoritesOnly} onPress={() => change({ favoritesOnly: !draft.favoritesOnly })} />
      </View>
      <View style={styles.buttons}>
        <PillButton label="Zurücksetzen" onPress={() => setDraft(DEFAULT_FILTER)} style={styles.button} />
        <PillButton label="Anwenden" variant="primary" onPress={() => onApply(draft)} style={styles.button} />
      </View>
    </Sheet>
  );
}

export function RadioSortSheet({ order, onSelect, onClose }: { order: StationOrder; onSelect: (o: StationOrder) => void; onClose: () => void }) {
  const styles = useStyles();
  return (
    <Sheet visible title="Sender sortieren" onClose={onClose}>
      <View style={styles.rows}>
        {RADIO_ORDERS.map((o) => (
          <ChoiceRow key={o.order} label={o.label} selected={o.order === order} onPress={() => onSelect(o.order)} />
        ))}
      </View>
    </Sheet>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function ChoiceRow({ label, selected, multi, onPress }: { label: string; selected: boolean; multi?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const icon = multi ? (selected ? 'checkbox' : 'square-outline') : selected ? 'radio-button-on' : 'radio-button-off';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
      <Text style={styles.rowText}>{label}</Text>
      <Ionicons name={icon} size={20} color={selected ? colors.accent : colors.textMuted} />
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  group: { gap: spacing.sm },
  label: { color: colors.textMuted, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  rows: { gap: 7 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 44,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md + 1,
    paddingHorizontal: spacing.lg,
  },
  rowPressed: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
  rowText: { flex: 1, color: colors.text, fontSize: fonts.size.body },
  buttons: { flexDirection: 'row', gap: spacing.md },
  button: { flex: 1, minHeight: 44, justifyContent: 'center' },
}));
