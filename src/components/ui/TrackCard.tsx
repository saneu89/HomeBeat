import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useDownload } from '@/services/DownloadService';
import { fonts, radius, sizes } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

import { Artwork } from './Artwork';
import { EmojiIcon } from './EmojiIcon';
import { SourceBadge } from './SourceBadge';

interface Props {
  title: string;
  subtitle?: string;
  badge?: string;
  artworkUrl?: string;
  /** Emoji als Symbol, wenn kein Cover vorhanden ist. */
  fallbackIcon?: string;
  /** Rundes Bild (Künstler). */
  round?: boolean;
  meta?: ReactNode;
  /** Kleines Zeichen vor dem Untertitel (z. B. Offline-Stand einer Playlist). */
  subtitleIcon?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  /** ID des Songs: zeigt ✓, wenn er heruntergeladen ist (und dann das gespeicherte Cover). */
  downloadId?: string;
}

export function TrackCard({
  title,
  subtitle,
  badge,
  artworkUrl,
  fallbackIcon = '🎵',
  round,
  meta,
  subtitleIcon,
  onPress,
  onLongPress,
  accessibilityLabel,
  downloadId,
}: Props) {
  const styles = useStyles();
  const { design } = useTheme();
  const download = useDownload(downloadId);
  const offline = download?.status === 'done';
  const cover = (offline && download.artworkUri) || artworkUrl;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.info}>
        <View style={[styles.icon, round && styles.round]}>
          <Artwork uri={cover} style={styles.artwork} recyclingKey={cover} fallback={<EmojiIcon icon={fallbackIcon} box={design.compact ? 32 : sizes.trackIcon} single={17} />} />
        </View>
        <View style={styles.texts}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {badge || subtitle || offline || subtitleIcon ? (
            <View style={styles.subRow}>
              {offline ? (
                <Text style={styles.check} accessibilityLabel="heruntergeladen">
                  ✓
                </Text>
              ) : null}
              {badge ? <SourceBadge label={badge} /> : null}
              {subtitleIcon}
              <Text style={styles.sub} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {typeof meta === 'string' ? <Text style={styles.meta}>{meta}</Text> : meta}
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors, corner, design }) => ({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: design.compact ? 5 : 11,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardPressed: { backgroundColor: colors.cardPressed, borderColor: colors.accentBorder },
  info: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1, minWidth: 0 },
  icon: {
    width: design.compact ? 32 : sizes.trackIcon,
    height: design.compact ? 32 : sizes.trackIcon,
    borderRadius: corner(radius.md),
    backgroundColor: colors.iconTile,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  round: { borderRadius: radius.pill },
  artwork: { width: '100%', height: '100%' },
  texts: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  subRow: { flexDirection: 'row', alignItems: 'center', marginTop: 1 },
  sub: { color: colors.textMuted, fontSize: fonts.size.caption, flexShrink: 1 },
  check: { color: colors.success, fontSize: fonts.size.caption, fontWeight: fonts.weight.bold, marginRight: 4 },
  meta: { color: colors.textMuted, fontSize: fonts.size.caption },
}));
