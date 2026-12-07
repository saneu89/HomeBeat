/** Auswahl im Radio-Tab. `code`/`tag` leer = kein Filter. */
export const RADIO_COUNTRIES: readonly { label: string; code: string }[] = [
  { label: 'Deutschland', code: 'DE' },
  { label: 'Alle Länder', code: '' },
  { label: 'Österreich', code: 'AT' },
  { label: 'Schweiz', code: 'CH' },
  { label: 'Großbritannien', code: 'GB' },
  { label: 'USA', code: 'US' },
  { label: 'Frankreich', code: 'FR' },
  { label: 'Italien', code: 'IT' },
  { label: 'Spanien', code: 'ES' },
  { label: 'Niederlande', code: 'NL' },
  { label: 'Polen', code: 'PL' },
  { label: 'Türkei', code: 'TR' },
];

/** Radio Browser sucht das Schlagwort als Wortteil; „hop“ trifft daher „hip hop“, „hiphop“ und „hip-hop“. */
export const RADIO_GENRES: readonly { label: string; tag: string }[] = [
  { label: 'Alle Genres', tag: '' },
  { label: 'Pop', tag: 'pop' },
  { label: 'Rock', tag: 'rock' },
  { label: 'Metal', tag: 'metal' },
  { label: 'Punk', tag: 'punk' },
  { label: 'Schlager', tag: 'schlager' },
  { label: 'Hip-Hop', tag: 'hop' },
  { label: 'Dance', tag: 'dance' },
  { label: 'Techno', tag: 'techno' },
  { label: 'House', tag: 'house' },
  { label: '80er', tag: '80s' },
  { label: '90er', tag: '90s' },
  { label: 'Oldies', tag: 'oldies' },
  { label: 'Jazz', tag: 'jazz' },
  { label: 'Klassik', tag: 'classical' },
  { label: 'Country', tag: 'country' },
  { label: 'Chillout', tag: 'chillout' },
  { label: 'Nachrichten', tag: 'news' },
];
