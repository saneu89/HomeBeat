# HomeBeat – v9.3: Auftrag nach dem Test der 0.7.0 (Stand 29.12.2026)

Ergänzt `HomeBeat-Master-Prompt.md` (v8.10), `HomeBeat-v9.0-Plan.md`, `HomeBeat-v9.1-Feedback.md` und `HomeBeat-v9.2-Songerkennung.md`. Lies zuerst `CLAUDE.md`, dann diese Datei ganz.

## Regeln für diesen Auftrag

- **Das mache ich selbst, du nicht:** `git push` (auch Tags), `eas build`, `eas update`, Änderungen im Repository `homebeat-config`. Nenne mir am Ende die passenden Befehle.
- **`latestVersion`/`downloadUrl` bleiben unverändert**, bis ich „freigeben“ schreibe.
- Arbeite die Blöcke 0 bis 8 der Reihe nach ab, **ohne nach jedem Block auf „weiter“ zu warten**. Je Block ein eigener Commit, vorher `npx tsc --noEmit` und `npm test`.
- Anhalten und fragen nur, wenn ein Block Funktionierendes gefährdet oder sich eine Annahme hier als falsch erweist. Mach dann mit den übrigen Blöcken weiter.
- Kein Umbau an YouTube-Abruf und PO-Token. Beides läuft auf Android und iPhone.
- **Kotlin prüfen ist Pflicht:** Auf dem Rechner sind seit 29.12.2026 JDK 17.0.21 (`JAVA_HOME`) und das Android-SDK (`ANDROID_HOME`) eingerichtet: Platform 37.0, Build-Tools 37.0.0, NDK 27.1.12297006, CMake 3.30.5 und 3.22.1, Platform-Tools (`adb`) und der Android-Auto-Simulator (Desktop Head Unit, `extras/google/auto`).
  - Nach jeder Kotlin-Änderung und einmal am Ende das Android-Projekt erzeugen (`npx expo prebuild -p android --no-install`) und den Kotlin-Code der App samt eigenen Modulen (`devices`, `local-music`, `system`) mit Gradle übersetzen. Nur übersetzen, keine APK bauen. Zuerst einmal den Stand der 0.7.0 prüfen.
  - Danach mit `git status` prüfen: `android/` bleibt außerhalb von Git, und von `prebuild` geänderte Dateien wie `package.json` zurücksetzen.
  - Versionen von Gradle, Android-Plugin, Kotlin oder SDK nicht anheben, die gibt Expo vor.
  - Klappt das Übersetzen aus einem Grund nicht, der nicht am Code liegt, weiterarbeiten und es im Abschlussbericht nennen. Typen trotzdem ausdrücklich hinschreiben: Der erste 0.7.0-Build scheiterte an `emptyList()` ohne Typ.
- Nie `npm audit fix --force`, `expo install --fix` oder ein npm-Update ausführen.
- Mit Builds sparsam umgehen: Ich wechsle bei Expo zurück in den kostenlosen Tarif (höchstens 15 Android-Builds im Monat, niedrige Priorität). Native Änderungen bündeln und keine Dienste einplanen, die ein Abo brauchen.
- Texte in der App auf Deutsch und ohne Fachbegriffe.
- Angaben mit „Vermutung“ sind nicht bewiesen. Prüfe sie im Code, bevor du etwas änderst.

## Ausgangslage (geprüft am 29.12.2026)

| Bereich | Stand |
|---|---|
| Test-APK 0.7.0 | Build `a2d3bd73` ist fertig (Commit `674d9f0`), installiert und läuft „soweit“. Nur bei mir, nicht bei den Testern |
| Zweig `test-apk-0.7.0` | Arbeitsordner sauber, nur lokal, nicht auf GitHub |
| `main` | Version 0.6.0, lokal 1 Commit vor GitHub (`058ef88`) |
| Tags `v0.5.0`, `v0.6.0` | nur lokal |
| Tester | 0.6.0 mit Update `v0.6.0-update2`. Fern-Konfiguration `2026-12-18`, `latestVersion` 0.6.0 |
| iPhone meiner Nichte | 0.6.0 über SideStore. YouTube läuft seit dem 28.12. mit der echten Kennung der WebView |

---

## Block 0: Ausgangspunkt

1. Diese Datei auf `test-apk-0.7.0` ins Git nehmen.
2. Lokalen Tag `v0.7.0-test` auf Commit `674d9f0` setzen, damit ich zu diesem Stand zurückkann.

## Block 1: Offene iPhone-Fehler (auf `main`)

Reine JavaScript-Änderungen für die installierte 0.6.0. **Auf Zweig `main` umsetzen**, Version dort bei 0.6.0 lassen, danach `main` in `test-apk-0.7.0` übernehmen (Merge). Die Wiedergabe auf Android darf sich nicht ändern.

1. **Doppelte Songlänge:** „In the End“ zeigt 7:14 statt etwa 3:37. Vermutung: Der iPhone-Player meldet bei YouTube-m4a die doppelte Dauer, und `SeekBar.tsx` nimmt immer die Dauer des Players.
   - Unter iOS die bekannte Länge verwenden (`stream.durationSec` bzw. `item.durationSec`), wenn die Player-Dauer etwa doppelt so groß ist. Auch Invidious/Piped sollen `durationSec` liefern.
   - Gilt für Anzeige, Spulen, gemerkte Position, Sperrbildschirm und die Prüfung auf Hörproben (`isTooShort`, `checkLength`).
   - Am echten Songende genau einmal zum nächsten Song wechseln, auch bei gesperrtem Bildschirm. Sleep-Timer „Titelende“ beachten.
2. **Statusleiste:** Uhrzeit und Akku sind im dunklen Player schwarz (`player` ist ein `fullScreenModal`). Sie müssen dort hell sein, im hellen Design dunkel.
3. **„Stream wird gesucht …“** bleibt nach einem endgültigen Ladefehler stehen (`player.tsx`, `qualityText`: Der Text erscheint immer, wenn `nowPlaying` fehlt). Er darf nur während des Ladens zu sehen sein. Diese Korrektur gilt auch für Android.

## Block 2: Player erscheint im Seitenpanel, obwohl die App nicht geöffnet war

**Beobachtung (Samsung S25 Ultra, 23.12., 12:54 Uhr):** In den Schnelleinstellungen (WLAN, Bluetooth, Flugmodus) steht eine schwarze Player-Kachel „HomeBeat wird ausgeführt“ mit Play-Knopf, leerem Balken und ohne Titel, obwohl HomeBeat an dem Tag nie geöffnet wurde. Bei den Benachrichtigungen erscheint nichts. Von anderen Handys gibt es noch keine Rückmeldung. E3 aus v9.1 hat diesen Fall nicht behoben.

**Im Code nachvollzogen, sehr wahrscheinliche Ursache:**
- `updateNotice.ts` meldet eine Hintergrundprüfung an, die Android etwa alle 3 Stunden startet (`EVERY_MIN = 180`).
- Android lädt dafür `index.ts`. Das importiert `playbackSession.ts`, und `registerPlaybackSession` ruft die Sitzung **sofort** auf (`@rntp/player`, `src/audio.ts`).
- Damit läuft `AudioPlayerService.setup()` → `TrackPlayer.setupPlayer()`. Das verbindet sich mit `TrackPlayerPlaybackService` und erzeugt eine leere Mediensitzung ohne Titel.

**Aufgabe:**
1. **Kette bestätigen** und mir die Ursache in zwei Sätzen nennen.
2. **Hintergrundprüfung ohne Player:** Läuft nur die Update-Prüfung, darf `setupPlayer` nicht aufgerufen werden. Lösungsidee: Listener weiter sofort in `registerPlaybackSession` anmelden (verlangt die Bibliothek), `setupPlayer` aber erst ausführen, wenn
   - die Oberfläche startet (Einstieg `main`),
   - Android Auto das Menü anfordert (`BrowseRefreshRequested`) oder dort etwas angetippt wird,
   - eine Wiedergabe oder eine Taste (Bluetooth, Kopfhörer) es wirklich braucht.

   Prüfe in der Bibliothek, dass dabei keine Fernbedienungs-Befehle verloren gehen. `setup()` bleibt mehrfach aufrufbar und wirkt nur einmal.
3. **Nach dem Schließen:** `close()` leert den Player nur, die Sitzung bleibt bestehen. Prüfe, ob dieselbe leere Kachel auch nach „Stopp“, nach 30 Minuten Pause oder nach dem Wegwischen übrig bleiben kann. Falls ja, die Sitzung sauber beenden (z. B. `TrackPlayer.destroy()`, wenn die App nicht sichtbar ist) und beim nächsten Abspielen neu einrichten. Weiterspielen an der gemerkten Stelle muss danach klappen.
4. **Startprotokoll:** Bei jedem Start des App-Codes dauerhaft speichern (SQLite, letzte 30 Einträge): Zeit, Auslöser (Oberfläche, Hintergrundprüfung, Android Auto, unbekannt) und ob der Player eingerichtet wurde. In Diagnose und Bericht anzeigen. Erscheint die Kachel wieder, sehen wir so den Auslöser.
5. `@rntp/player` selbst **nicht verändern** (Lizenz ungeklärt).

**Fertig, wenn:** Ein Test belegt, dass die Hintergrundprüfung `setupPlayer` nicht aufruft, und Android Auto ohne vorher geöffnete App, Bluetooth-Tasten, Bluetooth-Fortsetzen und die normale Wiedergabe laut Tests und Codeprüfung weiter funktionieren.

## Block 3: „Erkannt“ räumt sich selbst auf

**Befund:** Die Songerkennung legt im Code keine Playlist pro Song an. Alle Treffer landen in einer festen Liste „Erkannt“ (Tabelle `recognized`), die unbegrenzt wächst und dauerhaft in der Bibliothek steht. Findest du doch eine Stelle, die je Erkennung eine Playlist erzeugt, entferne sie.

1. **Bibliothek:** Die Kachel „Erkannt“ zeigt nur Songs der **letzten 24 Stunden** und verschwindet, wenn es keine gibt. Dasselbe gilt für die Zahl und den Link im Erkennen-Bildschirm.
2. **Danach in den Einstellungen:** Einstellungen → Bibliothek → neuer Eintrag „Erkannte Songs“ mit allen noch gespeicherten Songs, neueste zuerst, mit Datum und dem Hinweis „wird in N Tagen gelöscht“. Abspielen, einzeln löschen, alle löschen.
3. **Endgültig löschen:** nach **30 Tagen**, einstellbar mit 7 / 30 / 90 Tage / Nie. Aufräumen beim App-Start, ohne den Start zu verzögern.
4. Wird ein Song erneut erkannt, beginnt seine Frist neu. Vorhandenes `recognized_at` nutzen, dafür ist keine neue Spalte nötig.
5. Songs, die ich in Favoriten oder eine Playlist übernommen habe, bleiben dort immer erhalten.
6. **Sicherung:** Die Aufbewahrungsdauer gehört zu den gesicherten Einstellungen. Beim Wiederherstellen keine Einträge zurückholen, deren Frist abgelaufen ist.
7. Android Auto („Suchen“ → „Erkannt“) zeigt weiter alle noch gespeicherten Songs.

## Block 4: Offline-Downloads in die Einstellungen, Symbol an den Playlists

1. **Kachel „Offline-Downloads“ aus der Bibliothek entfernen.** Die Seite `/downloads` bleibt und ist über Einstellungen → Downloads & Speicher → „Offline-Downloads verwalten“ erreichbar. Diesen Eintrag weit nach oben setzen, mit Anzahl und belegtem Speicher. Einzelne Songs gezielt löschen muss dort weiter gehen.
2. Alle Hinweise in der App und in `ANLEITUNG.md`, die noch auf die alte Stelle zeigen, anpassen. In Android Auto bleibt „Offline-Downloads“.
3. **Symbol vor der Songzahl** bei jeder eigenen Playlist, in der Bibliothek und auf der Playlist-Seite: Pfeil nach unten im Kreis, z. B. „(↓) 24 Songs“.
   - **Grün, gefüllt:** alle herunterladbaren Songs sind offline.
   - **Rot, nur Umriss:** nicht oder nicht vollständig offline. Bei teilweise geladenen steht dahinter „8 von 24 offline“.
   - **Während des Ladens:** vorhandene Fortschrittsanzeige.
   - Kein Symbol bei leeren Playlists, bei „Auf diesem Handy“ und wenn eine Playlist nur eigene Dateien enthält.
4. Farben aus `theme.ts` (`success`/`danger`). Vorlesetext „offline verfügbar“ bzw. „nicht offline“. Die Zahlen mit **einer** Datenbankabfrage für alle Playlists holen, nicht je Playlist. Die Anzeige aktualisiert sich, sobald ein Download fertig ist oder gelöscht wird.

## Block 5: Playlist-Bilder

Zur Auswahl, beim Erstellen und später über „Bearbeiten“ auf der Playlist-Seite (dort auch Umbenennen):

1. **Bild des ersten Songs: Standard.** Folgt der Reihenfolge der Playlist, ändert sich also mit dem ersten Song. Hat er kein Bild, den nächsten Song mit Bild nehmen, sonst 🎶.
2. **Vorgefertigte Symbole** wie bisher (🎶 🚗 🔥 🏡 🎉), um einige passende ergänzen.
3. **Eigenes Emoji** über die Handy-Tastatur. Genau ein Emoji, auch zusammengesetzte (Hautton, Flaggen, Familie) richtig erkennen.
4. **Eigenes Bild** vom Handy. Auswahl und Kopie wie beim Hintergrundbild (`designImage.ts`, `File.pickFileAsync`), keine neue Bibliothek. Quadratisch anzeigen. Beim Wechseln oder Löschen der Playlist die alte Datei entfernen.

Technik:
- Neue Migration ans Ende von `migrations.ts`, vorhandene nie ändern. Vorschlag: `cover_kind` (`first` | `icon` | `image`, Standard `first`) und `cover_image`. Symbol und Emoji stehen weiter in `icon`.
- **Vorhandene Playlists:** Mit 🎶 (alter Standard) bekommen sie das Bild des ersten Songs. Ein anderes Symbol wurde bewusst gewählt und bleibt.
- Auch importierte Playlists (`import.tsx`) starten mit dem Bild des ersten Songs.
- Das Bild erscheint überall gleich: Bibliothek, Playlist-Seite, „Zu Playlist hinzufügen“, „Kürzlich gehört“, Android Auto. Dort das Emoji nur noch vor den Namen setzen, wenn eines gewählt ist.
- Ohne Internet das mit dem Download gespeicherte Bild nehmen.
- **Sicherung:** Art, Emoji und eigenes Bild gehören dazu, für das Bild gilt dieselbe Größengrenze wie beim Hintergrundbild. Alte Sicherungen müssen weiter lesbar sein.

## Block 6: Lautstärke und „Gerät verbinden“

**Beobachtung (20.12.):** Bluetooth-Lautsprecher MEGABOOM 3 war verbunden und spielte. Im Fenster mit „+ Gerät verbinden“, Lautstärkeregler und „Dieses Smartphone“ bewirkten Regler und Knopf nichts.

**Befund:** Das Fenster gehört nicht zu HomeBeat und nicht zu DLNA. Es ist die Geräteauswahl von Android (`showOutputSwitcher` → `SystemOutputSwitcherDialogController`), geöffnet über „Kopfhörer und Bluetooth“. Regler und Knopf darin können wir nicht reparieren.

**Entscheidung: ersetzen.**
1. Das Android-Fenster nicht mehr öffnen, `showOutputSwitcher` und den zugehörigen Code entfernen.
2. Im Fenster „Wiedergabe auf“ einen **eigenen Lautstärkeregler** einbauen, der die Medienlautstärke des Handys ändert (`AudioManager`, `STREAM_MUSIC`). Das wirkt auch auf den verbundenen Bluetooth-Lautsprecher. Native Funktionen dafür ins Modul `modules/system`. Der Regler folgt den Lautstärketasten.
3. Das gerade genutzte Gerät mit Namen anzeigen, z. B. „MEGABOOM 3 (Bluetooth)“, soweit Android ihn liefert.
4. „Kopfhörer und Bluetooth“ wird zu **„Bluetooth-Gerät verbinden“** und öffnet direkt die Bluetooth-Einstellungen.
5. Prüfe, ob eine App ohne Eingriff in `@rntp/player` sauber zwischen Handy und verbundenem Bluetooth-Gerät umschalten kann (`MediaRouter2`). Nur einbauen, wenn die offizielle Doku das zusagt. Sonst weglassen und mir sagen.
6. Ist ein **DLNA-Gerät** verbunden, statt des Handy-Reglers die Lautstärke des Geräts zeigen (vorhandenes „Leiser/Lauter“). Lehnt das Gerät ab oder ändert sich der zurückgelesene Wert nicht, die Knöpfe ausblenden und „Lautstärke bitte am Gerät einstellen“ zeigen. Bei **Chromecast** ebenso: nur zeigen, was wirklich wirkt.

## Block 7: Absturz- und Fehlerberichte direkt über Expo

**Befund:** Bei Expo kommt nichts an, weil die Erfassung nicht eingebaut ist. Heute gibt es nur „Bericht kopieren“, „Bericht teilen“ und „Feedback senden“ über das Teilen-Menü. Die Fehlerliste (`errorLog.ts`) ist nach dem Schließen der App weg.

**Weg:** `expo-observe` (Expo Observe). Passt zu SDK 58, die Tester brauchen kein Konto. Die Berichte erscheinen auf expo.dev → homebeat → Observe → Errors. Vor dem Einbau die aktuelle Doku lesen: https://docs.expo.dev/eas/observe/errors/ und https://docs.expo.dev/eas/observe/configuration/

**Muss im kostenlosen Expo-Tarif funktionieren.** Ich habe derzeit das Starter-Abo, wechsle aber zurück. Kostenlos gilt (Stand 29.12.2026, expo.dev/pricing): 100.000 Ereignisse im Monat, die Fehlerseite zeigt nur die **letzten 3 Tage**, die Übersicht eigener Ereignisse fehlt. Deshalb:
- Alles, auch von Hand gesendete Berichte, mit `Observe.reportError` schicken, nichts mit `Observe.logEvent`.
- Nur Fehler senden, keine Messwerte: `sampleRate: 0` und `errorSampleRate: 1`.
- Nichts einbauen, was ein Abo voraussetzt.

Nur auf `test-apk-0.7.0` einbauen, nicht auf `main`: Die Bibliothek ist nativ und braucht die neue APK.

1. **Einbau** mit `npx expo install expo-observe`, Version mindestens 58.1.0 (vorher gibt es die Zustimmung nicht). Root-Layout mit `ObserveRoot` umschließen. Die vorhandene Fehlerseite (`CrashScreen`) bleibt und meldet ihre Fehler zusätzlich mit `Observe.reportError`.
2. **Zustimmung zuerst:** Config-Plugin mit `"consent": "not-granted"`. Beim ersten Start der neuen Fassung einmal verständlich fragen: „Fehlerberichte automatisch an Sascha senden?“ mit „Ja“ und „Nein“. Schalter „Fehlerberichte senden“ unter Einstellungen → Privatsphäre, jederzeit änderbar (`Observe.setConsent`).
3. **Automatisch gemeldet** werden mit Zustimmung Abstürze und unbehandelte Fehler. Abstürze im Android-Teil kommen erst beim nächsten Öffnen der App an.
4. **Abspielfehler:** Nur endgültige Fehler (keine Quelle hat funktioniert) mit `Observe.reportError` melden, mit Quelle, Abrufweg und HTTP-Status als Zusatzangaben. Dieselbe Ursache höchstens einmal pro Stunde. Kurze Unterbrechungen, die die App selbst behebt, nicht melden.
5. **Knopf „Bericht direkt senden“** in der Diagnose und bei „Feedback senden“, mit Feld für eine kurze Nachricht, Name freiwillig, und Vorschau des Inhalts. Prüfe, wie lang Texte und Zusatzangaben bei Observe sein dürfen, und kürze oder teile den Bericht passend. Ohne Zustimmung vorher danach fragen. Sag nur „Gesendet“, wenn sich das feststellen lässt, sonst „Wird gesendet, sobald Internet da ist“. Kopieren und Teilen bleiben als Ersatz.
6. **Fehler dauerhaft merken:** Abspielfehler, Abstürze und Ladezeiten in SQLite speichern (letzte 50, höchstens 14 Tage), damit sie nach einem Neustart noch im Bericht stehen. In der privaten Sitzung nichts speichern und keine Abspielfehler melden.
7. **Datenschutz:** Alles, was wir selbst melden, vorher durch `withoutToken`. Prüfe auch, ob unbehandelte Fehler Adressen mit Token enthalten können. Lässt sich das nicht bereinigen, die automatische Erfassung abschalten (`errorHandlingEnabled: false`) und über eine eigene, bereinigte Meldung lösen. Netzwerk-Aufzeichnung (`networkTraces`) bleibt aus. Keine Playlists, kein Hörverlauf; Songtitel nur beim jeweiligen Fehler.
8. **Lesbare Fehlerstellen:** In `eas.json` beim Profil `preview` `uploadSourceMaps: true` setzen, `uploadDebugSymbols` für Android nur, wenn der Build verkleinert wird (R8). Benötigte Version von EAS CLI prüfen und mir nennen. In `ANLEITUNG.md` bei `eas update` den Zusatz `--upload-source-maps` aufnehmen.
9. **Texte ändern:** Unter „Über HomeBeat“ stimmt „Kein Tracking“ dann nur noch mit Erklärung. Ehrlich schreiben: Fehlerberichte gehen nur mit Zustimmung an Expo und sind dort für Sascha sichtbar, mit Gerät, Android-Version und App-Version.
10. **Test für mich** beschreiben: Zustimmung geben, Bericht senden, auf expo.dev ansehen; Zustimmung entziehen und prüfen, dass nichts mehr ankommt. Dafür einen Testfehler auslösen können, aber nur in der Diagnose.
11. Das iPhone meiner Nichte bekommt das erst mit einer neuen IPA. Jetzt nicht nötig.

## Block 8: Version, Notizen, Übergabe

1. **Version 0.7.1, `versionCode` 8** auf dem Test-Zweig. Blöcke 6 und 7 enthalten neue native Teile, deshalb ist eine neue APK nötig.
2. `changelog.ts` ergänzen. Die iPhone-Punkte aus Block 1 als eigener Eintrag schon auf `main`.
3. Tests für Blöcke 2 bis 7 ergänzen und in `npm test` aufnehmen. Zusätzlich Android- und iOS-Export prüfen.
4. `ANLEITUNG.md` anpassen.
5. **`CLAUDE.md` aufräumen**, veraltete offene Punkte berichtigen:
   - „kein Java auf dem Rechner“ stimmt nicht mehr. Unter „Befehle“ den funktionierenden Befehl zum Übersetzen des Kotlin-Codes eintragen.
   - 0.6.0 ist gebaut und verteilt, `v0.6.0-update2` ist veröffentlicht. EAS Update und Fern-Konfiguration funktionieren, der Platzhalter `DEIN-KONTO` ist ersetzt.
   - Die iOS-Fassung 0.6.0 ist gebaut und läuft auf dem iPhone. Die echte Kennung der WebView **hat geholfen** (bestätigt 28.12.), nicht zurückbauen.
   - 0.7.0 ist gebaut, der Kotlin-Teil übersetzt, die App läuft soweit.
   - `HomeBeat-v9.2-Songerkennung.md`: als umgesetzt kennzeichnen.
   - Raspberry Pi: nur noch als verworfene Überlegung führen, YouTube läuft ohne Server.
   - Nichts als „auf dem Handy getestet“ eintragen, was ich nicht ausdrücklich bestätigt habe.
6. **Abschlussbericht** mit genau diesen Teilen:
   - je Block: erledigt / teilweise / offen, mit Commit
   - gefundene Ursache aus Block 2
   - Abweichungen von diesem Auftrag und warum
   - meine Befehle in der richtigen Reihenfolge: Push von `main`, `test-apk-0.7.0` und den lokalen Tags; iPhone-Update von `main` mit `--platform ios`; Test-APK 0.7.1 vom Test-Zweig
   - Ergebnis der Kotlin-Prüfung: Befehl und ob er fehlerfrei durchlief
   - kurze Testanleitung fürs Handy, dazu Schritte, um Android Auto mit dem Simulator am PC zu testen

---

## Offen, aber nicht Teil dieses Auftrags

Bitte in `CLAUDE.md` unter „Offene Punkte“ führen und **nicht** umsetzen.

**Warten auf mich oder andere**
- **Lupe in Android Auto:** Anfrage an die Entwickler von `@rntp/player` ist gestellt, die Antwort steht aus (Stand 29.12.2026). Ohne Antwort die Bibliothek nicht verändern. Die Sprachsuche ist nebensächlich.
- **Freigabe für die Tester** nach meinem „freigeben“: Test-Zweig in `main` übernehmen, Tag setzen, APK dauerhaft ablegen (Release im öffentlichen Repository `homebeat-config`), dann `latestVersion`/`downloadUrl` setzen. Der jetzige Download-Link läuft am **15.03.2027** ab.
- **SideStore:** Auffrischen auf dem iPhone ohne PC ist nicht bestätigt. Ohne Auffrischen startet die App dort nach 7 Tagen nicht mehr.

**Zurückgestellt**
- Eigener Webserver als Abspielweg (v9.1, Punkt 7), damit YouTube-Songs in den Hör-Cache kommen.
- „YTMUSIC gescheitert nach 94 s“ bei „Seeing Red“: ungeklärt, bei erneutem Auftreten den Bericht ansehen.

**Auf dem Handy noch zu prüfen**
- 0.7.0: Android Auto mit den vier Reitern, DLNA mit 10-mal Spulen, Songerkennung bei Stille, im Flugmodus und mit abgelehntem Mikrofon.
- Spotify-Import mit echtem Export, Sichern und Wiederherstellen.
- Chromecast, Bluetooth-Fortsetzen, lokale Musik mit SD-Karte und Covern.
- Darstellung: Themen, „Wie das Handy“, Schallplatte, Hintergrundbild, Symbolwechsel, Equalizer.
- iPhone: mehrere Songs hintereinander bei gesperrtem Bildschirm.
