import { archiveDescription, archiveStreamAttempts, archiveTracks, searchArchive } from './archive';
import type { MusicProvider } from './MusicProvider';

/**
 * LibriVox – gemeinfreie Hörbücher. Die LibriVox-API sucht nur exakte Titel bzw. Titelanfänge
 * (geprüft 05.12.2026: „alice“ → nicht gefunden); die Aufnahmen liegen aber alle im Internet Archive
 * (Sammlung „librivoxaudio“). Deshalb Suche und Kapitel über das Archiv.
 */
export const librivoxProvider: MusicProvider = {
  id: 'librivox',
  name: 'LibriVox',
  supportedTypes: ['audiobook'],
  isAvailable: () => true,
  search: (query, options) => searchArchive('librivox', 'audiobook', query, 'collection:librivoxaudio', options),
  // Ein Buch = Container; seine Kapitel sind ebenfalls „audiobook“ (langsamere Wiedergabe-Geschwindigkeit greift).
  getAlbumTracks: (book) => archiveTracks(book, 'audiobook'),
  getDescription: archiveDescription,
  streamAttempts: (item) => archiveStreamAttempts(item),
};
