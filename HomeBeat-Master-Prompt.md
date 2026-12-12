# HomeBeat – Master-Prompt für Claude Code (Stand: v8.10, 12.12.2026)

So benutzt du diesen Prompt:
1. Leeren Projektordner anlegen, darin `claude` starten.
2. Das Logo `HomeBeat_icon.jpeg` in den Ordner `assets/` legen und `homebeat-ui-v8.html` direkt in den Projektordner.
3. Alles ab der Linie unten kopieren und einfügen.
4. Claude Code arbeitet in Phasen und hält nach jeder Phase an. Teste dann kurz auf dem Handy und schreibe „weiter“.

**Projekt schon angefangen?** Dann nicht den ganzen Prompt neu einfügen, sondern nur den Nachtrag ganz unten (der neueste „Nachtrag … für ein bestehendes Projekt“). Alternativ diese Datei als `HomeBeat-Master-Prompt.md` in den Projektordner legen und in Claude Code schreiben: *„Lies HomeBeat-Master-Prompt.md und führe den Abschnitt ‚Nachtrag v8.10 für ein bestehendes Projekt‘ aus.“*

Änderungen in v8.2: Logo-Hinweis für die Icons, lokale Musikdateien als Quelle, fyyd als zweites Podcast-Verzeichnis, Suchvorschläge beim Tippen, Hinweis zum Playlist-Import aus Amazon Music über CSV.
Änderungen in v8.3: Verhalten bei Abspielfehlern – kein automatisches Durchspringen der Warteschlange, Fehler werden mit Details angezeigt.
Änderungen in v8.4 (nach Vorbild Metrolist): YouTube robuster – PoToken über BgUtils, mehrere Client-Typen als Ausweichstufe innerhalb von YouTube, gesamte YouTube-Logik an einer Stelle, Zwischenspeichern gehörter Songs im Player, Diagnose-Ansicht und Anleitung „Wenn YouTube nicht mehr geht“.
Änderungen in v8.5: Wiedergabe stoppt beim Wegwischen der App (nur minimiert läuft sie weiter), „Alle Songs anzeigen“ auf der Künstlerseite.
Änderungen in v8.6: Rangfolge der Suchergebnisse – Künstler als Top-Treffer bei Künstlersuche, genau passender Song zuerst bei Songsuche, danach Versionen und Ähnliches.
Änderungen in v8.7: Automatische Anpassung ohne neue APK – Updates über EAS Update, Einstellungen aus der Ferne (Fern-Konfiguration) und Hinweis auf neue APK-Versionen.
Änderungen in v8.8: Suchvorschläge beim Tippen genauer beschrieben – aufklappendes Fenster unter der Suchleiste, Vorschläge schon bei Wortanfängen („sys“ → „System of a Down“), Aufbau Künstler/Songs/Alben.
Änderungen in v8.9: Radio-Tab mit alphabetischer Liste, Nachladen am Listenende und Sendersuche; Entdecken-Kacheln in der Suche (Charts, Neuerscheinungen, Genres); Suche und Vorschläge unabhängig von Groß-/Kleinschreibung.
Änderungen in v8.10 (Tester-Rückmeldungen): Favoritenliste öffnet sich, Detailseiten für Alben, Playlists und Mixe statt sofortigem Abspielen, Download-Buttons überall, Shuffle-Button auf der Künstlerseite, ähnliche Songs nach Ende einer Liste, Lieblingssender als eigene Liste in der Bibliothek, Radio-Tab mit Buttons „Filtern“ und „Sortieren“, kleinere Updates durch Bundle-Diffing.

---

Du baust **HomeBeat**, eine private Musik-Streaming-App für Familie und Freunde. Sie wird nicht veröffentlicht, sondern als `.apk` direkt weitergegeben. Es gibt **keinen eigenen Server, keine Werbung, kein Login und keine Konten**. Jedes Handy arbeitet für sich allein, alle Daten liegen lokal auf dem Gerät.

## 0. Arbeitsweise (bitte strikt einhalten)

- Arbeite in den unten beschriebenen **Phasen**. Am Ende jeder Phase: `npx tsc --noEmit` ausführen, alle Fehler beheben, kurz zusammenfassen, was fertig ist und wie ich es teste, dann **anhalten und auf mein „weiter“ warten**.
- Lege zu Beginn eine `CLAUDE.md` mit den wichtigsten Projektregeln aus diesem Prompt an.
- Prüfe für jede Bibliothek die **aktuelle offizielle Dokumentation**, bevor du sie einbaust (Versionen, Import-Pfade, Expo-Kompatibilität). Verlass dich nicht auf Code-Beispiele aus diesem Prompt, wenn die Doku etwas anderes sagt.
- Wenn eine Funktion technisch nicht sauber umsetzbar ist, **täusche sie nicht vor**. Sag es mir, schlage eine Alternative vor und blende die Einstellung im Zweifel aus.
- Kein Platzhalter-Code und keine stillen `TODO`s. Offene Punkte gehören in eine Liste in der `CLAUDE.md`.
- Benutzertexte in der App sind auf **Deutsch**. Verwende „Favoriten“, nicht „Lieblingssongs“.
- Lege das Projekt mit Git an und committe am Ende jeder Phase.
- Andere Open-Source-Apps (z. B. Metrolist, InnerTune, Spotube) dürfen als **Vorbild** für Lösungswege dienen, aber **kopiere keinen Code** daraus (andere Sprache, GPL-Lizenz).

## 1. Technik-Grundlage

- **React Native mit Expo (aktuelles stabiles SDK) und TypeScript**, Navigation mit Expo Router.
- **Development Build statt Expo Go**, weil native Module (Audio-Player, Android Auto) gebraucht werden.
- **Zielplattform ist Android** (Samsung, Google Pixel usw.). Der Code bleibt plattformneutral, damit ein iOS-Build später möglich ist, aber iOS-spezifische Arbeit (CarPlay, Signierung) entfällt vorerst.
- **App-Branding (`app.json`)**: Name `HomeBeat`, Slug `homebeat`, Package `app.homebeat.music`. App-Icon, Adaptive Icon und Splash-Screen werden aus `assets/HomeBeat_icon.jpeg` erzeugt (z. B. per Skript mit `sharp`). Splash-Hintergrund weiß, Logo zentriert.
  - Das Logo ist hochkant (896×1200) mit leerem weißen Rand unten. Beim Erzeugen der Icons zuerst den weißen Rand wegschneiden, dann auf ein weißes Quadrat zentrieren, ohne zu verzerren. Beim Adaptive Icon muss das ganze Logo inklusive der Kopfhörer-Wellen in der sicheren Mitte (ca. 66 %) liegen.
- **Berechtigungen Android**: `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK`, `POST_NOTIFICATIONS`, für lokale Musikdateien zusätzlich `READ_MEDIA_AUDIO` (ältere Android-Versionen: `READ_EXTERNAL_STORAGE`), erst beim ersten Zugriff anfragen. Für iOS `UIBackgroundModes: ["audio"]` vorbereiten.
- **`eas.json`**: Profil `preview` mit `android.buildType: "apk"`, damit eine direkt installierbare `.apk` entsteht. Zusätzlich ein lokaler Build-Weg (`npx expo run:android` bzw. `eas build --local`) dokumentieren.
- **Polyfills für `youtubei.js`**: Richte sie genau nach der aktuellen React-Native-Anleitung im README von `youtubei.js` ein (typisch: `react-native-get-random-values`, `react-native-url-polyfill`, TextEncoder/TextDecoder, Web Streams, `buffer`, `events`; Einstiegsdatei lädt `polyfills` vor dem Router; `metro.config.js` mit den nötigen Auflösungen). Prüfe am Ende von Phase 1 mit einer echten Test-Suche, dass `youtubei.js` auf dem Handy läuft.
- **Geheimnisse** in `src/config/secrets.ts` (in `.gitignore`), mit `secrets.example.ts` als kommentierter Vorlage:
  - `PODCAST_INDEX_KEY`, `PODCAST_INDEX_SECRET`, `JAMENDO_CLIENT_ID`, `LASTFM_API_KEY` (alle kostenlos).
  - **Wichtig:** Die App muss auch **ohne** einzelne Schlüssel voll funktionieren. Fehlt ein Schlüssel, wird die betroffene Quelle still übersprungen. Das gilt auch für EAS-Builds, bei denen `secrets.ts` nicht mit hochgeladen wird: Der Build darf daran nicht scheitern.

## 2. Musikquellen (alle immer aktiv, nicht abschaltbar)

Lege unter `src/providers/` ein gemeinsames Interface `MusicProvider` an und je Quelle eine Datei. Es gibt **keine Einstellung zum An- oder Abschalten einzelner Quellen und keine Auswahl der Reihenfolge**. Jede Suche fragt automatisch alle Quellen parallel ab.

**Einheitliches Datenmodell `UnifiedItem`**: `id` (mit Quellen-Präfix), `type` (`track | album | artist | playlist | station | audiobook | podcast_episode | mix`), `title`, `artist`, `album`, `durationSec`, `artworkUrl` (höchste verfügbare Auflösung), `source`, `isLive`, `isExplicit`, `isrc?`, `localFileUri?`, `bitrateKbps?`, `codec?`.

**Wiedergabe-Quellen**
| Quelle | Zugriff | Inhalt |
|---|---|---|
| YouTube Music | `youtubei.js` direkt auf dem Gerät, mit PoToken und mehreren Client-Typen (siehe „YouTube-Robustheit“); letzter Ausweichweg über Piped/Invidious mit **dynamisch geladener Instanzliste** (keine fest eingetragenen Adressen) | Hauptkatalog |
| SoundCloud | öffentliche v2-API mit automatisch ermittelter `client_id` | Remixe, DJ-Sets, Newcomer |
| Audius | offizielle REST-API (Host über die Discovery-Liste ermitteln) | Electronic, Indie |
| Jamendo | offizielle API v3 | Creative-Commons-Alben |
| Internet Archive | Advanced Search + Metadata API | Konzerte, gemeinfreie Aufnahmen, teils FLAC |
| Openverse | offizielle Audio-API | frei lizenzierte Musik (u. a. Wikimedia, ccMixter, Freesound); deckt auch Free Music Archive und Musopen ab, soweit dort gespiegelt |
| LibriVox | offizielle API, Audio über archive.org | gemeinfreie Hörbücher |
| Podcast Index | offizielle API (Schlüssel) | Podcasts |
| fyyd | offizielle API (ohne Schlüssel) | zweites Podcast-Verzeichnis, stark bei deutschsprachigen Podcasts; Treffer mit Podcast Index zusammenfassen |
| hearthis.at | offizielle API | DJ-Sets und Mixe |
| Bandcamp | inoffiziell (Seiten/JSON auslesen) | Indie-Katalog, Streams 128 kbps |
| Mixcloud | offizielle API für Metadaten, Stream inoffiziell | DJ-Sets, Radiosendungen |
| JioSaavn | inoffizielle API | zusätzlicher kommerzieller Katalog |
| Radio Browser | offizielle API, Server über DNS-Liste wählen | 40.000+ Live-Sender (eigener Tab) |
| Lokale Dateien | Mediathek des Handys (`expo-media-library` o. Ä.), Tags und eingebettete Cover aus den Dateien lesen | eigene MP3/M4A/FLAC/OGG-Dateien auf dem Gerät, voll offline |

Hinweise:
- SoundCloud liefert ohne Go+-Abo bei vielen Label-Titeln nur 30-Sekunden-Vorschauen. Solche Vorschauen nie als vollständigen Song abspielen, sondern über den StreamResolver eine andere Quelle nehmen.
- Lokale Dateien erscheinen in der Suche, in der Bibliothek (eigener Bereich „Auf diesem Handy“) und haben Vorrang vor Streams, wenn derselbe Song erkannt wird. Quellen-Kürzel `LOKAL`.

**YouTube-Robustheit (`src/providers/youtube/`)**

YouTube ist die wichtigste und zugleich empfindlichste Quelle, weil es keine offizielle API gibt. Bau sie so robust wie bewährte Open-Source-Clients (Vorbild Metrolist/InnerTune, ohne Code zu übernehmen):
- **Alles an einer Stelle**: Die gesamte YouTube-Logik (Sitzung, Suche, Stream-Adressen, Entschlüsselung, PoToken, Client-Wechsel) liegt ausschließlich in `src/providers/youtube/`. Der Rest der App spricht nur über das `MusicProvider`-Interface damit. Ziel: Ändert YouTube etwas, reicht meist ein Update von `youtubei.js`, verteilt per EAS Update (siehe „Automatische Updates und Fern-Konfiguration“).
- **Sitzung**: Eine `Innertube`-Instanz pro App-Start erzeugen und wiederverwenden. Den Player-Code von YouTube (für die Entschlüsselung der Stream-Adressen) zwischenspeichern, aber bei Fehlern sofort neu laden.
- **PoToken**: YouTube verlangt zunehmend ein Sicherheits-Token, sonst brechen Streams nach kurzer Zeit ab oder liefern HTTP 403. Erzeuge es mit **BgUtils** (`bgutils-js`, Begleitbibliothek von `youtubei.js`) nach der aktuellen Anleitung. In React Native braucht das voraussichtlich eine **unsichtbare WebView** (`react-native-webview`), in der das Token erzeugt wird. Prüfe den aktuellen Stand in der Doku von `youtubei.js` und BgUtils. Token zwischenspeichern und vor Ablauf erneuern. Ist das in React Native nicht sauber machbar, sag es mir, statt es vorzutäuschen.
- **Mehrere Client-Typen als Ausweichstufe**: Schlägt das Holen eines Streams fehl (kein Stream, 403, Wiedergabe bricht ab), denselben Song mit anderen Client-Typen erneut anfragen, die `youtubei.js` unterstützt (z. B. YouTube-Music-Web, Android, iOS, TV). Welche Typen gerade zuverlässig funktionieren, ändert sich: Reihenfolge in **einer** Konfigurationsliste (`clients.ts`) festlegen, damit ich sie leicht anpassen kann. Der zuletzt erfolgreiche Client-Typ wird zuerst probiert.
- **Reihenfolge im Fehlerfall** für einen YouTube-Song: andere Client-Typen → frischer PoToken / neu geladener Player-Code → Piped/Invidious → erst dann übernimmt der StreamResolver und nimmt eine andere Quelle (JioSaavn, SoundCloud, Audius …).
- **Protokoll**: Jeder Fehlversuch wird mit Client-Typ, HTTP-Status und Fehlergrund protokolliert. Diese Angaben erscheinen in den Fehlerdetails im Player und in der Diagnose-Ansicht (siehe Abschnitt 6, „Über HomeBeat“).

**Metadaten, Empfehlungen, Liedtexte**
- **Die Spotify Web API wird nicht verwendet.** Seit Februar 2026 braucht sie ein Premium-Konto, und Playlists anderer Nutzer lassen sich nicht mehr auslesen. Spotify-Daten kommen nur über den Datenexport (siehe Abschnitt 3).
- **Amazon Music wird nicht als Quelle eingebunden** (API nur für freigegebene Partner). Amazon-Playlists kommen über den CSV-Import (siehe Abschnitt 3).
- **Deezer** (ohne Schlüssel): Charts, saubere Metadaten, Cover, ähnliche Künstler.
- **ListenBrainz / MusicBrainz / Cover Art Archive** und **Last.fm**: ähnliche Künstler, Genres, Cover.
- **LRCLIB**: zeitgesteuerte Liedtexte, Ergebnisse lokal zwischenspeichern.

**AggregatorService (`src/services/AggregatorService.ts`)**
- Fragt alle Quellen mit `Promise.allSettled` und einem Zeitlimit pro Quelle ab (z. B. 6 s). Langsame oder fehlerhafte Quellen blockieren die Ergebnisliste nie; Ergebnisse erscheinen nach und nach.
- **Fasst Doppelte zusammen** (gleicher Künstler + Titel normalisiert, Dauer ±5 s, ISRC falls vorhanden). Pro Song wird ein Eintrag angezeigt; dahinter liegen alle Quellen als Ausweichmöglichkeiten.
- **Rangfolge der Treffer (Top-Treffer zuerst)**:
  - **Suche nach einem Künstler** (Suchbegriff passt normalisiert genau oder fast genau auf einen Künstlernamen, z. B. „ed sheeran“, „AnnenMayKantereit“): Der Künstler steht ganz oben als großer **Top-Treffer** (Bild, Name, „Künstler“), antippbar zur Künstlerseite. Direkt darunter seine beliebtesten Songs, danach seine Alben, danach alles Übrige.
  - **Suche nach einem Song** (z. B. „get lucky“, „perfect ed sheeran“): Ganz oben der **genau passende Song** in der offiziellen Version (Original vor Live, Remix, Cover, Karaoke, Lyric-Video oder Upload). Danach andere Versionen desselben Songs (Live, Remix, Akustik, Cover), danach Songs mit ähnlichem Titel und weitere Songs des Künstlers, danach Alben und Playlists.
  - **Gemischte Suche** („Künstler + Titel“): erkennen, welcher Teil der Künstler ist, und den passenden Song als Top-Treffer zeigen.
  - Bewertung über eine Punktzahl je Treffer: genaue Übereinstimmung von Titel bzw. Künstlername (normalisiert: Groß-/Kleinschreibung, Akzente, „feat.“-Zusätze, Klammerzusätze wie „(Official Video)“ entfernt) > Anfang stimmt überein > enthält den Suchbegriff; Abzüge für Live, Remix, Cover, Karaoke, Instrumental, Sped up, Nightcore, wenn diese Wörter nicht im Suchbegriff stehen; Bonus für offizielle Künstler-Kanäle bzw. Treffer, die bei mehreren Quellen vorkommen. Quellen, die erst später antworten, dürfen den Top-Treffer nicht mehr verdrängen, sobald er angezeigt wird (kein Springen der Liste).
  - Bei Gleichstand: offizielle Aufnahme vor Upload, dann Qualität.
  - Die Logik liegt in einer eigenen, testbaren Datei (`src/services/searchRanking.ts`) mit Beispielfällen als Tests.
- **Groß-/Kleinschreibung spielt nirgends eine Rolle** (Suche, Vorschläge, Sendersuche, Bibliothek): „metallica“, „Metallica“ und „METALLICA“ liefern dieselben Treffer. Die Eingabe wird vor dem Abfragen der Quellen und vor dem Vergleich normalisiert (Kleinschreibung, Akzente, doppelte Leerzeichen), angezeigt werden die Namen aber in der Original-Schreibweise der Quelle.
- Filter in der Suche nur nach **Art des Inhalts**: Alle, Songs, Künstler, Alben, Playlists, DJ-Sets & Live, Hörbücher, Podcasts. Nicht nach Quelle.

**Suchvorschläge beim Tippen (`src/services/SuggestionService.ts`)**
- Schon während der Eingabe (ab dem 2. Buchstaben, mit kurzer Verzögerung von ca. 250 ms) ein **aufklappendes Vorschlagsfenster direkt unter der Suchleiste** zeigen, wie bei Spotify oder Google: Es legt sich über die Ergebnisse, schließt sich beim Tippen daneben, beim Absenden oder mit der Zurück-Taste.
- **Vorschläge passen schon auf Wortanfänge**: „sys“ → „System of a Down“ (Künstler) und Songs wie „Toxicity – System of a Down“; „ed sh“ → „Ed Sheeran“. Auch Wortanfänge mitten im Namen zählen („down“ → „System of a Down“). Groß-/Kleinschreibung und Akzente egal.
- Aufbau des Fensters: oben bis zu 3 Künstler/Bands (rundes Bild, Name, „Künstler“), darunter bis zu 4 Songs (kleines Cover, Titel, Künstler), darunter bis zu 2 Alben; zusätzlich reine Text-Vorschläge zum Vervollständigen (z. B. „system of a down toxicity“). Der eingegebene Teil wird im Vorschlag hervorgehoben. Höchstens ca. 10 Einträge, Rangfolge nach denselben Regeln wie die Suche (Künstler vorn, wenn die Eingabe auf einen Künstler passt).
- Quellen: YouTube-Music-Suchvorschläge und Deezer-Suche, dazu meine letzten Suchen und passende Treffer aus meiner Bibliothek (Playlists, Favoriten, lokale Dateien).
- Veraltete Anfragen abbrechen, wenn weitergetippt wird; kurz zwischenspeichern.
- Tippen auf einen Vorschlag öffnet direkt den Song, Künstler oder das Album. Enter bzw. „Suchen“ startet die volle Suche.
- Letzte Suchen einzeln und komplett löschbar. In der privaten Sitzung werden keine Suchen gespeichert.

**Künstler-, Album- und Listenseiten**
- Künstler und Alben aus Suche und Vorschlägen sind antippbar und öffnen eine eigene Seite: Bild, beliebteste Songs, Alben und Singles, ähnliche Künstler (Künstler) bzw. Titelliste mit Abspielen und Zufallswiedergabe (Album).
- **Shuffle-Button auf der Künstlerseite**: Oben unter Name und Bild zwei große Buttons – runder Akzent-Button „Zufallswiedergabe“ (Shuffle-Symbol) und „Abspielen“. Zufallswiedergabe spielt **alle** Songs des Künstlers zufällig (dieselbe Quelle wie „Alle Songs anzeigen“, Doppelte zusammengefasst). Sofort mit den ersten geladenen Songs starten, den Rest im Hintergrund nachladen und zufällig einmischen, kein langes Warten.
- **Alle Songs eines Künstlers** (wie bei Spotify): Auf der Künstlerseite unter „Beliebte Songs“ ein Eintrag „Alle Songs anzeigen“, der eine vollständige, nachladbare Liste aller Songs des Künstlers öffnet (bei YouTube Music über die Songs-Liste des Künstlers inkl. Weiterladen, ergänzt um Titel aus Alben und Singles; Doppelte zusammenfassen). Dazu „Alle Alben“ und „Alle Singles & EPs“ jeweils komplett, sortierbar nach Erscheinungsjahr. Mit „Alle abspielen“ und „Zufallswiedergabe“.
- **Detailseiten statt sofort abspielen**: Alben, Playlists, YouTube-Mixe, Charts- und Genre-Listen aus Suche, Vorschlägen und Entdecken-Kacheln spielen beim Antippen **nicht** sofort ab, sondern öffnen eine Detailseite: Titelbild, Name, Künstler bzw. Ersteller, Jahr bzw. Anzahl Titel und Gesamtdauer, Buttons „Abspielen“, „Zufallswiedergabe“, ♡ und „Offline speichern“, darunter die Titelliste. Antippen eines Titels spielt ab diesem Titel und reiht den Rest der Liste dahinter ein. Langes Drücken auf einen Titel: Zu Playlist hinzufügen, Favorit, Zum Künstler, Download. Der kleine Play-Knopf auf Kacheln darf weiterhin direkt abspielen.
- **Einzelaufnahmen** (DJ-Sets und Mixe von SoundCloud, Mixcloud, hearthis.at, Konzerte aus dem Internet Archive) sind eine durchgehende Aufnahme: Detailseite mit Beschreibung und „Abspielen“. Liefert die Quelle eine Titelliste mit Zeitmarken (z. B. Mixcloud-Abschnitte oder Zeitangaben in der Beschreibung), diese anzeigen; Antippen springt an die Stelle. Keine einzeln abspielbaren Songs vortäuschen, die es nicht gibt.

**Entdecken-Kacheln in der Suche (`src/services/DiscoverService.ts`)**
- Solange nichts eingegeben ist, zeigt der Such-Tab unter den letzten Suchen farbige Kacheln (abgerundete Karte mit Titel, kleinem Play-Knopf unten links und Anzahl der Titel oder Dauer unten rechts, Farben aus `theme.ts`), wie bei Spotify „Alle durchsuchen“.
- Bereiche: **Charts** (Top 100 Deutschland, Top 50 weltweit), **Neuerscheinungen** (neue Alben und Singles), **Genres** (mindestens Rock, Metal, Deathcore, Hip-Hop, Deutschrap, Pop, Techno, House, Elektronisch, Klassik, Jazz, Schlager, Indie, Punk, Reggae, Country, Chill).
- Quellen: Charts und Neuerscheinungen über die YouTube-Music-Charts bzw. Explore-Seite (Land Deutschland) und Deezer (Charts, neue Veröffentlichungen); Genres über die Stimmungen-&-Genres-Playlists von YouTube Music, ergänzt um passende Deezer-Genre-Playlists. Welche Abfragen `youtubei.js` dafür anbietet, in der aktuellen Doku prüfen. Fehlt ein Genre in den Quellen (z. B. Deathcore), stattdessen eine Suche nach Playlists zu diesem Genre verwenden.
- Antippen öffnet eine Listenseite (Detailseite wie oben) mit Titelbild, Titelliste, „Alle abspielen“ und „Zufallswiedergabe“; der Play-Knopf auf der Kachel startet die Liste direkt.
- Inhalte zwischenspeichern (Charts ca. 6 Stunden, Genres ca. 1 Tag), damit der Tab sofort erscheint; Lade- und Fehlerzustand je Kachel.
- Die Liste der Kacheln (Titel, Reihenfolge, Suchbegriffe) steht in einer Datei `src/config/discover.ts`, damit ich sie leicht ändern kann.

**Radio-Tab (`src/services/RadioService.ts`)**
- Sender aus Radio Browser, standardmäßig **alphabetisch nach Name sortiert** (Groß-/Kleinschreibung egal), Duplikate (gleicher Name + gleiche Stream-Adresse) zusammenfassen, defekte Sender (`hidebroken`) ausblenden.
- **Nachladen am Listenende**: Die Liste lädt seitenweise (z. B. 50 Sender je Abruf über `offset`/`limit`) und holt beim Scrollen kurz vor dem Ende automatisch die nächsten nach, mit Ladeanzeige am Listenende; keine Riesenliste auf einmal.
- **Sendersuche**: Suchfeld oben im Radio-Tab, Suche nach Sendername (Radio-Browser-Suche nach Name), unabhängig von Groß-/Kleinschreibung, mit kurzer Verzögerung beim Tippen; kombinierbar mit Filter und Sortierung.
- **Oberer Bereich mit zwei Buttons** (ersetzen die bisherigen Filter-Chips), direkt unter dem Suchfeld:
  - **Links „Filtern“** (Trichter-Symbol, Anzahl aktiver Filter als kleines Badge) öffnet ein Bottom-Sheet mit:
    - Land (Standard Deutschland, Suchfeld in der Länderliste, „Alle Länder“)
    - Genre (Mehrfachauswahl aus häufigen Radio-Browser-Tags: Pop, Rock, Metal, Electronic, Dance, Hip-Hop, Schlager, Klassik, Jazz, Oldies, 80er, 90er, Chill, Nachrichten, Sport, Talk …)
    - Sprache
    - Kürzlich hinzugefügt (Sender der letzten 30 Tage)
    - Beliebt (nach Stimmen/Klicks)
    - Nur hohe Qualität (ab 128 kbps)
    - Nur meine Lieblingssender
    - Buttons „Zurücksetzen“ und „Anwenden“. Aktive Filter erscheinen als kleine, einzeln entfernbare Chips unter der Button-Zeile.
  - **Rechts „Sortieren“** (Pfeil-Symbol, zeigt die aktuelle Sortierung): A–Z (Standard), Z–A, Beliebtheit, Zuletzt gehört.
  - Filter und Sortierung bleiben nach einem App-Neustart erhalten.
- Die angezeigte Anzahl („4.400 Sender“) bezieht sich auf die aktuelle Suche bzw. den aktuellen Filter.
- **Lieblingssender**: Sender lassen sich per ♡ markieren. Sie erscheinen in der Bibliothek als eigene Liste (siehe Abschnitt 3).

**StreamResolver (`src/services/StreamResolver.ts`)**
- Stream-URLs werden **erst beim Abspielen frisch geholt** (sie laufen ab) und nur kurz zwischengespeichert.
- Für Einträge ohne eigenen Stream (Deezer-Metadaten, importierte Playlists) sucht der Resolver „Künstler – Titel“ mit Dauer-Abgleich (±5 s, falls eine Dauer bekannt ist; sonst Album-Abgleich und offizielle Aufnahme bevorzugen) zuerst in lokalen Dateien und im Wiedergabe-Cache, dann bei YouTube Music, dann bei JioSaavn, SoundCloud und Audius.
- Schlägt ein Stream beim Laden oder während der Wiedergabe fehl, wird für **denselben Song** automatisch die nächste Quelle genommen, ohne dass der Nutzer etwas tun muss. Bei YouTube zuerst die Ausweichstufen aus „YouTube-Robustheit“.
- **Kein Durchspringen der Warteschlange bei Fehlern:** Kann ein Song über keine Quelle geladen werden, stoppt die Wiedergabe bei diesem Song. Der Player springt **nicht** automatisch zum nächsten Song und arbeitet die Warteschlange nicht im Fehlerfall durch. Stattdessen eine verständliche Fehlermeldung zeigen (aufklappbar mit Details: versuchte Quellen und YouTube-Client-Typen, Fehlergrund bzw. HTTP-Status) und die Knöpfe „Erneut versuchen“ und „Nächster Song“ anbieten. Gilt auch im Hintergrund, auf dem Sperrbildschirm und in Android Auto: dort pausieren und den Fehler in der Benachrichtigung anzeigen.
- Wählt die Stream-Variante passend zur eingestellten Qualität (siehe Abschnitt 6). Auf iOS immer AAC/M4A statt Opus/WebM.
- Jeder Song zeigt ein kleines Quellen-Kürzel (YT, SC, JAM, ARC, LOKAL, OFFLINE, CACHE …) nur zur Information.

**Automatische Updates und Fern-Konfiguration (`src/services/UpdateService.ts`, `src/services/RemoteConfigService.ts`)**

Ziel: Wenn YouTube oder eine andere Quelle etwas ändert, sollen sich die installierten Apps der Familie anpassen, ohne dass jemand eine neue `.apk` installieren oder ein Konto anlegen muss. Nur ich habe ein Expo-Konto; die Apps holen sich alles anonym.

1. **Updates über EAS Update (`expo-updates`)**
   - `expo-updates` nach aktueller Expo-Doku einbauen, Kanal `preview` für die Familienversion (in `eas.json` beim Profil `preview` eintragen), Laufzeitversion (`runtimeVersion`) nach der von Expo empfohlenen Richtlinie, damit ein JavaScript-Update nie auf eine App mit unpassendem nativem Teil geladen wird.
   - Die App prüft beim Start im Hintergrund auf ein Update, lädt es herunter und aktiviert es beim nächsten Start. Kein Warten beim Start, kein Neustart mitten in der Wiedergabe. Optional ein dezenter Hinweis „Update bereit – beim nächsten Start aktiv“.
   - **Kleine Updates (Bundle-Diffing)**: Ab Expo SDK 55 Bundle-Diffing nach https://docs.expo.dev/eas-update/bundle-diffing/ einschalten (Beta), damit Geräte nur einen Patch mit den Änderungen laden statt des ganzen JavaScript-Bundles. Bei älterem SDK nicht eigenmächtig upgraden, sondern mir sagen, was ein Upgrade bedeutet. Große Bilder und andere Assets so einbinden, dass sie nicht bei jedem Update neu ausgeliefert werden.
   - Schlägt ein Update fehl oder stürzt die App damit ab, greift das eingebaute Zurückfallen von `expo-updates` auf die vorherige Version.
   - In der Development-Version stört `expo-updates` nicht (Dev-Server hat Vorrang).
   - Für mich dokumentieren: Update veröffentlichen mit `npx eas-cli update --channel preview --message "…"`, prüfen, welche Geräte es geladen haben, und ein fehlerhaftes Update zurückrollen.

2. **Fern-Konfiguration (Einstellungen aus der Ferne)**
   - Die App lädt beim Start eine kleine JSON-Datei von einer festen, öffentlich lesbaren Adresse (eigenes kleines öffentliches GitHub-Repository `homebeat-config` oder GitHub-Gist, Adresse in `src/config/remote.ts`). Darin stehen **nur Einstellungen, kein Code und keine Schlüssel**.
   - Inhalt (mit `schemaVersion`): Reihenfolge der YouTube-Client-Typen, abgeschaltete Abrufwege (z. B. `yt-direct:IOS`), zusätzliche oder gesperrte Invidious-/Piped-Instanzen, Zeitlimits je Quelle, abgeschaltete Quellen bei Totalausfall, sowie Angaben für den Versionshinweis (siehe 3).
   - Die Datei wird streng geprüft (nur bekannte Felder und erlaubte Werte; Unbekanntes wird ignoriert), in SQLite zwischengespeichert und bei jedem Start im Hintergrund erneuert (Zeitlimit ca. 3 s). Ohne Netz oder bei ungültiger Datei gelten die zuletzt gespeicherten Werte, sonst die eingebauten Standardwerte. Der App-Start wird dadurch nie verzögert.
   - Die Werte der Fern-Konfiguration haben Vorrang vor den eingebauten Standardwerten (z. B. vor der Reihenfolge in `clients.ts`), der „zuletzt erfolgreiche Weg“ bleibt aber innerhalb der erlaubten Wege bestehen.
   - Eine Beispieldatei `remote-config.example.json` mit Erklärung jedes Feldes ins Projekt legen.

3. **Hinweis auf neue APK-Versionen**
   - Für Änderungen, die eine neue `.apk` brauchen (neue native Bibliotheken), steht in der Fern-Konfiguration die neueste Versionsnummer, ein Download-Link und ein kurzer Text. Ist die installierte Version älter, zeigt die App einmal pro Version einen Hinweis „Neue Version verfügbar“ mit Knopf zum Herunterladen (öffnet den Link im Browser) und „Später“. Optional `minimumVersion`: Ist die App älter, erscheint der Hinweis bei jedem Start, weil Funktionen nicht mehr gehen.
   - Eine selbst verteilte `.apk` wird immer komplett heruntergeladen (Teil-Updates gibt es nur über den Play Store). Deshalb neue APKs nur, wenn es wirklich nötig ist.

4. **Anzeige in der Diagnose** (Einstellungen → „Über HomeBeat“): App-Version, Update-ID und Datum des aktiven Updates, Kanal, Version und Abrufzeit der Fern-Konfiguration. Knopf „Jetzt nach Updates suchen“.

## 3. Bibliothek (alles lokal, kein Teilen)

- **Datenbank** mit `expo-sqlite` (`src/database/`), mit Migrationen. Tabellen u. a.: Playlists, Playlist-Einträge, Favoriten, Lieblingssender, Downloads, Verlauf mit Abspielzähler, letzte Suchen, Liedtext-Cache, Index der lokalen Dateien, Einstellungen.
- **Eigene Playlists**: erstellen (Name + Symbol), umbenennen, löschen, Songs hinzufügen/entfernen, Reihenfolge per Ziehen ändern, komplette Playlist offline speichern.
- **Favoriten** per Herz-Symbol überall. Die Kachel „Favoriten“ in der Bibliothek öffnet eine **Listenseite**: alle Favoriten mit Cover, Titel, Künstler und Anzahl, „Alle abspielen“, „Zufallswiedergabe“, „Offline speichern“, Sortierung (zuletzt hinzugefügt, Titel, Künstler), Herz zum Entfernen, Leerzustand „Noch keine Favoriten – tippe auf ♡ bei einem Song“.
- **Lieblingssender**: Im Radio-Tab per ♡ markierte Sender erscheinen als eigene Kachel „Lieblingssender“ (📻, Anzahl). Sie öffnet eine Liste mit Logo, Name, Land/Genre; Antippen spielt den Sender, ♡ entfernt ihn, Reihenfolge per Ziehen änderbar. Gespeichert werden Sender-UUID von Radio Browser sowie Name, Logo und Stream-Adresse als Rückfall. Lieblingssender gehören zur Sicherung und erscheinen in Android Auto unter „Radio“ zuerst.
- **Auf diesem Handy**: alle lokalen Musikdateien, sortierbar nach Titel, Künstler, Album, Ordner; neu einlesen per Knopf.
- **Import aus Spotify über den offiziellen Datenexport** (funktioniert auch mit kostenlosen Konten, ohne Spotify-API): Der Nutzer wählt die heruntergeladene ZIP-Datei oder einzelne JSON-Dateien aus (`expo-document-picker`). Die App liest `Playlist*.json` (alle eigenen und gespeicherten Playlists mit Titel, Künstler, Album) und `YourLibrary.json` (gespeicherte Songs → werden zu Favoriten). Vor dem Speichern zeigt sie eine Auswahlliste, welche Playlists übernommen werden sollen. Das Dateiformat robust parsen (Feldnamen können sich ändern) und unbekannte Einträge (Podcasts, lokale Dateien) überspringen.
- **Import aus CSV-Dateien** (z. B. von Exportify, TuneMyMusic oder Soundiiz, damit auch Playlists aus Amazon Music, Apple Music, Deezer, YouTube Music usw.): Spalten für Titel, Künstler, Album, Dauer automatisch erkennen. Im Import-Dialog kurz erklären, dass Playlists anderer Dienste über TuneMyMusic oder Soundiiz als CSV exportiert werden können.
- Nach dem Import ist die Playlist komplett unabhängig vom ursprünglichen Dienst. Songs, für die keine Quelle gefunden wird, werden markiert statt gelöscht.
- **Es gibt keine Funktion zum Teilen** von Playlists mit anderen Personen, keine Familien-Mitglieder und keine Einladungslinks.
- **Sichern und Wiederherstellen**: Die ganze Bibliothek (Playlists, Favoriten, Lieblingssender, Einstellungen, ohne Audiodateien) als eine `.json`-Datei speichern und wieder einlesen, damit bei einem neuen Handy nichts verloren geht.

## 4. Empfehlungen („Für dich empfohlen“)

- `RecommendationService` berechnet alles **auf dem Gerät** aus Favoriten, Playlists und Verlauf (Abspielzähler, Überspringen).
- Neue Vorschläge über Deezer (ähnliche Künstler, Top-Titel), ListenBrainz/Last.fm (ähnliche Künstler, Genres) und YouTube-Music-Radio-Mixe.
- Start-Tab: „Für dich empfohlen“, „Ähnlich wie [Lieblingskünstler]“, Zufallsmix, Genre-Kacheln, „Zuletzt gehört“, Charts (Deezer).
- **Autoplay**: Wenn die Warteschlange leer läuft, werden passende Songs nachgeladen (abschaltbar). Das gilt ausdrücklich auch, wenn die Songs einer Künstlerseite, eines Albums oder einer Playlist zu Ende sind: dann ähnliche Songs anhängen (YouTube-Music-Radio zum letzten Song, ähnliche Künstler über Deezer/Last.fm), im Player sichtbar unter „Als Nächstes: ähnliche Songs“. Autoplay greift nur nach einem regulär zu Ende gespielten Song, nie nach einem Fehler.
- „Private Sitzung“ und „Empfehlungen zurücksetzen“ siehe Einstellungen.

## 5. Wiedergabe, Downloads und Auto

**Player** (`src/services/AudioPlayerService.ts`): `react-native-track-player` für Hintergrundwiedergabe, Sperrbildschirm, Benachrichtigung, Bluetooth-Tasten und Warteschlange. **Verhalten beim Schließen:** Wird die App nur minimiert (Home-Taste, andere App, Bildschirm aus), läuft die Musik weiter. Wird die App aus den letzten Apps weggewischt, stoppt die Wiedergabe und die Benachrichtigung verschwindet (Einstellung des Players für das Beenden der App, in der aktuellen Doku prüfen). Liegt eine lokale Datei vor (Download oder eigene Musikdatei), wird immer sie gespielt (funktioniert im Flugmodus). Bei Ladefehlern gilt die Regel aus dem StreamResolver: Quellen für denselben Song durchprobieren, danach anhalten statt zum nächsten Song zu springen.

**Zwischenspeichern beim Abspielen (Wiedergabe-Cache)**:
- Gehörte Songs werden beim Abspielen automatisch zwischengespeichert, damit ein erneutes Abspielen ohne neuen Stream-Abruf klappt – schneller, datensparend und auch bei schlechtem Netz. Das ist kein Download: Der Cache wird automatisch geleert, wenn er voll ist (älteste zuerst).
- Nutze dafür den eingebauten Cache des Players, falls vorhanden (`react-native-track-player` bietet auf Android eine Cache-Größe für ExoPlayer an – in der aktuellen Doku prüfen). Die Größe kommt aus der Einstellung „Cache-Größe“; „Cache leeren“ leert auch diesen Cache.
- Der Cache wird nach einer **stabilen Song-ID** angelegt (Quelle + ID), nicht nach der Stream-Adresse, weil sich die Adresse bei jedem Abruf ändert. Prüfe, ob der Player das unterstützt (Cache-Schlüssel). Wenn nicht, sag es mir und schlage eine Alternative vor (z. B. eigener Cache über den DownloadService mit automatischer Löschung).
- In der privaten Sitzung wird trotzdem zwischengespeichert, aber nicht im Verlauf vermerkt.

**Downloads** (`src/services/DownloadService.ts`):
- Warteschlange mit einstellbarer Anzahl gleichzeitiger Downloads (1–5), Fortsetzen nach Abbruch, Fortschritt in Prozent, Einzel-Download und „Playlist offline speichern“.
- **Download-Buttons in der Oberfläche**: im Vollbild-Player, im Lang-Drück-Menü jedes Songs und als „Offline speichern“ auf Album-, Playlist-, Mix- und Favoritenseiten. Zustände: nicht geladen (↓), in Warteschlange, Fortschritt im Kreis, fertig (✓ grün); erneutes Tippen bietet „Download entfernen“. Heruntergeladene Songs zeigen überall ein kleines ✓.
- **Geschwindigkeitsbegrenzung**: Download in Blöcken über HTTP-Range-Anfragen mit Taktung (Token-Bucket), damit das eingestellte Limit (Unbegrenzt / 5 / 2 / 1 MB/s) über alle laufenden Downloads zusammen eingehalten wird.
- „Nur über WLAN“: Netzwerkstatus überwachen, bei Mobilfunk pausieren und im WLAN automatisch fortsetzen.
- Speicher-Obergrenze beachten; bei Erreichen Hinweis anzeigen statt still abzubrechen.
- Speicherort intern oder SD-Karte (nur Android, nur wenn eine SD-Karte vorhanden ist).
- Cover und Liedtexte werden mit heruntergeladen.
- Downloads von YouTube nutzen dieselben Ausweichstufen (Client-Typen, PoToken) wie die Wiedergabe.

**Android Auto** (`src/services/AutoService.ts`): Prüfe zuerst, ob die verwendete Version von `react-native-track-player` Android Auto (Media-Browser) unterstützt. Falls nicht, baue es über ein Expo-Config-Plugin mit einem nativen Media3-`MediaLibraryService` ein. Menü im Auto: Für dich empfohlen, Favoriten, Eigene Playlists, Offline-Downloads, Auf diesem Handy, Radio (Lieblingssender zuerst). Mit der Desktop Head Unit testbar machen und die Testschritte dokumentieren.

**Google Cast**: Streamen auf Chromecast-Lautsprecher und Fernseher im WLAN.

## 6. Einstellungen (Zahnrad oben rechts, wie in Vorschau v8)

Alle Einstellungen werden in SQLite gespeichert und sofort wirksam. Gruppen und Optionen:

**Soundqualität**
- Streaming über WLAN: Auto / Niedrig / Normal / Hoch / Beste
- Streaming über Mobilfunk: dieselbe Auswahl
- Download-Qualität: Normal / Hoch / Beste
- Datensparmodus (Mobilfunk fest auf Niedrig, kleinere Cover)
- Zuordnung: Niedrig ≈ 64 kbps, Normal ≈ 128 kbps, Hoch ≈ 160 kbps, Beste = höchste Variante der Quelle (inkl. FLAC, wenn vorhanden). Auto = je nach Netz. Hinweistext: Die tatsächliche Qualität hängt von der Quelle ab.

**Downloads**
- Nur über WLAN herunterladen
- Download-Geschwindigkeit: Unbegrenzt / 5 MB/s / 2 MB/s / 1 MB/s
- Gleichzeitige Downloads: 1–5
- Favoriten automatisch offline speichern
- Speicherort: Interner Speicher / SD-Karte (nur Android)
- Speicher-Obergrenze: 2 / 5 / 10 / 20 GB / Unbegrenzt
- Speicheranzeige (Downloads, Cache, frei) und „Alle Downloads löschen“ mit Bestätigung

**Wiedergabe**
- Überblenden 0–12 s (wenn mit dem Player nicht sauber machbar: mir melden, nicht vortäuschen)
- Lückenlose Wiedergabe
- Lautstärke angleichen: Aus / Leise / Normal / Laut (Lautheits-Werte der Quelle nutzen, wo vorhanden, z. B. YouTube; sonst Analyse beim Download)
- Equalizer mit Voreinstellungen (Android über `android.media.audiofx`, ggf. per Config Plugin)
- Autoplay
- Sleep-Timer: Aus / 15 / 30 / 60 Min / Titelende
- Anstößige Inhalte ausblenden (Explicit-Kennzeichnung)
- Mono-Audio
- Abspielgeschwindigkeit nur bei Hörbüchern und Podcasts (im Player)

**Speicher & Daten**
- Cache-Größe: 256 MB / 512 MB / 1 GB / 2 GB, „Cache leeren“ (gilt für Bilder, Liedtexte und den Wiedergabe-Cache gehörter Songs)
- Offline-Modus (nur Heruntergeladenes, Zwischengespeichertes und lokale Dateien, kein Internet)
- Private Sitzung
- Verlauf löschen, letzte Suchen löschen, Empfehlungen zurücksetzen (mit Bestätigung)

**Lokale Musik**
- Musik auf diesem Handy einbeziehen (an/aus, fragt beim Einschalten nach der Berechtigung)
- Ordner ausschließen (z. B. Sprachnachrichten, Klingeltöne), Mindestlänge für Dateien (z. B. 30 s)
- „Jetzt neu einlesen“

**Bibliothek sichern**: Sichern, Wiederherstellen, Playlist importieren

**Auto & Geräte**: Android Auto, bei Bluetooth-Verbindung weiterspielen, auf Lautsprecher & TV streamen

**Über HomeBeat**: Version (inkl. Version von `youtubei.js`), Liste der Musikquellen mit Hinweis „alle aktiv, werden automatisch durchsucht“ (nur Anzeige).
- **Diagnose** (aufklappbar): Knopf „Quellen testen“ – führt je Quelle eine kurze Test-Suche aus, bei YouTube zusätzlich einen Test-Stream je Client-Typ, und zeigt pro Quelle OK/Fehler mit Grund. Dazu die letzten Abspielfehler mit Details. „Bericht kopieren“ kopiert alles als Text, damit ich es an Claude Code weitergeben kann.

## 7. Oberfläche

- Vorbild ist **`homebeat-ui-v8.html`** (liegt im Projektordner). Übernimm Aufbau, Texte und Farben.
- Alle Farben, Schriften, Abstände, Rundungen und Schatten nur in `src/theme/theme.ts`:
  - Hintergrund `#0c0d12`, Karten `#161821` (Hover/gedrückt `#1e212d`), Rahmen `#252836`
  - Akzent `#e11d48` (gedrückt `#be123c`), Akzent weich `rgba(225,29,72,0.14)`
  - Text `#f3f4f6`, Nebentext `#9ca3af`, Erfolg `#10b981`
  - Logo-Rot `#b30000` (nur im Logo)
- **4 Tabs**: Start, Suche, Radio, Bibliothek. Darüber ein Mini-Player (Cover, Titel, Herz, Play/Pause, Fortschrittslinie), der sich zum Vollbild-Player aufziehen lässt.
- **Suche**: Suchleiste mit Vorschlagsliste beim Tippen (siehe Abschnitt 2), darunter Filter-Chips und Ergebnisse; ohne Eingabe die letzten Suchen und darunter die Entdecken-Kacheln. Alben, Playlists und Mixe öffnen Detailseiten (siehe Abschnitt 2, „Künstler-, Album- und Listenseiten“).
- **Radio**: Suchfeld, darunter die Buttons „Filtern“ (links) und „Sortieren“ (rechts) mit aktiven Filter-Chips, alphabetische Senderliste mit ♡ und Nachladen am Listenende (siehe Abschnitt 2, „Radio-Tab“).
- **Bibliothek**: Kacheln Playlist importieren, Favoriten, Lieblingssender, Offline-Downloads, Auf diesem Handy, darunter „Eigene Playlists“ mit Button „➕ Neue Playlist“.
- **Vollbild-Player**: großes Cover, Fortschrittsleiste, Quellen-Kürzel und tatsächliche Bitrate, Download-Schalter, Warteschlange mit Autoplay-Schalter, synchron mitlaufende Liedtexte (aktive Zeile hervorgehoben), Sleep-Timer. Bei einem Ladefehler: Fehlerhinweis mit Details sowie „Erneut versuchen“ und „Nächster Song“.
- Kopfzeile: Logo + „Home**Beat**“ links, Zahnrad rechts.
- Lade-, Leer- und Fehlerzustände für jede Liste (z. B. „Keine Verbindung – nur Downloads verfügbar“).
- Leichtes haptisches Feedback (`expo-haptics`) bei Play/Pause und Favorit.

## 8. Phasen

1. **Grundgerüst**: Projekt, Branding/Icon, Polyfills, Theme, Navigation mit 4 Tabs und leerem Einstellungs-Bildschirm, Datenbank mit Migrationen, Test-Suche über `youtubei.js`, erster `.apk`-Build.
2. **Abspielen**: Player, StreamResolver, YouTube Music mit allen Robustheits-Stufen (PoToken über BgUtils, Client-Typen, Piped/Invidious), Wiedergabe-Cache, Mini- und Vollbild-Player, Hintergrundwiedergabe, Fehlerverhalten ohne Durchspringen der Warteschlange. Test: mindestens 20 verschiedene Songs nacheinander abspielen und je einen Song über 10 Minuten laufen lassen (prüft, dass Streams nicht nach kurzer Zeit mit 403 abbrechen).
3. **Alle Quellen**: übrige Provider inkl. fyyd und lokaler Musikdateien, AggregatorService mit Zusammenfassen und Rangfolge, Suchvorschläge beim Tippen, Künstler-, Album- und Listenseiten (inkl. Shuffle-Button und Detailseiten), Such-Filter nach Inhaltsart, Radio-Tab mit Filtern/Sortieren.
4. **Bibliothek**: eigene Playlists, Favoriten-Liste, Lieblingssender, „Auf diesem Handy“, Import (Spotify-Datenexport, CSV), Sichern/Wiederherstellen.
5. **Offline**: DownloadService mit Warteschlange, Download-Buttons in der Oberfläche, Geschwindigkeitsbegrenzung, WLAN-Regel, Speicherverwaltung.
6. **Einstellungen**: alle Optionen aus Abschnitt 6 mit echter Wirkung, inkl. Diagnose.
7. **Empfehlungen & Liedtexte**: RecommendationService, Start-Tab, Autoplay (auch nach Ende von Künstler-, Album- und Playlist-Wiedergabe), LRCLIB.
8. **Auto & Cast**: Android Auto, Google Cast, Bluetooth-Fortsetzen.
9. **Feinschliff & Übergabe**: Fehlerzustände, Leistung bei langen Listen, kurze Anleitung `ANLEITUNG.md` für die Familie (App installieren, Playlists importieren, Sicherung anlegen) und für mich (neue `.apk` bauen, Schlüssel eintragen, was tun, wenn eine Quelle ausfällt). Dazu ein eigener Abschnitt **„Wenn YouTube nicht mehr geht“**: Diagnose in der App ausführen, zuerst die Fern-Konfiguration anpassen (Client-Reihenfolge, Wege abschalten), bei Code-Änderungen `youtubei.js` (und BgUtils) aktualisieren und per `npx eas-cli update --channel preview` verteilen; nur bei nativen Änderungen eine neue `.apk` bauen und die Versionsangaben in der Fern-Konfiguration erhöhen.

---

## Nachtrag v8.4 für ein bestehendes Projekt

Wenn du schon mitten im Projekt bist, kopiere nur diesen Block in Claude Code:

> Bitte übernimm die Änderungen aus v8.4 des Master-Prompts in das bestehende Projekt, ohne Funktionierendes kaputt zu machen. Lies dazu zuerst die `CLAUDE.md` und prüfe, welche Phase erreicht ist.
>
> 1. **YouTube-Logik bündeln**: Alles zu YouTube (Sitzung, Suche, Stream-Adressen, Entschlüsselung) nach `src/providers/youtube/` verschieben. Der Rest der App nutzt nur das `MusicProvider`-Interface.
> 2. **PoToken**: mit BgUtils (`bgutils-js`) nach aktueller Doku von `youtubei.js` erzeugen, in React Native voraussichtlich über eine unsichtbare WebView. Token zwischenspeichern und vor Ablauf erneuern. Wenn das nicht sauber geht, sag es mir.
> 3. **Client-Typen als Ausweichstufe**: Bei Stream-Fehlern denselben Song mit anderen von `youtubei.js` unterstützten Client-Typen anfragen; Reihenfolge in `clients.ts`, zuletzt erfolgreicher zuerst. Reihenfolge im Fehlerfall: Client-Typen → frischer PoToken/Player-Code → Piped/Invidious → andere Quelle über den StreamResolver.
> 4. **Wiedergabe-Cache**: gehörte Songs über den Cache von `react-native-track-player` zwischenspeichern, Größe aus der Einstellung „Cache-Größe“, Cache-Schlüssel = stabile Song-ID. Wenn der Player das nicht kann, Alternative vorschlagen.
> 5. **Fehlerdetails und Diagnose**: versuchte Client-Typen mit HTTP-Status in den Fehlerdetails anzeigen; unter „Über HomeBeat“ eine Diagnose mit „Quellen testen“ und „Bericht kopieren“ (falls die Einstellungen schon existieren, sonst als offenen Punkt in die `CLAUDE.md`).
> 6. `CLAUDE.md` um diese Regeln ergänzen, `npx tsc --noEmit` ausführen, committen und mir sagen, wie ich es teste (20 Songs nacheinander, ein Song über 10 Minuten).

## Nachtrag v8.5 für ein bestehendes Projekt

> Bitte übernimm zwei Änderungen aus v8.5 des Master-Prompts, ohne Funktionierendes kaputt zu machen:
>
> 1. **Verhalten beim Schließen**: Nur minimiert (Home-Taste, andere App, Bildschirm aus) läuft die Musik weiter. Wird HomeBeat aus den letzten Apps weggewischt, stoppt die Wiedergabe und die Benachrichtigung verschwindet. Prüfe in der Doku des verwendeten Players, welche Einstellung das steuert. Sag mir, ob dafür ein neuer Development Build nötig ist.
> 2. **„Alle Songs anzeigen“ auf der Künstlerseite** (wie bei Spotify): vollständige, nachladbare Liste aller Songs des Künstlers (YouTube Music: Songs-Liste des Künstlers mit Weiterladen, ergänzt um Titel aus Alben und Singles, Doppelte zusammenfassen), dazu „Alle Alben“ und „Alle Singles & EPs“ komplett, sortierbar nach Jahr, jeweils mit „Alle abspielen“ und „Zufallswiedergabe“. Falls die Künstlerseite noch gar nicht existiert (Phase 3), baue sie jetzt mit.
> 3. `CLAUDE.md` ergänzen, `npx tsc --noEmit`, committen und mir sagen, wie ich es teste.

## Nachtrag v8.6 für ein bestehendes Projekt

> Bitte übernimm die neue Rangfolge der Suchergebnisse aus v8.6 des Master-Prompts (Abschnitt 2, AggregatorService, „Rangfolge der Treffer“), ohne Funktionierendes kaputt zu machen:
>
> 1. **Künstlersuche**: Passt der Suchbegriff auf einen Künstlernamen, steht der Künstler ganz oben als großer Top-Treffer (antippbar zur Künstlerseite), darunter seine beliebtesten Songs, dann Alben, dann der Rest.
> 2. **Songsuche**: Ganz oben der genau passende Song in der offiziellen Version, danach andere Versionen desselben Songs (Live, Remix, Akustik, Cover), danach ähnliche Titel und weitere Songs des Künstlers, danach Alben und Playlists. Bei „Künstler + Titel“ beides erkennen.
> 3. Bewertung per Punktzahl mit Normalisierung (Groß-/Kleinschreibung, Akzente, „feat.“, Klammerzusätze) und Abzügen für Live/Remix/Cover/Karaoke/Sped up usw., wenn das nicht gesucht wurde. Später antwortende Quellen verdrängen einen angezeigten Top-Treffer nicht mehr.
> 4. Logik in `src/services/searchRanking.ts` mit Tests für Beispiele (z. B. „ed sheeran“, „get lucky“, „perfect ed sheeran“, „annenmaykantereit“, „the end doors“).
> 5. `CLAUDE.md` ergänzen, `npx tsc --noEmit`, Tests laufen lassen, committen und mir sagen, wie ich es teste und ob ein neuer Build nötig ist.

## Nachtrag v8.7 für ein bestehendes Projekt

> Bitte baue die automatische Anpassung aus v8.7 des Master-Prompts ein (Abschnitt 2, „Automatische Updates und Fern-Konfiguration“), ohne Funktionierendes kaputt zu machen. Ziel: Die installierten Apps der Familie passen sich bei YouTube-Änderungen selbst an, ohne neue APK und ohne Konto.
>
> 1. **EAS Update**: `expo-updates` nach aktueller Expo-Doku einbauen, Kanal `preview` in `eas.json`, Laufzeitversion nach Expo-Empfehlung. Update beim Start im Hintergrund prüfen und laden, beim nächsten Start aktivieren; nie mitten in der Wiedergabe neu starten.
> 2. **Fern-Konfiguration**: JSON-Datei von einer öffentlich lesbaren Adresse (eigenes öffentliches GitHub-Repository oder Gist, Adresse in `src/config/remote.ts`) mit Client-Reihenfolge, abgeschalteten Abrufwegen, Invidious-/Piped-Instanzen, Zeitlimits und Versionshinweis. Streng prüfen, in SQLite zwischenspeichern, Start nie verzögern, Rückfall auf gespeicherte bzw. eingebaute Werte. `remote-config.example.json` mit Erklärung anlegen. Sag mir genau, wie ich das öffentliche Repository bzw. den Gist anlege und welche Adresse ich dir gebe.
> 3. **Versionshinweis**: Ist laut Fern-Konfiguration eine neuere APK verfügbar, Hinweis mit Download-Knopf (einmal pro Version; bei `minimumVersion` bei jedem Start).
> 4. **Diagnose** um App-Version, Update-ID/-Datum, Kanal und Version der Fern-Konfiguration ergänzen, dazu „Jetzt nach Updates suchen“.
> 5. Versionsnummer erhöhen. Mir sagen, dass dafür ein neuer Development Build und eine neue Preview-APK nötig sind, und Schritt für Schritt erklären: neue APK bauen und verteilen, danach ein Test-Update veröffentlichen und prüfen, dass es ankommt.
> 6. In `ANLEITUNG.md` (bzw. `CLAUDE.md`, falls es die Anleitung noch nicht gibt) dokumentieren: Update veröffentlichen, zurückrollen, Fern-Konfiguration ändern. `npx tsc --noEmit`, Tests, committen.

## Nachtrag v8.8 für ein bestehendes Projekt

> Bitte setze die Suchvorschläge beim Tippen nach v8.8 des Master-Prompts um (Abschnitt 2, „Suchvorschläge beim Tippen“). Falls du sie in Phase 3 schon gebaut hast, gleiche sie daran an:
>
> 1. Ab dem 2. Buchstaben (ca. 250 ms Verzögerung) ein aufklappendes Vorschlagsfenster direkt unter der Suchleiste, wie bei Spotify oder Google. Schließt sich beim Tippen daneben, beim Absenden oder mit der Zurück-Taste.
> 2. Vorschläge passen schon auf Wortanfänge, auch mitten im Namen: „sys“ → „System of a Down“, „ed sh“ → „Ed Sheeran“, „down“ → „System of a Down“. Groß-/Kleinschreibung und Akzente egal.
> 3. Aufbau: bis zu 3 Künstler (rundes Bild), bis zu 4 Songs (Cover, Titel, Künstler), bis zu 2 Alben, dazu Text-Vorschläge zum Vervollständigen. Eingegebenen Teil hervorheben. Höchstens ca. 10 Einträge, Rangfolge wie bei der Suche.
> 4. Tippen auf einen Künstler öffnet die Künstlerseite, auf einen Song spielt ihn ab, auf einen Text-Vorschlag startet die volle Suche. Veraltete Anfragen abbrechen, wenn weitergetippt wird.
> 5. Tests für „sys“, „ed sh“ und „down“, `npx tsc --noEmit`, committen und mir sagen, wie ich es teste.

## Nachtrag v8.9 für ein bestehendes Projekt

> Bitte setze drei Verbesserungen aus v8.9 des Master-Prompts um (Abschnitt 2: „Radio-Tab“, „Entdecken-Kacheln in der Suche“ und der Punkt zur Groß-/Kleinschreibung im AggregatorService), ohne Funktionierendes kaputt zu machen:
>
> 1. **Radio-Tab**: Sender standardmäßig alphabetisch (A–Z) sortieren, seitenweise laden (ca. 50 je Abruf) und kurz vor dem Listenende automatisch nachladen, mit Ladeanzeige. Oben ein Suchfeld für Sendernamen, kombinierbar mit Genre- und Länderfilter (Standard Deutschland). Sortierung umschaltbar: A–Z, Beliebtheit, zuletzt gehört. Doppelte und defekte Sender ausblenden.
> 2. **Entdecken-Kacheln** im Such-Tab, wenn nichts eingegeben ist: farbige Karten mit Titel, Play-Knopf unten links und Titelanzahl/Dauer unten rechts (wie bei Spotify „Alle durchsuchen“). Bereiche: Charts (Top 100 Deutschland, Top 50 weltweit), Neuerscheinungen, Genres (u. a. Rock, Metal, Deathcore, Hip-Hop, Deutschrap, Pop, Techno, House, Klassik, Jazz, Schlager, Indie, Punk, Chill). Quellen: YouTube-Music-Charts/Explore/Genres und Deezer; fehlt ein Genre, Playlist-Suche nutzen. Antippen öffnet eine Listenseite mit „Alle abspielen“ und „Zufallswiedergabe“. Zwischenspeichern, Kachel-Liste in `src/config/discover.ts`.
> 3. **Groß-/Kleinschreibung egal** überall (Suche, Vorschläge, Sendersuche, Bibliothek): Eingabe vor Abfrage und Vergleich normalisieren, Anzeige in Original-Schreibweise. Tests z. B. für „metallica“, „METALLICA“, „System Of A Down“.
> 4. `CLAUDE.md` ergänzen, `npx tsc --noEmit`, Tests, committen. Sag mir, ob das per `eas update` an die Tester gehen kann oder eine neue APK braucht.

## Nachtrag v8.10 für ein bestehendes Projekt

> Bitte setze die Verbesserungen aus v8.10 des Master-Prompts um (Rückmeldungen von Testern), ohne Funktionierendes kaputt zu machen. Lies zuerst die `CLAUDE.md` und sag mir, welche Phase erreicht ist. Die genaue Beschreibung steht jeweils im genannten Abschnitt dieser Datei.
>
> 1. **Favoriten öffnen (Fehler)**: Die Kachel „Favoriten“ in der Bibliothek öffnet nichts. Sie soll die Favoriten-Listenseite öffnen (Abschnitt 3, „Favoriten“): Liste mit Cover, Titel, Künstler, Anzahl, „Alle abspielen“, „Zufallswiedergabe“, Sortierung, Herz zum Entfernen, Leerzustand.
> 2. **Detailseiten statt sofort abspielen** (Abschnitt 2, „Künstler-, Album- und Listenseiten“): Alben, Playlists, YouTube-Mixe, Charts- und Genre-Listen öffnen eine Detailseite mit Titelliste; Antippen eines Titels spielt ab diesem Titel und reiht den Rest dahinter ein. Einzelaufnahmen (DJ-Sets, Mixe, Konzerte) zeigen Beschreibung und, falls vorhanden, eine Titelliste mit Zeitmarken zum Springen – keine Songs vortäuschen. Der Play-Knopf auf Kacheln darf direkt abspielen.
> 3. **Download-Buttons** (Abschnitt 5, „Downloads“): Prüfe, ob der DownloadService (Phase 5) schon existiert. Falls ja: Buttons im Vollbild-Player, im Lang-Drück-Menü und „Offline speichern“ auf Album-, Playlist-, Mix- und Favoritenseiten mit den Zuständen ↓ / Warteschlange / Fortschritt / ✓. Falls nein: sag es mir, dann kommen die Buttons mit Phase 5.
> 4. **Shuffle auf der Künstlerseite** (Abschnitt 2): oben große Buttons „Zufallswiedergabe“ und „Abspielen“; Shuffle spielt alle Songs des Künstlers, startet sofort und lädt den Rest im Hintergrund nach.
> 5. **Ähnliche Songs danach** (Abschnitt 4, „Autoplay“): Prüfe, ob Autoplay (Phase 7) schon umgesetzt ist. Falls ja: nach regulärem Ende einer Künstler-, Album- oder Playlist-Wiedergabe ähnliche Songs anhängen und im Player unter „Als Nächstes: ähnliche Songs“ zeigen; nie nach einem Fehler. Ist es gebaut und greift nicht, Fehler suchen und beheben. Falls nein: sag es mir, dann kommt es mit Phase 7.
> 6. **Lieblingssender** (Abschnitt 3): per ♡ markierte Radiosender als eigene Kachel „Lieblingssender“ in der Bibliothek, Liste mit Abspielen, Entfernen und Sortieren per Ziehen; in SQLite (UUID + Name, Logo, Stream-Adresse), in Sicherung/Wiederherstellung und in Android Auto unter „Radio“ zuerst.
> 7. **Radio-Tab oben** (Abschnitt 2, „Radio-Tab“): unter dem Suchfeld links Button „Filtern“ (Bottom-Sheet: Land, Genre, Sprache, Kürzlich hinzugefügt, Beliebt, Nur hohe Qualität, Nur Lieblingssender; Zurücksetzen/Anwenden; aktive Filter als entfernbare Chips) und rechts Button „Sortieren“ (A–Z, Z–A, Beliebtheit, Zuletzt gehört). Ersetzt die bisherigen Chips. Filter und Sortierung bleiben nach Neustart erhalten; Senderanzahl, Suche und Nachladen richten sich danach.
> 8. **Kleinere Updates** (Abschnitt 2, „Automatische Updates“): Expo-SDK-Version prüfen. Ab SDK 55 Bundle-Diffing nach https://docs.expo.dev/eas-update/bundle-diffing/ einschalten und sagen, ob dafür eine neue APK nötig ist. Darunter nicht eigenmächtig upgraden, sondern mir sagen, was ein Upgrade bedeuten würde. Prüfen, dass große Assets nicht bei jedem Update neu ausgeliefert werden.
> 9. `CLAUDE.md` ergänzen, Tests für Detailseiten, Favoritenliste, Shuffle aller Künstler-Songs, Lieblingssender und Radio-Filter/-Sortierung, `npx tsc --noEmit`, committen. Zum Schluss eine Liste: was erledigt ist, was auf eine spätere Phase wartet, und ob es per `eas update` an die Tester gehen kann oder eine neue APK braucht.
