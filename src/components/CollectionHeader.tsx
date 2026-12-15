import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HeartButton } from '@/components/player/PlayerButtons';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import type { UnifiedItem } from '@/types/UnifiedItem';

interface Props {
  title: string;
  artworkUrl?: string;
  fallbackIcon: string;
  /** Künstler bzw. Ersteller. */
  subtitle?: string;
  /** Jahr, Anzahl Titel, Gesamtdauer. */
  facts: string;
  description?: string;
  /** Eintrag für das Herz; fehlt bei Listen ohne eigene Kennung (Charts, Genres). */
  item?: UnifiedItem;
  /** Abspielknöpfe. */
  children: ReactNode;
}

/** Kopf einer Detail- oder Listenseite: Titelbild, Name, Angaben, Knöpfe. */
export function CollectionHeader({ title, artworkUrl, fallbackIcon, subtitle, facts, description, item, children }: Props) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <View style={styles.cover}>
          {artworkUrl ? (
            <Image source={{ uri: artworkUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Text style={styles.emoji}>{fallbackIcon}</Text>
          )}
        </View>
        <View style={styles.texts}>
          <Text style={styles.title} numberOfLines={3}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
          <Text style={styles.facts}>{facts}</Text>
        </View>
        {item ? <HeartButton item={item} size={26} /> : null}
      </View>
      {children}
      {description ? (
        <Pressable
          onPress={() => setExpanded((e) => !e)}
          accessibilityRole="button"
          accessibilityHint={expanded ? 'Beschreibung einklappen' : 'Ganze Beschreibung zeigen'}>
          <Text style={styles.description} numberOfLines={expanded ? undefined : 4}>
            {description}
          </Text>
          <Text style={styles.more}>{expanded ? 'Weniger' : 'Mehr'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  container: { gap: spacing.lg, marginBottom: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  cover: {
    width: 116,
    height: 116,
    borderRadius: radius.lg,
    backgroundColor: colors.iconTile,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  emoji: { fontSize: 44 },
  texts: { flex: 1, gap: spacing.xs },
  title: { color: colors.text, fontSize: fonts.size.xl, fontWeight: fonts.weight.heavy },
  subtitle: { color: colors.text, fontSize: fonts.size.body },
  facts: { color: colors.textMuted, fontSize: fonts.size.caption },
  description: { color: colors.textMuted, fontSize: fonts.size.caption, lineHeight: 18 },
  more: { color: colors.accentTextSoft, fontSize: fonts.size.caption, fontWeight: fonts.weight.semibold, marginTop: spacing.xs },
}));
