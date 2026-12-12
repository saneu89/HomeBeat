import { localMusicAvailable, searchLocalMusic } from '@/services/localMusic';

import type { MusicProvider } from './MusicProvider';

/** Musikdateien auf dem Handy. Abgespielt werden sie über Schritt 1 des StreamResolvers. */
export const localProvider: MusicProvider = {
  id: 'local',
  name: 'Auf diesem Handy',
  supportedTypes: ['track'],
  isAvailable: () => localMusicAvailable,
  search: (query, options) => searchLocalMusic(query, options?.limit),
};
