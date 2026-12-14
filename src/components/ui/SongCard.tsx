import type { ReactNode } from 'react';

import { longPressMenu } from '@/services/playlistStore';
import { SOURCE_BADGE, TYPE_ICON, type UnifiedItem } from '@/types/UnifiedItem';
import { formatDuration } from '@/utils/format';

import { TrackCard } from './TrackCard';

/** Ein Titel einer Liste; langes Drücken öffnet das Menü. `meta` ersetzt die Dauer rechts, `detail` das Album. */
export function SongCard({ item, onPress, meta, detail }: { item: UnifiedItem; onPress: () => void; meta?: ReactNode; detail?: string }) {
  return (
    <TrackCard
      title={item.title}
      subtitle={[item.unresolved && '⚠ Keine Quelle gefunden', item.artist, detail ?? item.album].filter(Boolean).join(' • ')}
      badge={SOURCE_BADGE[item.source]}
      artworkUrl={item.artworkUrl}
      fallbackIcon={TYPE_ICON[item.type]}
      onPress={onPress}
      onLongPress={longPressMenu(item)}
      downloadId={item.id}
      meta={meta ?? [item.isExplicit ? 'E' : '', formatDuration(item.durationSec)].filter(Boolean).join(' · ')}
    />
  );
}
