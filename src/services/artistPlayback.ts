import { getProvider } from '@/providers';
import { parseItemId, type UnifiedItem } from '@/types/UnifiedItem';
import { shuffled } from '@/utils/shuffle';

import { AudioPlayerService } from './AudioPlayerService';
import { allowedPages } from './playbackSettings';
import { toast } from './toastStore';

/**
 * Alle Songs eines Künstlers („Alle Songs“-Liste) abspielen: startet mit der ersten geladenen Seite,
 * der Rest kommt im Hintergrund dazu – bei Zufallswiedergabe zufällig eingemischt.
 * Wählt der Nutzer inzwischen etwas anderes, endet das Nachladen.
 */
export async function playArtistSongs(artist: UnifiedItem, shuffle: boolean): Promise<void> {
  const source = getProvider(parseItemId(artist.id).source)?.artistSongs?.(artist.id);
  if (!source) throw new Error('Für diese Quelle gibt es keine Songliste des Künstlers.');
  const pages = allowedPages(source);
  let page = await pages.next();
  while (!page.done && page.value.length === 0) page = await pages.next();
  if (page.done) throw new Error('Keine Songs gefunden.');

  const started = AudioPlayerService.playItems(shuffle ? shuffled(page.value) : page.value, 0, undefined, artist);
  const session = AudioPlayerService.queueSession();
  void (async () => {
    try {
      for await (const more of pages) {
        if (AudioPlayerService.queueSession() !== session) return;
        if (more.length > 0) AudioPlayerService.addToQueue(more, { shuffle, context: artist });
      }
    } catch {
      if (AudioPlayerService.queueSession() === session) toast.show('Nicht alle Songs des Künstlers konnten geladen werden.');
    }
  })();
  await started;
}
