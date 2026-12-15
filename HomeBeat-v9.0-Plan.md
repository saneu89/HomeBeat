# HomeBeat – Plan v9.0 (Stand: 15.12.2026)

Ergänzt den Master-Prompt `claude/HomeBeat-Master-Prompt.md` (v8.10). Umsetzung in vier Paketen plus Fehlerbehebungen (F), damit jedes einzeln getestet und verteilt werden kann. Jedes Paket hat unten einen fertigen Block zum Einfügen in Claude Code.

| Paket | Inhalt | Verteilung |
|---|---|---|
| F | Fehler aus dem Test vom 14.12.: lokale Songs als Top-Treffer, Akzentfarbe wirkt nur teilweise | per `eas update`, **vor** allen anderen Punkten |
| A | CSV-Playlistname, letzte 20 Suchen, Einstellungen neu gegliedert (Updates, Diagnose, Über HomeBeat, Copyright), Pop-up „Was ist neu“ | per `eas update` |
| B | Lieblingskünstler in der Bibliothek, neue Startseite | per `eas update` |
| C | Liedtexte im Player, Geräte-Button (Bluetooth/Chromecast) | Liedtexte per Update, Chromecast braucht neue APK |
| D | Aussehen der App: Farbthemen, große Farbpalette, freie Farbwahl, AMOLED-Schwarz, eigenes Hintergrundbild, Player-Stile, Schrift, Tab-Leiste u. v. m. | überwiegend per Update; Material You, App-Symbol und ggf. Bildauswahl brauchen eine neue APK |

---

## Fehlerbehebungen F (aus dem Test vom 14.12.) – zuerst erledigen

**F1 Lokale Songs werden Top-Treffer (Fehler)**
- Regel bleibt unverändert (siehe Master-Prompt v8.6): **Suche nach einem Künstler → der Künstler ist Top-Treffer. Suche nach einem Song → der gesuchte Song in der offiziellen Fassung ist Top-Treffer.** Lokale Dateien dürfen daran nichts ändern.
- Vermutete Ursache (im Code prüfen): Die Quelle „Auf diesem Handy“ steht in `PROVIDERS` an erster Stelle und antwortet sofort. Beim ersten Zwischenstand gibt es nur lokale Treffer, einer davon wird Top-Treffer und bleibt wegen `pinnedTopId` („angezeigter Top-Treffer wird nicht mehr verdrängt“) dauerhaft oben.
- Lösung:
  - Einen Top-Treffer erst festhalten, wenn die Hauptquelle (YouTube Music) geantwortet hat oder ihr Zeitlimit abgelaufen ist. Bis dahin keine Top-Treffer-Karte bzw. eine Lade-Karte zeigen.
  - Lokale Dateien nehmen an der normalen Rangfolge teil und werden mit dem gleichen Song aus anderen Quellen zusammengefasst (Abspielen dann bevorzugt lokal, Kürzel `LOKAL`). Ein lokaler Song wird nur Top-Treffer, wenn er nach denselben Regeln der beste Treffer ist – nie bei einer Künstlersuche.
  - Rein lokale Treffer, die nicht zur Suche passen, erscheinen weiter unten bzw. im Bereich „Auf diesem Handy“ der Ergebnisse.
- Tests: „ed sheeran“ mit lokalen Ed-Sheeran-Dateien → Künstler ist Top-Treffer; „perfect“ mit einer lokalen Datei „Perfect“ → offizieller Song oben, lokal zusammengefasst; Suche, bei der die lokale Quelle zuerst antwortet → Top-Treffer wechselt nicht auf den lokalen Song.

**F2 Akzentfarbe wirkt nur teilweise (Fehler)**
- Vermutete Ursache: Die Farbe wird beim App-Start einmal in `colors` geschrieben (`applyAccent.ts`), viele Bildschirme haben ihre Farben aber schon vorher in festen `StyleSheet`s übernommen. Dadurch ändern sich manche Stellen sofort, andere erst nach Neustart oder gar nicht.
- Lösung: die Grundlage aus Paket D jetzt schon bauen – `theme.ts` als **Theme-Kontext** (Hook `useTheme()`), alle Bildschirme und Bausteine lesen Farben daraus, Stile abhängig vom Theme erzeugen. Danach wirkt jede Farbänderung sofort und überall, ohne Neustart.
- Prüfen, dass keine Farbe mehr fest im Code steht (Suche nach `#…`/`rgba(` außerhalb von `theme.ts`), auch nicht in Benachrichtigung, Tab-Leiste, Statusleiste und Ladeanzeigen.
- Test: Akzentfarbe wechseln → Tab-Leiste, Buttons, Schalter, Fortschrittsbalken, Mini- und Vollbild-Player, Herz und Download-Symbol ändern sich sofort.

---

## Paket A – Verbesserungen und Einstellungen

**A1 Playlistname beim CSV-Import**
- Name der neuen Playlist = Dateiname ohne Endung. Unterstriche und Bindestriche zwischen Wörtern werden zu Leerzeichen, doppelte Leerzeichen entfernt (z. B. `Meine_Roadtrip_Songs.csv` → „Meine Roadtrip Songs“).
- Steht in der Datei selbst ein Playlistname (manche Exporte haben eine Spalte „Playlist Name“), hat dieser Vorrang.
- Im Import-Dialog ist der Name vorausgefüllt und vor dem Speichern änderbar. Gibt es den Namen schon, wird „(2)“ angehängt.
- Beim Spotify-Datenexport (JSON) wird wie bisher der Name aus der Datei übernommen; prüfen, dass das wirklich klappt.

**A2 Letzte Suchen**
- Die letzten **20** Suchanfragen werden gespeichert (SQLite), neueste oben. Kommt eine 21. hinzu, fällt die älteste weg. Wird ein Begriff erneut gesucht, rückt er nach oben statt doppelt zu erscheinen (Vergleich ohne Groß-/Kleinschreibung).
- Einzeln löschbar (×) und „Alle löschen“. In der privaten Sitzung wird nichts gespeichert.

**A3 Pop-up „Was ist neu“ nach einem Update**
- Die Änderungen stehen **im App-Code** in `src/config/changelog.ts` (Liste: Version bzw. Datum, Überschrift, Punkte in einfacher Sprache). Bei jeder Änderung, die an die Tester geht, trägt Claude Code dort neue Punkte ein. So kommt die Liste automatisch mit demselben Update auf die Handys – auf GitHub muss nichts eingetragen werden.
- **Stil der Einträge: kurz, prägnant, einfach.** Alle Änderungen, die Nutzer sehen oder merken, werden aufgeführt – keine Obergrenze. Jede Änderung in einer kurzen Zeile (ca. 8 Wörter) einfach erklärt, Alltagssprache ohne Fachbegriffe (kein „Cache“, „API“, „Stream“, „Provider“). Nur was Nutzer sehen oder merken, keine internen Umbauten. Gruppiert mit einem Wort davor: **Neu**, **Besser**, **Behoben**. Beispiel: „Neu: Songs und Playlists offline speichern“ · „Besser: Radiosender alphabetisch sortiert“ · „Behoben: Favoriten lassen sich wieder öffnen“.
- Nach dem ersten Start mit neuen Einträgen erscheint einmalig ein Fenster „Was ist neu in HomeBeat“ mit den Punkten seit der zuletzt gesehenen Fassung, Knopf „Alles klar“. Gesehen-Stand in SQLite.
- Alle Einträge sind jederzeit unter Einstellungen → Updates → „Änderungsverlauf“ nachlesbar.
- Optional: kurze Mitteilungen ohne Update (z. B. „YouTube hakt gerade, Fix kommt“) über ein Feld `news` in der Fern-Konfiguration, einmalig angezeigt.

**A4 Einstellungen neu gegliedert**
Startseite der Einstellungen = Liste von Bereichen, jeder öffnet eine eigene Seite:
1. **Wiedergabe & Sound** – Streaming- und Download-Qualität, Datensparmodus, Überblenden, Lückenlos, Lautstärke angleichen, Equalizer, Mono, Autoplay, Sleep-Timer, anstößige Inhalte, „Gleichzeitig mit anderen Apps abspielen“ (siehe A6).
2. **Darstellung** – zunächst nur die Akzentfarbe; der vollständige Umfang kommt mit Paket D (siehe dort).
3. **Downloads & Speicher** – alle Download-Einstellungen, Cache, Speicheranzeige, Offline-Modus.
4. **Bibliothek** – Playlist importieren (Spotify, CSV), Bibliothek sichern, wiederherstellen, Lieblingskünstler importieren (siehe B1).
5. **Lokale Musik** – wie bisher.
6. **Privatsphäre** – Private Sitzung, Verlauf, letzte Suchen und Empfehlungen löschen.
7. **Auto & Geräte** – Android Auto, Bluetooth-Fortsetzen, Lautsprecher & TV.
8. **Updates** – installierte Version, aktives Update (ID, Datum, Kanal), Stand der Fern-Konfiguration, Knopf „Jetzt nach Updates suchen“, Hinweis auf neue APK falls vorhanden, „Änderungsverlauf“.
9. **Diagnose** – Quellen testen, letzte Abspielfehler, Bericht teilen.
10. **Über HomeBeat** – siehe A5.

Ganz unten auf der Einstellungs-Startseite eine kleine graue Fußzeile: „HomeBeat {Version} · © 2026 Sascha Neumann“.

**A5 Über HomeBeat**
- Logo, Name, Version, Build-Datum.
- „Entwickelt von Sascha Neumann“ (Name in `src/config/about.ts`).
- Hinweise: private App für Familie und Freunde; keine Weitergabe, kein Verkauf, keine Veröffentlichung in App-Stores; ohne Gewähr. Alle Musikinhalte gehören den jeweiligen Rechteinhabern und kommen von öffentlich zugänglichen Quellen.
- Datenschutz in einfachen Worten: keine Konten, kein Tracking, keine Werbung, alle Daten bleiben auf dem Handy; die App fragt Musikquellen direkt ab.
- Liste der Musikquellen (alle aktiv).
- „Open-Source-Lizenzen“: Liste der verwendeten Bibliotheken mit Lizenz (automatisch erzeugt, z. B. per Skript beim Build).
- „Feedback senden“: öffnet das Teilen-Menü mit vorausgefülltem Text (Version, Gerät, Android-Version) und optional dem Diagnose-Bericht.

**A6 Gleichzeitig mit anderen Apps abspielen**
- Neue Einstellung unter Wiedergabe & Sound: „Weiterspielen, wenn andere Apps Ton abspielen“ (Standard: aus). Erklärung darunter: „Zum Beispiel beim Schauen von TikTok oder Instagram. Stell dort den Ton aus, sonst laufen beide gleichzeitig.“
- Aus: Verhalten wie bisher (Android pausiert HomeBeat, wenn eine andere App Ton abspielt, und setzt danach fort).
- An: HomeBeat ignoriert diese Unterbrechungen und spielt weiter. Anrufe pausieren die Musik trotzdem immer.
- Umsetzung über die Einstellung des Players für den Audio-Fokus bzw. Unterbrechungen (in der Doku von `@rntp/player` prüfen). Wenn die Einstellung nur beim Start des Players greift, Hinweis „Wirkt nach dem nächsten Start der Wiedergabe“ bzw. den Player sauber neu einrichten.

---

## Paket B – Lieblingskünstler und Startseite

**B1 Lieblingskünstler**
- Neue Tabelle in SQLite (Künstler-ID je Quelle, Name, Bild, hinzugefügt am). Teil der Sicherung.
- **Künstlerseite**: Zwischen „Abspielen“ und „Zufallswiedergabe“ ein Button „Folgen“ (Person mit +). Gedrückt wird er zu „Folge ich“ (gefüllt, Akzentfarbe). Erneutes Tippen entfolgt; kurze Meldung unten mit „Rückgängig“.
- Auch im Lang-Drück-Menü eines Künstlers in Suche und Vorschlägen: „Folgen“ / „Nicht mehr folgen“.
- **Bibliothek**: neue Kachel bzw. neuer Reiter „Lieblingskünstler“ (rundes Bild, Name). Antippen öffnet die Künstlerseite. Sortieren: A–Z, Z–A, zuletzt hinzugefügt. Suchfeld bei mehr als 20 Künstlern. Leerzustand: „Noch keine Lieblingskünstler – tippe auf ‚Folgen‘ auf einer Künstlerseite“.
- Optional: Beim Spotify-Import gefolgte Künstler aus `YourLibrary.json` als Lieblingskünstler übernehmen (Auswahl im Import-Dialog).

**B2 Startseite**
Oben eine Begrüßung nach Tageszeit („Guten Morgen“, „Guten Abend“). Darunter Bereiche, jeweils mit Überschrift, „Alle anzeigen“ rechts und einer waagerecht wischbaren Reihe (ca. 10 Einträge). „Alle anzeigen“ öffnet eine Listenseite mit allen Einträgen. Bereiche ohne Inhalt werden ausgeblendet, nicht leer angezeigt. Ziehen nach unten aktualisiert.

1. **Kürzlich gehört** – zuletzt gehörte Songs, Alben, Künstler, Playlists und Sender (aus dem Verlauf, Doppelte zusammengefasst, neueste zuerst). Antippen öffnet die Detailseite bzw. spielt den Song.
2. **Neues deiner Lieblingskünstler** – Veröffentlichungen der letzten ca. 8 Wochen von den Lieblingskünstlern (B1), neueste zuerst, mit Datum und „Album“/„Single“.
3. **Neuerscheinungen für dich** – neue Alben und Singles der letzten ca. 4 Wochen, gewichtet nach den meistgehörten Künstlern und Genres (aus Verlauf, Favoriten, Playlists), ergänzt um ähnliche Künstler. Kennzeichnung „Weil du X hörst“.
4. **In Kürze verfügbar** – angekündigte Veröffentlichungen mit Datum in der Zukunft von Lieblings- und meistgehörten Künstlern, mit Erscheinungsdatum und Countdown („in 5 Tagen“). Quelle: MusicBrainz (Veröffentlichungen mit Datum in der Zukunft), ergänzend Deezer, wo verfügbar. Ehrlich bleiben: Solche Daten sind lückenhaft; findet sich nichts, wird der Bereich ausgeblendet. Auf Wunsch eine Erinnerung zum Erscheinungstag (Benachrichtigung, nur wenn ohne neue native Bibliothek machbar, sonst als offener Punkt).
5. **Für dich empfohlen** – wie bisher (RecommendationService), dazu 2–4 automatische Mixe („Mix: Rock“, „Mix: Lieblingskünstler“) aus den Hörgewohnheiten.
6. **Wiederentdecken** – Songs, die früher oft gehört wurden, aber seit über 2 Monaten nicht mehr.
7. **Deine Lieblingssender** – Reihe der Lieblingssender zum direkten Abspielen.
8. **Weiterhören** – angefangene Podcast-Folgen und Hörbücher mit Fortschrittsbalken.

**Umzug aus der Suche:** Die Entdecken-Kacheln „Neuerscheinungen“ und „Neu von deinen Künstlern“ werden aus dem Such-Tab entfernt (Eintrag in `src/config/discover.ts` löschen) – Neuerscheinungen gibt es nur noch auf der Startseite. In der Suche bleiben Charts, Genres und die übrigen Kacheln.

Neuerscheinungen und „In Kürze“ werden zwischengespeichert (ca. 12 Stunden) und im Hintergrund erneuert, damit die Startseite sofort erscheint. Reihenfolge und Sichtbarkeit der Bereiche unter Einstellungen → Darstellung.

---

## Paket C – Liedtexte und Geräte

**C1 Liedtexte im Player**
- Im Vollbild-Player unter den Bedienelementen eine Kachel „Liedtext“ (wie bei Spotify): zeigt die aktuelle und die nächsten Zeilen, läuft synchron mit (aktive Zeile hervorgehoben, automatisches Mitscrollen).
- Antippen vergrößert auf Vollbild: großer Text, mitlaufend, Antippen einer Zeile springt an die Stelle. Wischen nach unten schließt.
- Quelle LRCLIB (zeitgesteuert), sonst nicht zeitgesteuerter Text mit Hinweis; gibt es keinen, wird die Kachel ausgeblendet. Liedtexte werden zwischengespeichert und mit Downloads gespeichert.
- Einstellung unter Darstellung: „Im Player anzeigen: Cover / Liedtext“. Bei „Liedtext“ ersetzt der mitlaufende Text das große Cover.

**C2 Geräte-Button im Player**
- Button (Lautsprecher-/Cast-Symbol) im Vollbild-Player und im Mini-Player. Öffnet ein Auswahlfenster „Wiedergabe auf“:
  - **Dieses Handy** und verbundene **Bluetooth-Geräte**: Umschalten über die Android-Ausgabeauswahl (System-Fenster für die Medienausgabe ab Android 11); auf älteren Geräten Hinweis auf die Bluetooth-Einstellungen.
  - **Chromecast-Lautsprecher und Fernseher im WLAN** (Google Cast): gefundene Geräte auflisten, verbinden, Wiedergabe samt Warteschlange übergeben, Steuerung bleibt in HomeBeat. Hinweis, dass Handy und Gerät im selben WLAN sein müssen.
- Google Cast braucht eine native Bibliothek (`react-native-google-cast` o. Ä.) und damit **eine neue APK**. Vorher prüfen, ob die Android-Ausgabeauswahl ohne neue native Bibliothek erreichbar ist; wenn ja, diesen Teil schon per Update ausliefern.
- Ehrlich bleiben: Geräte, die weder Bluetooth noch Google Cast können (z. B. reine AirPlay- oder Sonos-Lautsprecher), werden nicht angezeigt.

---

## Paket D – Aussehen der App

Alle Einstellungen unter Einstellungen → **Darstellung**, sofort wirksam, mit **Live-Vorschau** oben auf der Seite (Mini-Ausschnitt mit Kachel, Liste und Player) und Knopf „Auf Standard zurücksetzen“. Alle Werte in SQLite und in der Sicherung, damit das Design auf einem neuen Handy gleich wieder da ist. Alle Farben, Radien und Schriften laufen weiterhin über `theme.ts`, das dafür dynamisch wird (Theme-Kontext statt fester Werte).

**D1 Farben und Themen**
- **Fertige Farbthemen** mit einem Tipp: Klassisch (Rot, Standard), Ozean, Wald, Neon, Sonnenuntergang, Retro – je Akzent- und passende Hintergrundtöne.
- **Große Farbpalette**: mindestens 24 Akzentfarben in Reihen nach Farbton.
- **Freie Farbwahl** über ein Farbrad mit Helligkeitsregler und Eingabe als Hex-Wert. Die App prüft den Kontrast (siehe unten) und warnt mit Vorschlag, statt still etwas Unlesbares zu übernehmen.
- **Eigene Farben für alles Wichtige** (je mit Palette, Farbrad und Hex-Eingabe):
  - **Akzentfarbe** (Buttons, Schalter, aktive Elemente)
  - **Hintergrundfarbe** der App
  - **Kartenfarbe** (Kacheln, Listen, Mini-Player) – standardmäßig automatisch passend zum Hintergrund, auf Wunsch eigene Farbe
  - **Schriftfarbe** (Haupttext) und **Nebentextfarbe** (Künstler, Dauer, Hinweise) – standardmäßig automatisch passend zum Hintergrund
  - Jede Farbe einzeln auf „Automatisch“ zurücksetzbar. Die Kontrastprüfung gilt für jede Kombination: Ist Schrift auf Hintergrund oder Karte zu schwer lesbar (unter WCAG 4,5 : 1), erscheint ein Warnhinweis mit Vorschlag „Lesbare Farbe übernehmen“ – nie stillschweigend unlesbar.
- **Modus**: Dunkel (Standard), Hell, Wie das Handy, Automatisch nach Uhrzeit (dunkel ab einstellbarer Uhrzeit, Standard 20–7 Uhr).
- **Echtes Schwarz (AMOLED)**: Schalter, macht den Hintergrund tiefschwarz. Text darunter für den Nutzer: „Schont den Akku bei Handys mit OLED-Display, weil schwarze Bildpunkte ganz ausgeschaltet sind.“
- **Farben vom Handy übernehmen (Material You, ab Android 12)**: Akzent und Töne aus dem Hintergrundbild des Handys. ⚠ Braucht eine native Bibliothek und damit eine neue APK – zusammen mit den anderen ⚠-Punkten in einer APK bündeln. Bis dahin nicht anzeigen.

**D2 Eigenes Hintergrundbild**
- Bild aus der Galerie wählen, zuschneiden bzw. Ausschnitt verschieben, als Kopie im App-Speicher ablegen (Original bleibt unberührt).
- Regler **Unschärfe** (0–100 %) und **Abdunkeln** (0–80 %), damit Text immer lesbar bleibt; Standard: leicht unscharf und abgedunkelt.
- Auswahl, wo es erscheint: überall, nur Startseite, nur Player.
- Knopf „Bild entfernen“. Das Bild gehört zur Sicherung nur, wenn es klein genug ist; sonst Hinweis, dass es auf dem neuen Handy neu gewählt werden muss.
- Prüfen, ob die vorhandene Dateiauswahl (wie beim Playlist-Import) auch Bilder auswählen kann. Falls dafür eine neue native Bibliothek nötig ist (z. B. `expo-image-picker`), ⚠ in die gebündelte APK aufnehmen und es mir sagen.

**D3 Player**
- **Player-Stil**: Großes Cover (Standard), Rundes Cover, Schallplatte (Cover als sich drehende Platte, dreht nur während der Wiedergabe, flüssig über `react-native-reanimated`).
- **Hintergrund im Player**: Einfarbig, Farbe aus dem Cover (Verlauf aus der Hauptfarbe des Covers), Verschwommenes Cover (wie Apple Music), Eigenes Bild (D2).
- **Liedtext**: Schriftgröße (klein, normal, groß, sehr groß) und Ausrichtung (links, mittig).

**D4 Bedienung und Aufbau**
- **Start-Tab**: mit welcher Seite die App öffnet (Start, Suche, Radio, Bibliothek, Zuletzt geöffnet).
- **Tab-Leiste**: Beschriftung ein/aus (nur Symbole).
- **Cover-Ecken**: eckig, abgerundet (Standard), rund – gilt für Cover in Listen, Kacheln und Player (außer Stil „Schallplatte“).
- **Schriftart**: mindestens 4 Schriftarten zur Auswahl (z. B. Standard, eine rundere, eine schmalere, eine kräftige), als mitgelieferte Schriftdateien über `expo-font`, mit Vorschau des Namens in der jeweiligen Schrift. Gilt für die ganze App einschließlich Player und Liedtext.
- **Schriftgröße**: normal, groß, sehr groß (zusätzlich zur Systemeinstellung des Handys).
- **Kompakte Listen**: kleinere Zeilen, mehr Songs auf einen Blick.
- **Kacheln** groß/klein.
- **Animationen reduzieren**: weniger Bewegung (Schallplatte dreht nicht, keine Übergangsanimationen); folgt standardmäßig der Android-Einstellung „Animationen entfernen“.
- **Startseite**: Bereiche ein-/ausblenden und Reihenfolge per Ziehen (siehe B2).
- **Player-Anzeige**: Cover oder Liedtext (siehe C1).

**D5 App-Symbol**
- Auswahl eines anderen App-Symbols auf dem Startbildschirm des Handys: Standard, Dunkel, Bunt (aus dem vorhandenen Logo abgeleitet). ⚠ Braucht native Einstellungen (Activity-Aliase per Config-Plugin) und damit eine neue APK – in die gebündelte APK aufnehmen. Hinweis an den Nutzer, dass das Symbol nach dem Wechsel kurz verschwinden kann.

**Reihenfolge**: Zuerst alles ohne ⚠ per Update ausliefern. Die ⚠-Punkte (Material You, App-Symbol, ggf. Bildauswahl) zusammen mit Chromecast (Paket C) in **einer** neuen APK bündeln.

---

## Nachtrag v9.0 – Fehlerbehebungen F (zuerst)

> Bitte behebe die Fehler F1 und F2 aus HomeBeat-v9.0-Plan.md (Abschnitt „Fehlerbehebungen F“), ohne Funktionierendes kaputt zu machen:
>
> 1. **F1 Top-Treffer**: Lokale Songs dürfen den Top-Treffer nicht übernehmen. Künstlersuche → Künstler oben, Songsuche → gesuchter Song in offizieller Fassung oben. Prüfe die vermutete Ursache (lokale Quelle antwortet zuerst, `pinnedTopId` hält ihren Treffer fest). Top-Treffer erst festhalten, wenn YouTube Music geantwortet hat oder das Zeitlimit abgelaufen ist; lokale Dateien normal einordnen und mit gleichen Songs anderer Quellen zusammenfassen (lokal abspielen). Tests wie im Plan beschrieben.
> 2. **F2 Akzentfarbe**: `theme.ts` als Theme-Kontext mit `useTheme()` umbauen, alle Bildschirme und Bausteine darauf umstellen, keine festen Farben mehr außerhalb von `theme.ts`. Eine Farbänderung muss sofort überall wirken, ohne Neustart. Das ist gleichzeitig die Grundlage für Paket D.
> 3. Neue Punkte in `changelog.ts` („Behoben: …“), `CLAUDE.md` ergänzen, Tests, `npx tsc --noEmit`, committen. Sag mir, ob das per `eas update` an die Tester gehen kann.

## Nachtrag v9.0 – Paket A (zum Einfügen in Claude Code)

> Bitte setze Paket A aus dem Plan v9.0 um, ohne Funktionierendes kaputt zu machen:
>
> 1. **CSV-Import**: Playlistname = Dateiname ohne Endung, Unterstriche/Bindestriche zu Leerzeichen; ein Playlistname in der Datei hat Vorrang; Name im Import-Dialog vorausgefüllt und änderbar, bei Doppelung „(2)“. Prüfen, dass beim Spotify-JSON-Export der Name ankommt.
> 2. **Letzte Suchen**: die letzten 20 speichern, neueste oben, älteste fällt weg, erneut gesuchte rücken nach oben (ohne Groß-/Kleinschreibung), einzeln und komplett löschbar, nichts in der privaten Sitzung.
> 3. **„Was ist neu“**: Änderungen in `src/config/changelog.ts` pflegen (Version/Datum, Überschrift, alle für Nutzer sichtbaren Änderungen, ohne Obergrenze, jede kurz und einfach in einer Zeile mit ca. 8 Wörtern, ohne Fachbegriffe, nur für Nutzer Sichtbares, jeweils mit „Neu:“, „Besser:“ oder „Behoben:“ davor) und ab jetzt bei jeder Änderung für die Tester neue Einträge ergänzen. Nach einem Update einmalig ein Fenster mit allen neuen Punkten seit dem zuletzt gesehenen Stand. Unter Einstellungen → Updates ein „Änderungsverlauf“. Optional ein Feld `news` in der Fern-Konfiguration für kurze Mitteilungen ohne Update.
> 4. **Einstellungen neu gliedern** in eigene Seiten: Wiedergabe & Sound, Darstellung, Downloads & Speicher, Bibliothek (Import, Sichern, Wiederherstellen), Lokale Musik, Privatsphäre, Auto & Geräte, Updates (Version, Update-ID/-Datum, Kanal, Fern-Konfiguration, „Jetzt nach Updates suchen“, Änderungsverlauf), Diagnose (Quellen testen, Fehlerprotokoll, Bericht teilen), Über HomeBeat. Ganz unten eine graue Fußzeile „HomeBeat {Version} · © 2026 Sascha Neumann“. Unter Darstellung zunächst nur die Akzentfarbe – der volle Umfang kommt mit Paket D.
> 5. **Über HomeBeat**: Logo, Version, Build-Datum, „Entwickelt von Sascha Neumann“ (in `src/config/about.ts`), Hinweise (private App, keine Weitergabe/kein Verkauf/keine Store-Veröffentlichung, ohne Gewähr, Inhalte gehören den Rechteinhabern), Datenschutz in einfachen Worten (keine Konten, kein Tracking, alles lokal), Quellenliste, Open-Source-Lizenzen (automatisch erzeugt), „Feedback senden“ über das Teilen-Menü mit Version, Gerät und optional Diagnose-Bericht.
> 6. **Gleichzeitig mit anderen Apps** (A6): Einstellung unter Wiedergabe & Sound „Weiterspielen, wenn andere Apps Ton abspielen“ (Standard aus) mit Erklärung (z. B. TikTok, dort Ton ausstellen); an = Unterbrechungen durch andere Apps ignorieren, Anrufe pausieren trotzdem. Über die Audio-Fokus-/Unterbrechungs-Einstellung von `@rntp/player`.
> 7. `CLAUDE.md` ergänzen, Tests (CSV-Name, 20er-Grenze der Suchen, Changelog-Anzeige nur einmal), `npx tsc --noEmit`, committen. Sag mir, ob das per `eas update` an die Tester gehen kann.

## Nachtrag v9.0 – Paket B

> Bitte setze Paket B aus dem Plan v9.0 um, ohne Funktionierendes kaputt zu machen:
>
> 1. **Lieblingskünstler**: SQLite-Tabelle (ID je Quelle, Name, Bild, Datum), Teil der Sicherung. Auf der Künstlerseite zwischen „Abspielen“ und „Zufallswiedergabe“ ein Button „Folgen“ ↔ „Folge ich“ mit Rückgängig-Meldung; auch im Lang-Drück-Menü von Künstlern. In der Bibliothek ein Bereich „Lieblingskünstler“ mit rundem Bild und Name, Antippen öffnet die Künstlerseite, Sortierung A–Z / Z–A / zuletzt hinzugefügt, Suchfeld ab 20 Einträgen, Leerzustand. Optional gefolgte Künstler aus dem Spotify-Export übernehmen.
> 2. **Startseite**: Begrüßung nach Tageszeit, darunter Bereiche mit Überschrift, „Alle anzeigen“ und waagerecht wischbarer Reihe (ca. 10 Einträge): Kürzlich gehört; Neues deiner Lieblingskünstler (ca. 8 Wochen); Neuerscheinungen für dich (ca. 4 Wochen, gewichtet nach meistgehörten Künstlern/Genres, mit „Weil du X hörst“); In Kürze verfügbar (angekündigte Veröffentlichungen über MusicBrainz, ergänzend Deezer, mit Datum und Countdown – ausblenden, wenn nichts gefunden); Für dich empfohlen mit 2–4 automatischen Mixen; Wiederentdecken; Deine Lieblingssender; Weiterhören (Podcasts/Hörbücher). Leere Bereiche ausblenden, Ziehen zum Aktualisieren, Zwischenspeichern (ca. 12 Std.). Reihenfolge und Sichtbarkeit unter Einstellungen → Darstellung. Die Entdecken-Kacheln „Neuerscheinungen“ und „Neu von deinen Künstlern“ aus dem Such-Tab entfernen (`src/config/discover.ts`); Neuerscheinungen gibt es nur noch auf der Startseite.
> 3. Neue Punkte in `changelog.ts`, `CLAUDE.md` ergänzen, Tests, `npx tsc --noEmit`, committen. Sag mir, welche Bereiche mit echten Daten funktionieren und welche nur lückenhaft sind, und ob es per `eas update` gehen kann.

## Nachtrag v9.0 – Paket C

> Bitte setze Paket C aus dem Plan v9.0 um, ohne Funktionierendes kaputt zu machen:
>
> 1. **Liedtexte**: Kachel im Vollbild-Player unter den Bedienelementen, synchron mitlaufend (LRCLIB), aktive Zeile hervorgehoben; Antippen vergrößert auf Vollbild, Antippen einer Zeile springt dorthin. Ohne Zeitmarken einfacher Text mit Hinweis, ohne Text Kachel ausblenden. Einstellung unter Darstellung: „Im Player anzeigen: Cover / Liedtext“.
> 2. **Geräte-Button** im Voll- und Mini-Player: Fenster „Wiedergabe auf“ mit diesem Handy, Bluetooth-Geräten (Android-Ausgabeauswahl ab Android 11, sonst Hinweis) und Chromecast-Geräten im WLAN (Google Cast: suchen, verbinden, Warteschlange übergeben, Steuerung in HomeBeat). Prüfe zuerst, welcher Teil ohne neue native Bibliothek geht, und liefere den per Update aus. Für Google Cast sag mir, dass eine neue APK nötig ist, erhöhe dann die Version und erkläre mir die Schritte (Build, Fern-Konfiguration `latestVersion`/`downloadUrl`).
> 3. Neue Punkte in `changelog.ts`, `CLAUDE.md` ergänzen, Tests, `npx tsc --noEmit`, committen.

## Nachtrag v9.0 – Paket D

> Bitte setze Paket D aus dem Plan v9.0 um (Aussehen der App), ohne Funktionierendes kaputt zu machen. Die genaue Beschreibung steht im Abschnitt „Paket D – Aussehen der App“.
>
> 1. **Grundlage**: `theme.ts` dynamisch machen (Theme-Kontext), alle Werte in SQLite und in der Sicherung, Seite Einstellungen → Darstellung mit Live-Vorschau und „Auf Standard zurücksetzen“.
> 2. **Farben (D1)**: 6 fertige Themen, Palette mit mindestens 24 Akzentfarben, eigene Farben für Akzent, Hintergrund, Karten, Schrift und Nebentext (je Palette, Farbrad, Hex, „Automatisch“), Kontrastprüfung für jede Kombination mit Warnhinweis und Vorschlag, Modus Dunkel/Hell/Wie das Handy/Nach Uhrzeit, Schalter „Echtes Schwarz (AMOLED)“ mit dem Hinweis „Schont den Akku bei Handys mit OLED-Display, weil schwarze Bildpunkte ganz ausgeschaltet sind.“
> 3. **Hintergrundbild (D2)**: aus der Galerie wählen, Ausschnitt, Regler Unschärfe und Abdunkeln, Ort (überall/Startseite/Player), entfernen. Prüfe, ob das ohne neue native Bibliothek geht.
> 4. **Player (D3)**: Stil Großes Cover/Rundes Cover/Schallplatte (dreht nur bei Wiedergabe), Hintergrund Einfarbig/Farbe aus Cover/Verschwommenes Cover/Eigenes Bild, Liedtext-Schriftgröße und -Ausrichtung.
> 5. **Bedienung (D4)**: Start-Tab, Tab-Beschriftung ein/aus, Cover-Ecken, mindestens 4 Schriftarten (Vorschau, gilt für die ganze App), Schriftgröße, kompakte Listen, Kacheln groß/klein, Animationen reduzieren (folgt der Android-Einstellung), Startseiten-Bereiche sortieren/ausblenden.
> 6. **Neue APK nötig (⚠)**: Material You (D1), App-Symbol wählen (D5) und ggf. Bildauswahl (D2) – zuerst alles andere per Update ausliefern, die ⚠-Punkte erst bauen, wenn ich sage, dass die nächste APK fällig ist (zusammen mit Chromecast aus Paket C). Sag mir dann, welche Schritte nötig sind.
> 7. Neue Punkte in `changelog.ts`, `CLAUDE.md` ergänzen, Tests (Theme-Wechsel, Kontrastprüfung, Sicherung enthält Design), `npx tsc --noEmit`, committen. Sag mir, was per `eas update` gehen kann.
