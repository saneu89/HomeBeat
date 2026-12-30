import { Platform } from 'react-native';

/**
 * „Was ist neu“ (Plan v9.0, A3). Neueste Fassung zuerst. Bei jeder Änderung, die an die Tester geht,
 * hier Punkte ergänzen – sie kommen mit demselben Update aufs Handy.
 *
 * Stil: eine kurze Zeile (ca. 8 Wörter) in Alltagssprache, ohne Fachbegriffe (kein „Cache“, „API“, „Stream“),
 * nur was Nutzer sehen oder merken, mit „Neu:“, „Besser:“ oder „Behoben:“ davor. Keine Obergrenze.
 * `id` nie ändern: Sie merkt sich, was schon gezeigt wurde.
 */
export interface ChangelogEntry {
  id: string;
  date: string;
  title: string;
  items: string[];
}

/** Was es auf dem iPhone nicht gibt, steht dort auch nicht im Verlauf. */
const android = <T>(...items: T[]): T[] => (Platform.OS === 'ios' ? [] : items);
/** Gegenstück: nur auf dem iPhone. */
const ios = <T>(...items: T[]): T[] => (Platform.OS === 'ios' ? items : []);

export const CHANGELOG: ChangelogEntry[] = [
  ...android<ChangelogEntry>({
    id: '2026-12-30-0.7.2',
    date: '30.12.2026',
    title: 'Version 0.7.2',
    items: ['Behoben: Nach dem Wegwischen verschwindet die Player-Kachel sofort'],
  }),
  {
    id: '2026-12-30-0.7.1-update3',
    date: '30.12.2026',
    title: 'Startseite aufräumen',
    items: ['Neu: „Weiterhören“ und „Kürzlich gehört“ per langem Drücken aufräumen'],
  },
  ...android<ChangelogEntry>({
    id: '2026-12-30-0.7.1-update2',
    date: '30.12.2026',
    title: 'Leere Kachel',
    items: ['Behoben: Leere Kachel „HomeBeat wird ausgeführt“ bleibt nicht mehr stehen'],
  }),
  {
    id: '2026-12-29-0.7.1-update1',
    date: '29.12.2026',
    title: 'Hilfe bei der Fehlersuche',
    items: ['Neu: Auf Wunsch tägliche Wiedergabe-Zahlen an Sascha', 'Neu: Warnung an Sascha, wenn YouTube Songs ablehnt', 'Neu: Bis zu drei Emojis als Playlist-Symbol'],
  },
  {
    id: '2026-12-29-0.7.1',
    date: '29.12.2026',
    title: 'Playlist-Bilder und Lautstärke',
    items: [
      'Neu: Eigenes Bild oder Emoji für jede Playlist',
      'Neu: Pfeil an Playlists zeigt, ob alles offline ist',
      'Neu: „Erkannt“ zeigt nur die letzten 24 Stunden',
      'Neu: Ältere erkannte Songs unter Einstellungen → Bibliothek',
      'Besser: Downloads verwaltest du jetzt in den Einstellungen',
      ...android(
        'Neu: Lautstärke direkt im Fenster „Wiedergabe auf“',
        'Neu: Zeigt, über welchen Lautsprecher die Musik läuft',
        'Neu: Fehlerberichte an Sascha, nur wenn du zustimmst',
        'Neu: Bericht direkt aus der App an Sascha senden',
        'Behoben: Keine leere HomeBeat-Anzeige mehr in der Benachrichtigung',
      ),
    ],
  },
  {
    id: '2026-12-28-songerkennung',
    date: '28.12.2026',
    title: 'Songs erkennen',
    items: [
      'Neu: Mikrofon in der Suche erkennt laufende Songs',
      'Neu: Erkannte Songs sammelt die Bibliothek unter „Erkannt“',
      ...android(
        'Neu: Android Auto mit Reitern Start, Bibliothek, Radio, Suchen',
        'Neu: Im Auto letzte Suchen, Erkanntes und Künstler A–Z',
        'Besser: Spulen auf dem Fernseher (DLNA) bricht seltener ab',
      ),
    ],
  },
  {
    id: '2026-12-29-iphone',
    date: '29.12.2026',
    title: 'Kleine Fehler behoben',
    items: [
      ...ios('Behoben: Songs zeigen auf dem iPhone die richtige Länge'),
      ...ios('Behoben: Uhrzeit und Akku im Player wieder lesbar'),
      'Behoben: „Stream wird gesucht“ bleibt nach Fehlern nicht stehen',
    ],
  },
  {
    id: '2026-12-18-suche',
    date: '18.12.2026',
    title: 'Kein Ruckeln mehr, bessere Suche',
    items: [
      ...android('Behoben: Songs von YouTube ruckeln nicht mehr'),
      'Behoben: YouTube lehnt Songs viel seltener ab',
      'Behoben: Songs hängen beim Laden nicht mehr ewig',
      'Neu: SoundCloud ist als Musikquelle dabei',
      'Neu: Mit × löschst du die Eingabe im Suchfeld',
      'Neu: Letzte Suchen zeigen Künstler und Songs mit Bild',
      'Besser: Das Suchfeld ist nach jeder Suche wieder leer',
      'Besser: Filter erscheinen erst über den Suchergebnissen',
    ],
  },
  {
    id: '2026-12-18-abspielen',
    date: '18.12.2026',
    title: 'Musik läuft zuverlässiger',
    items: [
      'Behoben: Bricht ein Song ab, geht er an derselben Stelle weiter',
      'Behoben: Kurze Hörproben laufen nicht mehr als ganzer Song',
      ...android('Behoben: Die Benachrichtigung verschwindet, wenn die Musik zu Ende ist'),
      'Besser: Songs starten schneller',
      'Besser: Nach 30 Minuten Pause schließt sich der Player',
      'Besser: Songs von YouTube werden nicht mehr doppelt geladen',
      'Neu: Diagnose zeigt Ladezeiten und Unterbrechungen',
    ],
  },
  {
    id: '0.6.0',
    date: '15.12.2026',
    title: 'Version 0.6.0',
    items: [
      ...android(
        'Neu: Musik auf Fernsehern, Receivern und Lautsprechern im WLAN',
        'Neu: Mitteilung, wenn es ein Update gibt',
      ),
      'Neu: Glocke erinnert dich an neue Alben deiner Künstler',
      ...android(
        'Neu: Equalizer mit Voreinstellungen und eigenen Reglern',
        'Neu: Downloads auf der SD-Karte speichern',
        'Neu: Farben vom Handy übernehmen',
        'Neu: App-Symbol in Dunkel oder Bunt',
      ),
      'Neu: Diagnose-Bericht mit einem Tipp kopieren',
      'Neu: Freie Musik von Jamendo in der Suche',
      'Besser: Verständliche Meldungen, zum Beispiel ohne Internet',
      'Besser: Schneller bei sehr großer Musiksammlung',
    ],
  },
  {
    id: '2026-12-15-aussehen',
    date: '15.12.2026',
    title: 'HomeBeat, wie du es magst',
    items: [
      'Neu: Sechs Farbthemen unter Einstellungen → Darstellung',
      'Neu: Heller Modus, wie das Handy oder nach Uhrzeit',
      'Neu: Echtes Schwarz spart Akku bei OLED-Displays',
      'Neu: Eigene Farben für Knöpfe, Hintergrund, Karten und Schrift',
      'Neu: Eigenes Foto als Hintergrundbild',
      'Neu: Player mit rundem Cover oder drehender Schallplatte',
      'Neu: Player-Hintergrund passend zum Cover',
      'Neu: Liedtext größer, kleiner oder mittig anzeigen',
      'Neu: Vier Schriftarten und drei Schriftgrößen',
      'Neu: Kompakte Listen und kleine Kacheln',
      'Neu: Auswählen, mit welcher Seite die App öffnet',
      'Neu: Weniger Animationen einstellbar',
    ],
  },
  {
    id: '2026-12-15-quellen',
    date: '15.12.2026',
    title: 'Mehr Podcasts, besserer Klang',
    items: [
      'Neu: Deutlich mehr Podcasts in der Suche',
      'Neu: Qualität „Beste“ spielt Songs verlustfrei, wenn vorhanden',
      'Neu: Der Player zeigt Format und Bitrate',
      'Neu: Ähnliche Künstler auf der Künstlerseite',
    ],
  },
  {
    id: '2026-12-15-bibliothek',
    date: '15.12.2026',
    title: 'Bibliothek aufgeräumt',
    items: [
      'Neu: „+“ in der Bibliothek zum Erstellen, Importieren und Sichern',
      ...android(
        'Besser: „Auf diesem Handy“ steht jetzt bei deinen Playlists',
        'Besser: Neue Musikdateien erscheinen von selbst in der Bibliothek',
      ),
    ],
  },
  {
    id: '2026-12-15-import',
    date: '15.12.2026',
    title: 'Playlist-Import verbessert',
    items: ['Behoben: Importierte Playlists heißen wieder wie ihre Datei', 'Besser: Fehlerberichte enthalten nichts Vertrauliches mehr'],
  },
  ...android({
    id: '2026-12-15-geraete',
    date: '15.12.2026',
    title: 'HomeBeat im Auto und auf Lautsprechern',
    items: [
      'Neu: HomeBeat in Android Auto, Anleitung in den Einstellungen',
      'Neu: Musik auf Chromecast-Lautsprechern und Fernsehern abspielen',
      'Neu: Wiedergabegerät direkt im Player wählen',
      'Neu: Beim Verbinden mit Bluetooth automatisch weiterspielen',
      'Besser: Nächste Songs laden auch bei ausgeschaltetem Bildschirm zuverlässiger',
    ],
  }),
  {
    id: '2026-12-15-startseite',
    date: '15.12.2026',
    title: 'Neue Startseite und Liedtexte',
    items: [
      'Neu: Startseite mit deiner Musik und passenden Empfehlungen',
      'Neu: Künstlern folgen und ihre neuen Alben sehen',
      'Neu: Bald erscheinende Alben mit Datum',
      'Neu: Liedtexte laufen im Player mit',
      'Neu: Nach dem letzten Song geht es mit ähnlichen weiter',
      'Neu: Hörbücher und Podcasts an derselben Stelle weiterhören',
      'Neu: Fertige Mixe nach Genre und Lieblingskünstlern',
      'Neu: Lieblingskünstler aus Spotify übernehmen',
      'Neu: Empfehlungen in den Einstellungen zurücksetzen',
    ],
  },
  {
    id: '2026-12-15-einstellungen',
    date: '15.12.2026',
    title: 'Neue Einstellungen',
    items: [
      'Neu: Klangqualität für WLAN und Mobilfunk einzeln wählen',
      'Neu: Datensparmodus für unterwegs',
      'Neu: Lautstärke von Songs angleichen',
      'Neu: Offline-Modus spielt nur Musik auf deinem Handy',
      'Neu: Gehörte Songs spielen beim nächsten Mal ohne Internet',
      'Neu: Favoriten auf Wunsch automatisch offline speichern',
      'Neu: Songs mit anstößigen Texten ausblenden',
      ...android('Neu: Ordner und kurze Dateien bei eigener Musik ausblenden'),
      'Neu: Zwischengespeicherte Bilder in den Einstellungen löschen',
      'Besser: Sleep-Timer auch in den Einstellungen',
      'Behoben: Einstellungen aus einer Sicherung gelten sofort',
    ],
  },
  {
    id: '2026-12-15',
    date: '15.12.2026',
    title: 'Update vom 15. Dezember',
    items: [
      'Behoben: Gesuchter Song oder Künstler steht wieder ganz oben',
      'Behoben: Neue Farbe gilt sofort in der ganzen App',
      ...android('Besser: Songs auf deinem Handy erscheinen nicht mehr doppelt'),
    ],
  },
  {
    id: '0.4.0',
    date: '14.12.2026',
    title: 'Version 0.4.0',
    items: [
      'Neu: Songs, Alben und Playlists offline speichern',
      'Neu: Downloads nur im WLAN, Tempo und Speicher einstellbar',
      ...android('Neu: Musik auf diesem Handy abspielen und durchsuchen'),
      'Neu: Playlists von Spotify oder aus Tabellen übernehmen',
      'Neu: Bibliothek sichern und auf neuem Handy wiederherstellen',
      'Neu: Songs in eigenen Playlists per Ziehen sortieren',
      'Neu: Deine letzten Suchen erscheinen unter dem Suchfeld',
      'Neu: Private Sitzung merkt sich keine gehörten Songs',
      'Neu: Farbe der App in den Einstellungen wählbar',
      ...android('Neu: Musik läuft auf Wunsch neben TikTok weiter'),
      'Neu: Dieses Fenster zeigt dir jede Neuerung',
      'Besser: Einstellungen übersichtlich in Bereiche aufgeteilt',
      'Besser: Übernommene Playlists heißen wie die Datei',
    ],
  },
  {
    id: '2026-12-12',
    date: '12.12.2026',
    title: 'Update vom 12. Dezember',
    items: [
      'Neu: Eigene Seiten für Alben, Playlists und DJ-Sets',
      'Neu: Favoriten und Lieblingssender als eigene Listen',
      'Neu: Radiosender nach Land, Genre und Sprache filtern',
      'Neu: Alle Songs eines Künstlers zufällig abspielen',
      'Neu: Viele neue Kacheln zum Entdecken',
      'Besser: Listen sortieren von 0 bis Z',
    ],
  },
];
