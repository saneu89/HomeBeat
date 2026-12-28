# HomeBeat – v9.2: Songerkennung per Aufnahme (Stand 28.12.2026)

Ergänzt `HomeBeat-Master-Prompt.md` (v8.10), `HomeBeat-v9.0-Plan.md` und `HomeBeat-v9.1-Feedback.md`. Wunsch eines Testers: ein Lied anhand einer kurzen Aufnahme finden, wie in der App Shazam.

**Entscheidung (Nutzer, 28.12.2026):** Erkennung über den Shazam-Dienst, indem sich HomeBeat wie die Shazam-App verhält – nach demselben Prinzip wie bei YouTube (kein offizieller Zugang, kein Konto, kein Schlüssel). Dem Nutzer ist bewusst, dass das gegen die Nutzungsbedingungen von Apple/Shazam verstößt und jederzeit ausfallen kann. Deshalb gilt: alles an einer Stelle, über die Fern-Konfiguration anpassbar und abschaltbar, HomeBeat bleibt privat und wird nicht öffentlich verteilt.

**Verteilung:** Braucht eine neue APK (Mikrofon). Kommt in die **Test-APK zusammen mit E5 (Android Auto) und E6 (DLNA)**. Gebaut wird nur auf mein Kommando, an die Nutzer geht es erst nach meinem „freigeben“.

---

## S1 Bedienung

- **Mikrofon-Knopf** rechts in der Suchleiste (links neben dem ×, wenn Text drinsteht). Nur sichtbar, wenn die Funktion in dieser App-Version vorhanden und in der Fern-Konfiguration nicht abgeschaltet ist.
- Antippen öffnet ein Vollbild „Song erkennen“: großer pulsierender Kreis in der Akzentfarbe, Text „Hört zu …“, Abbrechen-Knopf. Die Aufnahme läuft bis zu ca. 12 s; sobald ein Treffer da ist, stoppt sie sofort (Erkennung schon nach den ersten Sekunden versuchen, dann mit mehr Aufnahme wiederholen).
- **Treffer:** Cover, Titel, Künstler, Album, dazu Knöpfe „Abspielen“, „Zum Künstler“, „♡ Favorit“, „Zu Playlist hinzufügen“. „Abspielen“ sucht den Song in HomeBeat (zuerst über ISRC, sonst Künstler + Titel nach den normalen Regeln für den Top-Treffer) und spielt ihn über den StreamResolver.
- **Kein Treffer:** „Kein Song erkannt – näher an die Musik und nochmal versuchen“ mit Knopf „Nochmal“.
- **Dienst nicht erreichbar oder gesperrt:** „Die Songerkennung ist gerade nicht verfügbar“ – keine Fachbegriffe. Details in der Diagnose.
- **Erkannte Songs** werden in einer Liste „Erkannt“ gespeichert (SQLite, mit Datum), erreichbar über die Bibliothek (eigene Kachel) und oben im Erkennen-Bildschirm. Einzeln und komplett löschbar, Teil der Sicherung. In der privaten Sitzung wird nichts gespeichert.
- Kurzes haptisches Feedback bei Treffer.

## S2 Mikrofon und Datenschutz

- Berechtigung `RECORD_AUDIO` erst beim ersten Antippen anfragen, mit kurzer Erklärung vorher („HomeBeat hört nur zu, solange du auf ‚Song erkennen‘ tippst“). Bei Ablehnung: Hinweis mit Knopf zu den App-Einstellungen.
- Für die iPhone-Fassung `NSMicrophoneUsageDescription` mit demselben Text ergänzen.
- Die Aufnahme bleibt nur im Speicher, wird nicht als Datei behalten und nicht verschickt. An den Dienst geht **nur der daraus berechnete Fingerabdruck** (Signatur).
- Aufnahme stoppt sofort beim Verlassen des Bildschirms, bei Anruf oder wenn die App in den Hintergrund geht. Läuft gerade Musik in HomeBeat, wird sie während der Aufnahme pausiert und danach fortgesetzt.
- Unter „Über HomeBeat“ → Datenschutz ergänzen: Songerkennung nutzt den Shazam-Dienst; übertragen wird nur ein Fingerabdruck der Aufnahme, keine Tonaufnahme.

## S3 Technik

- **Alles an einer Stelle:** gesamte Logik in `src/providers/shazam/` (Aufnahme-Anbindung, Signatur, Abfrage, Umwandlung des Ergebnisses in ein `UnifiedItem`). Der Rest der App spricht nur über eine kleine Schnittstelle `recognizeSong()` damit – wie bei YouTube.
- **Aufnahme:** Die Signatur braucht in der Regel PCM 16 Bit mono mit 16 kHz. Prüfe, ob ein vorhandenes Expo-Modul (z. B. `expo-audio`) rohes PCM in dieser Form liefern kann; sonst ein kleines eigenes natives Modul im vorhandenen Ordner `modules/` (Kotlin, `AudioRecord`). Neue native Teile → Version erhöhen (0.7.0), neue APK.
- **Signatur:** Nach dem öffentlich dokumentierten, nachgebauten Shazam-Verfahren berechnen (Spektrum per FFT, markante Frequenzspitzen, kodiert im erwarteten Format). Rechenintensive Teile möglichst nativ oder so, dass die Oberfläche nicht ruckelt. Bestehende Open-Source-Nachbauten (z. B. SongRec, shazamio) dürfen als **Vorbild** dienen; **Lizenz prüfen und keinen GPL-Code übernehmen** (gleiche Regel wie bei NewPipe/Metrolist).
- **Abfrage:** wie die Shazam-App (Endpunkt, Kennung/User-Agent, Zeitzone, Gerätedaten, zufällige Installations-ID pro Gerät). Diese Werte stehen in **einer** Datei `src/providers/shazam/client.ts` und lassen sich über die Fern-Konfiguration überschreiben (Feld `shazam`: `enabled`, Endpunkt, User-Agent, ggf. weitere Parameter). `enabled: false` blendet den Mikrofon-Knopf überall aus.
- Zeitgrenzen für jeden Schritt (Abfrage ca. 8 s), nie hängen. Höchstens ca. 3 Abfragen pro Erkennung, keine Dauerschleife.
- **Diagnose:** neuer Eintrag „Songerkennung“ unter „Quellen testen“ (Testsignatur aus einem kurzen eingebauten Tonausschnitt oder letzte Erkennung) mit Ergebnis, HTTP-Status und Zeit; Fehler der letzten Erkennungen im Bericht.
- Optional später: Erkennung auch über die Benachrichtigung bzw. ein Schnellstart-Symbol – **nicht** in diesem Schritt.

## S4 Tests

- Musik von einem zweiten Gerät abspielen (bekannter Song, Raumgeräusch): erkennt in unter 10 s, „Abspielen“ startet denselben Song in HomeBeat.
- Stille bzw. Sprache: „Kein Song erkannt“, kein Hänger.
- Flugmodus: verständliche Meldung.
- `shazam.enabled: false` in der Fern-Konfiguration: Knopf verschwindet.
- Berechtigung ablehnen und später erlauben.
- Private Sitzung: nichts in „Erkannt“.

---

## Nachtrag v9.2 für ein bestehendes Projekt

> Bitte lies `HomeBeat-v9.2-Songerkennung.md` ganz und bereite die Songerkennung (S1–S4) für die **Test-APK** vor, zusammen mit E5 (Android Auto) und E6 (DLNA, inkl. Bereichsangabe/Range) aus `HomeBeat-v9.1-Feedback.md`. Das ist zugleich meine Antwort auf deine offene Frage vom 18.12. („E5 und E6 für die Test-APK vorbereiten, ohne etwas zu bauen?“) – beides gehört jetzt in einen Auftrag. Ohne Funktionierendes kaputt zu machen.
>
> **Meine Entscheidungen zu deinen Fragen vom 18.12.:**
> - E5 und E6 für die Test-APK vorbereiten: **ja**, nichts bauen.
> - Eigene DNS-Abfrage (E9 Stufe 2): **weglassen**.
> - Punkt 7 (eigener Webserver als Abspielweg): **nicht streichen, zurückstellen** (offener Punkt in `CLAUDE.md` bleibt, Grund: YouTube-Songs ohne doppelten Abruf in den Hör-Cache). Ich entscheide später, ob er in die Test-APK kommt.
>
> 1. Zuerst offen gebliebene Punkte vom 18.12.: `HomeBeat-v9.1-Feedback.md` auf den aktuellen Stand bringen (erledigt/offen, gefundene Ursachen für Ruckeln und Token, E9 Stufe 2 gestrichen, Punkt 7 zurückgestellt) und mit `HomeBeat-v9.2-Songerkennung.md` ins Git nehmen.
> 2. Songerkennung nach S1–S3: Mikrofon-Knopf in der Suchleiste, Erkennen-Bildschirm, Treffer → in HomeBeat abspielen, Liste „Erkannt“; Mikrofon nur auf Knopfdruck, nur Fingerabdruck verschicken; gesamte Logik in `src/providers/shazam/`, Client-Werte in `client.ts`, über die Fern-Konfiguration anpassbar und abschaltbar. Prüfe zuerst, ob ein vorhandenes Expo-Modul PCM 16 kHz mono liefert, sonst eigenes Modul in `modules/`. Keinen GPL-Code übernehmen. Sag mir, bevor du größere native Teile baust, welchen Weg du nimmst.
> 3. E5 und E6 wie in v9.1 beschrieben vorbereiten.
> 4. Version auf 0.7.0 erhöhen (neue native Teile), Fern-Konfiguration nur im Beispiel `remote-config.example.json` um das Feld `shazam` ergänzen – **nicht** `latestVersion`/`downloadUrl` ändern.
> 5. `changelog.ts`, `CLAUDE.md`, Tests, `npx tsc --noEmit`, committen.
> 6. **Keine APK bauen und nichts veröffentlichen.** Sag mir, wenn alles für die Test-APK bereit ist, und erkläre mir die Schritte (Build nur für mich, Testanleitung für Songerkennung, Android Auto und DLNA). Erst wenn ich „freigeben“ schreibe, geht es an die Nutzer.
