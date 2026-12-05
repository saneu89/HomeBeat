# HomeBeat – Projektregeln

Private Musik-Streaming-App für Familie und Freunde. Wird **nicht veröffentlicht**, sondern als `.apk` direkt weitergegeben.
Kein eigener Server, keine Werbung, kein Login, keine Konten. Jedes Handy arbeitet für sich allein, alle Daten liegen lokal (SQLite).

## Arbeitsweise (strikt)

- Arbeit in Phasen (siehe unten). Am Ende jeder Phase: `npx tsc --noEmit` fehlerfrei, kurze Zusammenfassung (was fertig ist, wie testen), Git-Commit, dann **anhalten und auf „weiter“ warten**.
- Vor dem Einbau jeder Bibliothek die **aktuelle offizielle Doku** prüfen (Version, Import-Pfade, Expo-Kompatibilität). Code-Beispiele aus dem Auftrag nicht blind übernehmen. Expo-Pakete immer mit `npx expo install <paket>` installieren.
- Funktionen, die technisch nicht sauber gehen, **nicht vortäuschen**: melden, Alternative vorschlagen, Einstellung im Zweifel ausblenden.
- Kein Platzhalter-Code, keine stillen TODOs. Offene Punkte stehen unten in „Offene Punkte“.
- Alle Benutzertexte auf **Deutsch**. Immer „Favoriten“, nie „Lieblingssongs“.

## Technik

- Expo SDK 58 (React Native 0.88, React 19.3), TypeScript strict, Expo Router (Routen in `src/app/`).
- **Development Build** statt Expo Go (native Module: Track-Player, Android Auto, Cast).
- Ziel: Android. Code bleibt plattformneutral (iOS später möglich); CarPlay/iOS-Signierung entfallen vorerst.
- Package `app.homebeat.music`, Name „HomeBeat“, Slug `homebeat`.
- Icons/Splash werden mit `npm run icons` aus `assets/HomeBeat_icon.jpeg` erzeugt (weißen Rand wegschneiden, unverzerrt zentrieren, Adaptive Icon komplett im sicheren 66-%-Kreis).
- `android/` und `ios/` werden generiert (CNG) – nie von Hand ändern, nur über `app.json` und Config-Plugins.
- Einstiegsdatei `index.ts` lädt `src/polyfills.ts`, dann `src/services/playbackSession.ts` (UI-frei!), dann `expo-router/entry`.
- Player: **@rntp/player** (= react-native-track-player v5). v4.1.2 baut unter RN 0.88/New Architecture nicht mehr (Kotlin-/Bridgeless-Fehler, Issues ohne Fix geschlossen). v5 ist frei für private, nicht-kommerzielle Nutzung (license.txt). Typen über `paths` in tsconfig auf `lib/typescript` gemappt (Deep-Import im TS-Quellcode).
- **Schließen der App (Master-Prompt v8.5):** Nur minimiert (Home-Taste, andere App, Bildschirm aus) läuft die Musik weiter. Aus den letzten Apps weggewischt → Wiedergabe stoppt, Benachrichtigung verschwindet. Gesteuert über `android.taskRemovedBehavior: 'stop'` in `setupPlayer` (@rntp/player ≥ 5.4, Standard wäre `'continue'`); reine JS-Einstellung, kein neuer Development Build nötig.
- Warteschlange gehört der App (`playerStore`); der native Player bekommt nur aktuellen + nächsten Titel mit frisch aufgelöster URL.
- **EAS Update (Master-Prompt v8.7):** `expo-updates`, `runtimeVersion: { policy: "appVersion" }`, `updates.url` = `https://u.expo.dev/<projectId>`, Kanal `preview` (Profil `preview` in `eas.json`; `production` → Kanal `production`). Standardverhalten genügt: beim Start im Hintergrund prüfen/laden, beim nächsten Start aktiv, Absturz → automatischer Rückfall. **Jede Änderung an nativen Teilen (neue native Bibliothek, Config-Plugin, Expo-SDK) braucht eine höhere `version` in `app.json` + `package.json` (und `android.versionCode`) und eine neue APK** – sonst lädt ein Update auf eine unpassende App. Code in `src/services/UpdateService.ts` (Diagnose, „Jetzt nach Updates suchen“, Versionshinweis).
- **Fern-Konfiguration (v8.7):** Adresse `REMOTE_CONFIG_URL` in `src/config/remote.ts` (leer = aus), Prüfung `parseRemoteConfig` dort (Test `scripts/check-remote-config.mts`), Laden/Speichern (SQLite `settings`, Schlüssel `remoteConfig`, 3 s Zeitlimit, nie blockierend) in `src/services/RemoteConfigService.ts`. Wirkt auf: Client-Reihenfolge (`clients.ts`), abgeschaltete Abrufwege (StreamResolver + Diagnose, genauer Schlüssel oder Anfang bis `:`), abgeschaltete Quellen (`isProviderActive` in `providers/index.ts`), Invidious-/Piped-Instanzen (`proxies.ts`), Zeitlimits (Suche je Quelle, Abrufweg), Versionshinweis. Beispiel mit Erklärung: `remote-config.example.json`.
- Geheimnisse: `src/config/secrets.ts` (in `.gitignore`, wird bei `npm install` aus `secrets.example.ts` angelegt). Fehlt ein Schlüssel, wird die betroffene Quelle **still übersprungen** – die App muss ohne jeden einzelnen Schlüssel funktionieren.

## Architektur

- `src/theme/theme.ts`: **alle** Farben, Schriften, Abstände, Rundungen, Schatten. Nirgendwo sonst Farbwerte.
- `src/providers/`: ein `MusicProvider`-Interface, eine Datei pro Quelle. Alle Quellen sind immer aktiv – **keine** Einstellung zum Abschalten, **keine** Reihenfolge-Auswahl, kein Filter nach Quelle.
- **YouTube gebündelt** in `src/providers/youtube/` (Sitzung `innertube.ts`, Suche `index.ts`, Umwandlung in UnifiedItem `mapping.ts`, Künstler/Alben `artist.ts`, Stream-Adressen/Entschlüsselung `streams.ts`, Client-Reihenfolge `clients.ts`, PO-Token `poToken.ts`, Piped/Invidious `proxies.ts`). Der Rest der App nutzt nur das `MusicProvider`-Interface (`getProvider('yt')`); einzige Ausnahme ist die WebView-Hülle `PoTokenWebView.tsx`, die sich bei `poToken.ts` anmeldet.
- **Ausweichstufen bei Stream-Fehlern (YouTube):** 1. derselbe Song mit anderen youtubei.js-Client-Typen (Reihenfolge in `clients.ts`, zuletzt erfolgreicher zuerst; ein Client zählt erst als erfolgreich, wenn der Prüfabruf ab 2 MB klappt) → 2. einmal frischer Player-Code + PO-Token (`yt-direct:frisch`, höchstens alle 10 min) → 3. gleicher Song bei anderen Quellen über den StreamResolver → 4. Piped/Invidious. Abweichung vom Master-Prompt v8.4 (dort Piped/Invidious vor den anderen Quellen): Die Instanzen sind derzeit fast alle offline, vorne kosteten sie bis zu ~70 s pro Song, bevor eine funktionierende Ausweichquelle drankommt. Umstellen, sobald sie wieder zuverlässig laufen.
- PO-Token: Ablauf wie NewPipe (PoTokenWebView; nur als Vorbild gelesen, kein Code übernommen – GPL): Challenge und GenerateIT holt die App selbst (POST `https://www.youtube.com/api/jnn/v1/Create` bzw. `/GenerateIT`, Desktop-Chrome-UA, `x-goog-api-key`, `x-user-agent: grpc-web-javascript/0.1`), Create-Antwort ggf. entschlüsselt (Base64, jedes Byte +97); die WebView führt nur den Interpreter-Text und BotGuard aus und lädt nichts aus dem Netz. Jeder neue Minter läuft in einer frisch geladenen WebView. Safe Browsing der WebView ist per Config-Plugin `plugins/withWebViewSafeBrowsingOff.js` aus (wirkt erst nach neuem Build). Minter gilt GenerateIT-TTL minus 10 min; Tokens je Video-ID werden so lange zwischengespeichert.
- Fehlerdetails enthalten jeden versuchten Weg mit Schlüssel (z. B. `yt-direct:ANDROID_VR`) und Fehler bzw. HTTP-Status. Diagnose unter Einstellungen → „Über HomeBeat“: „Quellen testen“ probiert je Quelle jeden Weg einzeln, „Bericht kopieren“ öffnet das Teilen-Menü (dort „Kopieren“; expo-clipboard bräuchte einen neuen Development Build).
- **Rangfolge der Suchtreffer (Master-Prompt v8.6):** `src/services/searchRanking.ts` (`rankResults`, reine Funktion). Absicht erkennen: Suchbegriff = Künstlername (ohne Leerzeichen verglichen) **und** es gibt mehr Songs dieses Künstlers als Songs mit diesem Titel → Künstlersuche (Top-Treffer Künstler, seine Songs in Quellen-Reihenfolge, seine Alben/weitere Kanäle, Rest). Sonst Songsuche: Top-Treffer = passender Titel ohne ungewollte Abwandlung, offiziell bevorzugt; dann derselbe Song vom selben Künstler, andere Versionen (Live/Remix/Akustik/Cover, gleicher Titel anderer Künstler), ähnliche Titel und weitere Songs des Künstlers, Alben/Playlists, Rest. „Künstler + Titel“ in beliebiger Reihenfolge: alle Wörter eines Künstlernamens aus den Treffern stehen im Suchbegriff, nur Künstler mit Songs in den Treffern (sonst greifen Zufallskanäle wie „Get Lucky“). Titelkern: Klammern und Künstlerteil bei „Künstler - Titel“ entfernt; Abwandlungen nur im abgetrennten Zusatz gesucht (kein Abzug für „Live Forever“). Punkte: Stufe (Abstand 100) + offiziell 20 + Künstler passt 15 + 10 je weitere Quelle − 40 je ungewollter Abwandlung − 0,5 je Platz in der eigenen Quelle (max. 15). `pinnedTopId` hält einen angezeigten Top-Treffer oben. Tests: `npm test` (`scripts/check-search-ranking.mts`, echte YT-Treffer vom 03.12.2026). Die YouTube-Suche übernimmt die „Top-Ergebnis“-Karte als Künstler-Treffer (`mapArtistCard`) und ergänzt bei den Songs darin den fehlenden Künstlernamen.
- **Mehrquellen-Suche (Phase 3):** `src/services/AggregatorService.ts` (`searchAll`) fragt alle verfügbaren Quellen parallel (10 s je Quelle), sortiert nach jeder Antwort neu (`rankResults` mit `pinnedTopId`) und fasst Doppelte zusammen (`mergeDuplicates` in `searchRanking.ts`: gleicher Titel + erster Künstler, Dauer ±5 s, bessere Platzierung bleibt). Such-Filter = Chips nach Inhaltsart (Vorschau v8), geben `types` an die Quellen weiter. Container (Album, Playlist, Hörbuch, Podcast) spielen beim Antippen ihre Titel über `getAlbumTracks`.
- Quellen ohne Schlüssel: Internet Archive (Konzerte/Netlabels als Album, Titel-ID `archive:<identifier>/<datei>`), LibriVox (über das Archiv, Sammlung `librivoxaudio` – die LibriVox-API sucht nur exakte Titel), Openverse (nur Jamendo/ccMixter/Wikimedia, Freesound sind Geräusche), hearthis.at (ab 20 min = DJ-Set `mix`), Radio Browser (Radio-Tab + Sendersuche, Stream über `/json/url/<uuid>`). Mit Schlüssel: Jamendo, Podcast Index (Suche = Sendungen, Antippen = neueste 50 Folgen).
- `src/types/UnifiedItem.ts`: einheitliches Datenmodell; `id` immer mit Quellen-Präfix (z. B. `yt:…`).
- `src/services/`: AggregatorService, StreamResolver, AudioPlayerService, DownloadService, RecommendationService, AutoService.
- `src/database/`: expo-sqlite, Migrationen über `PRAGMA user_version` in `migrations.ts` (nur anhängen, nie bestehende Migrationen ändern).
- Stream-URLs erst beim Abspielen holen (laufen ab), nur kurz zwischenspeichern.
- **Fehlerverhalten beim Abspielen:** Kann ein Song über keine Quelle geladen werden, stoppt die Wiedergabe bei diesem Song. Nie automatisch zum nächsten Song springen, die Warteschlange im Fehlerfall nicht durcharbeiten. Stattdessen Fehlermeldung mit Details (Quelle/Client, Fehler bzw. HTTP-Status, versuchte Ausweichquellen) und die Knöpfe „Erneut versuchen“ und „Nächster Song“. Gilt auch im Hintergrund/auf dem Sperrbildschirm: dort pausieren und den Fehler in der Benachrichtigung zeigen. Autoplay greift nur nach einem regulär zu Ende gespielten Song, nie nach einem Fehler.
- Spotify Web API wird **nicht** verwendet; Spotify-Daten nur über den offiziellen Datenexport (ZIP/JSON).
- Kein Teilen von Playlists, keine Familien-Mitglieder, keine Einladungslinks.

## Oberfläche

- Vorbild: `homebeat-ui-v8.html` (Aufbau, Texte, Farben).
- 4 Tabs: Start, Suche, Radio, Bibliothek; darüber Mini-Player; Zahnrad oben rechts öffnet Einstellungen.
- **Künstlerseite (Master-Prompt v8.5, vorgezogen aus Phase 3):** `src/app/artist/[id].tsx` (Beliebte Songs, Alben, Singles & EPs als Vorschau), `artist/songs.tsx` („Alle Songs“: seitenweise nachladbar – YT-Music-Songliste des Künstlers, danach Titel aus allen Alben und Singles; Doppelte nach ID bzw. bereinigtem Titel zusammengefasst, erste Fassung bleibt), `artist/releases.tsx?kind=albums|singles` (komplett, „Neueste/Älteste zuerst“ nach Jahr). Jede Liste mit „Alle abspielen“ und „Zufallswiedergabe“ (`PlayAllButtons`; lädt vorher alle Seiten bzw. Albumtitel). Album antippen = Album abspielen (eigene Albumseite folgt später). Unterseiten außerhalb der Tabs nutzen `DetailScreen` (Zurück-Knopf + Mini-Player). Daten über optionale `MusicProvider`-Methoden `getArtist`, `getArtistReleases`, `artistSongs`, `getAlbumTracks`; YouTube in `src/providers/youtube/artist.ts`. Erreichbar über Künstler-Treffer in der Suche.
- Jede Liste hat Lade-, Leer- und Fehlerzustand.
- Leichtes Haptik-Feedback (expo-haptics) bei Play/Pause und Favorit.

## Befehle

```bash
npm install                  # legt auch src/config/secrets.ts an, falls fehlend
npm run icons                # Icons/Splash neu erzeugen
npx tsc --noEmit             # Typprüfung (Pflicht am Ende jeder Phase)
npm test                     # Selbsttests (Abgleich, Rangfolge der Suche)
npx expo start --dev-client  # Dev-Server für den Development Build
npx expo run:android         # lokaler Build + Installation (Android SDK + JDK 17 nötig)
npx eas-cli@latest build -p android --profile preview          # .apk in der Expo-Cloud
npx eas-cli@latest build -p android --profile preview --local  # .apk lokal (Linux/macOS/WSL)
```

## Updates und Fern-Konfiguration (Anleitung, bis es `ANLEITUNG.md` gibt)

**Update veröffentlichen** (nur JavaScript/Bilder, keine neuen nativen Bibliotheken):
```bash
npx tsc --noEmit && npm test
npx eas-cli@latest update --channel preview --message "Kurz, was sich ändert" --environment preview
```
Die Handys laden es beim nächsten Start im Hintergrund und nutzen es ab dem Start danach (App zweimal schließen/öffnen). Welche Geräte es geladen haben: expo.dev → Projekt homebeat → Updates → Update anklicken (Installationen). In der App: Einstellungen → Über HomeBeat zeigt Update-ID und Datum.

**Fehlerhaftes Update zurückrollen:** `npx eas-cli@latest update:rollback` (fragt Kanal und Ziel ab: vorheriges Update oder eingebaute Fassung der APK). Alternativ den letzten funktionierenden Stand neu veröffentlichen (`git checkout <commit>` + `eas update`).

**Neue APK nötig** (native Änderung): `version` in `app.json` und `package.json` erhöhen, `android.versionCode` +1, dann `npx eas-cli@latest build -p android --profile preview`. Link aus expo.dev verteilen und in der Fern-Konfiguration `app.latestVersion`/`downloadUrl` setzen → alle älteren Apps zeigen den Hinweis.

**Fern-Konfiguration ändern:** Datei `remote-config.json` im öffentlichen GitHub-Repository `homebeat-config` bearbeiten (Felder siehe `remote-config.example.json`, `schemaVersion` muss 1 bleiben, `configVersion` hochzählen). Wirkt beim nächsten App-Start (GitHub-Raw-Adressen werden bis zu ~5 min zwischengespeichert). Diagnose zeigt die geladene `configVersion`. Ungültige Datei → die Apps behalten die zuletzt gültige.

## Phasen

1. Grundgerüst: Projekt, Branding/Icon, Polyfills, Theme, Navigation (4 Tabs, leere Einstellungen), Datenbank mit Migrationen, Test-Suche über youtubei.js, erster .apk-Build. **← erledigt (auf Handy getestet)**
2. Abspielen: Player, StreamResolver, YouTube Music + Ausweichwege, Mini-/Vollbild-Player, Hintergrundwiedergabe. **← erledigt**
3. Alle Quellen: übrige Provider, AggregatorService (Zusammenfassen, Rangfolge), Such-Filter nach Inhaltsart, Radio-Tab. (Künstlerseite für YouTube Music bereits vorgezogen.) **← erledigt (05.12.2026, auf dem Handy ungetestet)**
4. Bibliothek: Playlists, Favoriten, Import (Spotify-Export, CSV), Sichern/Wiederherstellen.
5. Offline: DownloadService (Warteschlange, Tempolimit, WLAN-Regel, Speicherverwaltung).
6. Einstellungen: alle Optionen mit echter Wirkung.
7. Empfehlungen & Liedtexte: RecommendationService, Start-Tab, Autoplay, LRCLIB.
8. Auto & Cast: Android Auto, Google Cast, Bluetooth-Fortsetzen.
9. Feinschliff & Übergabe: Fehlerzustände, lange Listen, ANLEITUNG.md.

## Offene Punkte

- Lizenz @rntp/player: frei nur für „Personal Use“ (private Person, nicht-kommerziell). HomeBeat (privat, kostenlos, Familie/Freunde) sollte darunter fallen – Entscheidung liegt beim Nutzer. Alternative wäre expo-audio (MIT, aber ohne Android Auto).
- YouTube-Direktabruf: Auf dem Handy funktioniert YTMUSIC (Test 23.11.2026). Vom Entwicklungsrechner liefert YouTube LOGIN_REQUIRED (Bot-Schutz, IP-abhängig). Ohne PO-Token kann YouTube Streams jederzeit sperren → Ausweichwege wichtig.
- Piped/Invidious (23.11.2026 geprüft): Die meisten Piped-Instanzen der offiziellen Liste sind offline oder selbst von YouTube gesperrt („LOGIN_REQUIRED“); api.invidious.io war vom Entwicklungsrechner nicht erreichbar. Der Ausweichweg ist eingebaut (dynamische Listen, kurze Zeitlimits), bringt derzeit aber wenig. Echte Ausweichquellen kommen in Phase 3 (JioSaavn, SoundCloud, Audius über Künstler-Titel-Abgleich).
- Phase-2-Handytest (24.11.2026): YTMUSIC liefert ohne PO-Token nur ~1 MB (danach HTTP 403), ANDROID_VR/TV: LOGIN_REQUIRED, Piped/Invidious offline/403. Deshalb vorgezogen aus Phase 3: JioSaavn, SoundCloud, Audius als Wiedergabe-/Ausweichquellen (noch nicht in der Suche – das bleibt Phase 3). Jede URL wird vor dem Abspielen ab 2 MB probegelesen; Invidious/Piped kommen erst nach den Ausweichquellen. Nächster Schritt: PO-Token auf dem Gerät (BgUtils/WebView).
- JioSaavn außerhalb Indiens: signierte URLs (web.saavncdn.com) → 403; der unsignierte Pfad auf aac.saavncdn.com geht (Stand 24.11.2026, kann jederzeit wegfallen). Katalog aus DE stark eingeschränkt: Lizenzsperre nach Land – selbst die Künstlerseite von Ed Sheeran liefert aus DE nur 3 Titel (Bollywood/Remixe). Hilft praktisch nur bei indischer Musik.
- PO-Token (eingebaut 24.11.2026): unsichtbare WebView `src/components/PoTokenWebView.tsx` (Ursprung youtube.com) + `src/providers/youtube/poToken.ts` (damals BgUtils-v4-Ablauf mit att/get-Challenge; seit 02.12.2026 wie NewPipe, siehe Architektur). Der Token (an die Video-ID gebunden) muss in die YTMUSIC-Player-Anfrage (`serviceIntegrityDimensions.poToken`) UND als `&pot=` an die URL – nur `&pot=` ergibt weiter 403 (am Rechner mit BgUtils 4.0.3 geprüft 25.11.2026; an visitorData gebunden: 403). Client ohne androidSdkVersion (YoutubeExplode PR #371): ebenfalls 403 ab ~1 MB. Die Sperre setzt je Video zwischen ~1 und ~1,1 MB ein, deshalb Probelesen ab 2 MB. Ohne Token wird YTMUSIC gar nicht erst versucht. Die WebView lebt im RootLayout (seit v8.5 stoppt die Wiedergabe beim Wegwischen der App ohnehin). Handytest 25.11.2026: Token aus der WebView mit Standard-UA wird abgelehnt (am Rechner gegengeprüft: Handy-Token 403, Rechner-Token 206 für dasselbe Video) → WebView-UA wie NewPipe auf Desktop-Chrome gesetzt (Wirkung noch ungetestet). react-native-webview 14.0.1: Typen fehlerhaft (`WebView<P = undefined>` → props never), daher `WebView<object>`.
- **PO-Token per WebView: Pause aufgehoben (Nutzer, 02.12.2026); an NewPipe angeglichen (02.12.2026).** Vorher: Challenge über youtubei.js `att/get`, Interpreter teils per Script-URL in der WebView geladen, GenerateIT per fetch aus der WebView. Am Rechner (jsdom, gleicher HTML-Code) liefert der neue Ablauf für `ukVkkP4r1XA` 206/206/206 (Anfang/1 MB/2,5 MB), Token 116 Zeichen. **Auf dem Handy noch ungetestet** (Diagnose → `yt-direct:YTMUSIC`). Verbleibende Unterschiede zu NewPipe: (1) `blockNetworkLoads` und Safe Browsing pro WebView bietet react-native-webview nicht – die Seite lädt selbst nichts, Safe Browsing ist app-weit aus; (2) NewPipe bindet den Token für die Stream-URL an visitorData (Player-Anfrage: an die Video-ID), wir beide an die Video-ID (am Rechner 206, mit visitorData-Bindung 25.11.: 403); (3) NewPipe holt visitorData vom WEB-Client, wir erzeugen die Sitzung lokal (`generate_session_locally`). Falls das Handy weiter 403 bekommt: Entscheidung Nutzer, kein weiteres Probieren auf Verdacht. Vorher (25.11.): Handy-Token → 206 / 403 / 403, Rechner-Token → 206 / 206 / 206; am Rechner ohne Einfluss: Sitzung lokal/Server, User-Agent beim Stream-Abruf, itag 140/251, WebView-UA in jsdom. Vorübergehende Diagnose: Bei einem YTMUSIC-Fehlschlag stehen Video-ID, itag und der ganze PO-Token im Fehlerprotokoll (`src/providers/youtube/streams.ts`). Entfernen, sobald der YouTube-Weg feststeht.
- YouTube über eigenen Server (Überlegung Nutzer, 25.11.2026): Raspberry Pi mit yt-dlp + bgutil-ytdlp-pot-provider. Widerspricht der Grundregel „Kein eigener Server“. Vor dem Umbau mit dem Nutzer klären: Erreichbarkeit von unterwegs, Ausfallverhalten (Ausweichquellen), Anbindung an den StreamResolver.
- SoundCloud: nur mit offiziellen Schlüsseln (SOUNDCLOUD_CLIENT_ID/-SECRET, App-Registrierung laut Doku nur mit Artist Pro). Ohne Schlüssel ungetestet; ob die Stream-URLs den OAuth-Header brauchen (bei HLS-Segmenten nicht möglich), ist laut Doku offen. Token nur im Speicher (Limit 50/12 h je App).
- Vollbild-Player: Download-Schalter (Phase 5), Liedtexte (Phase 7) und Autoplay-Schalter (Phase 7) fehlen noch bewusst.
- **Wiedergabe-Cache (Master-Prompt v8.4) geht mit @rntp/player nicht sauber** (geprüft 02.12.2026, v5.13): Der Player bietet nur `cache.maxSizeBytes`; der Media3-`CacheDataSource` nutzt den Standard-Schlüssel (= URL), ein eigener Schlüssel (`customCacheKey`) lässt sich weder über `MediaItem` noch über die Konfiguration setzen. YouTube-URLs ändern sich bei jedem Abruf → jeder Abruf wäre ein neuer Eintrag. Cache bleibt aus. Vorschlag: In Phase 5 ein „Hör-Cache“ über den DownloadService – fertig gehörte Songs werden als Datei abgelegt (Schlüssel = Song-ID, LRU bis „Cache-Größe“), der StreamResolver findet sie über Schritt 1 (lokale Datei). Alternative: @rntp/player per patch-package um `setCustomCacheKey(mediaId)` erweitern (Eingriff in fremden, lizenzierten Code). Entscheidung Nutzer.
- Client-Typen IOS und WEB_EMBEDDED sind auf dem Handy ungetestet (Diagnose „Quellen testen“ zeigt das Ergebnis je Client).
- YouTube-Music-Diskografie (03.12.2026 am Rechner geprüft): Die Folgeseiten des Alben-/Singles-Rasters (ab 100 Einträgen, `gridContinuation`) liefert YouTube derzeit meist leer (`sectionListContinuation` mit leerer ItemSection), auch mit neuer Sitzung und mit ctoken in der URL; nur vereinzelt klappt es. Die Liste zeigt dann „Die Quelle hat nur die ersten N geliefert“ statt Vollständigkeit vorzutäuschen; „Alle Songs“ enthält entsprechend nur Titel aus diesen Releases. Sortieren lässt sich die Diskografie nur clientseitig über Formular-Zustände (kein Browse-Abruf) – nicht eingebaut. Betrifft nur sehr große Diskografien (z. B. Ed Sheeran: 121 Singles).
- **Bandcamp und Mixcloud nicht eingebaut** (05.12.2026): Bandcamp hat keine öffentliche API, Mixcloud liefert über die offizielle API nur Metadaten (Abspielen nur im eigenen Widget). Streams gingen nur über Auslesen der Webseiten – nicht sauber, daher weggelassen und in „Über HomeBeat“ nicht mehr aufgeführt. Ersatz für DJ-Sets: hearthis.at.
- Jamendo und Podcast Index ohne Schlüssel ungetestet (nur Fehlerantwort ohne Schlüssel geprüft). Nach dem Eintragen einmal „Quellen testen“.
- Filter „DJ-Sets & Live“ zeigt nur DJ-Sets (`mix`, derzeit hearthis.at). Konzertmitschnitte aus dem Internet Archive sind Alben mit mehreren Dateien und stehen unter „Alben“.
- YouTube-Music-Playlists aus der Suche: nur die erste Seite (~100 Titel) wird abgespielt.
- Fern-Konfiguration: `REMOTE_CONFIG_URL` ist noch leer, bis der Nutzer das öffentliche Repository angelegt hat (05.12.2026). Bis dahin gelten die eingebauten Werte.
- EAS Update auf dem Handy ungetestet: braucht neuen Development Build und neue Preview-APK (0.2.0). Updates erreichen nur Apps mit derselben `version` (Richtlinie `appVersion`).
- Benachrichtigungs-Symbol: Standard-Symbol von @rntp/player; eigenes Symbol (Config-Plugin mit Drawable) in Phase 9.
