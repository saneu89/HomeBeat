# HomeBeat – Anleitung

- [Teil 1: Für alle, die HomeBeat benutzen](#teil-1-für-alle-die-homebeat-benutzen)
- [Teil 2: Für die Person, die HomeBeat betreut](#teil-2-für-die-person-die-homebeat-betreut)

---

# Teil 1: Für alle, die HomeBeat benutzen

HomeBeat ist unsere private Musik-App: ohne Werbung, ohne Anmeldung, ohne Abo. Alles, was du speicherst, bleibt auf deinem Handy.

## Installieren

1. Tippe auf den Link, den du bekommen hast, und lade die Datei herunter.
2. Öffne die Datei. Android fragt beim ersten Mal, ob dein Browser Apps installieren darf. Erlaube es und geh zurück.
3. Tippe auf **Installieren**. Meldet sich Google Play Protect, wähle **Trotzdem installieren**. Die Meldung kommt, weil HomeBeat nicht aus dem Play Store stammt.

Eine neue Version installierst du einfach darüber. Deine Playlists und Favoriten bleiben. **Lösche die alte App nicht vorher**, sonst sind sie weg.

## Musik hören

- **Suchen:** Tab „Suche“, Song oder Künstler eintippen, antippen, fertig.
- **Stöbern:** Im leeren Such-Tab findest du Charts, Stimmungen, Genres und mehr.
- **Radio:** Tab „Radio“. Mit „Filtern“ wählst du Land und Musikrichtung, mit ♡ merkst du dir einen Sender.
- **Favorit:** ♡ neben dem Song. Du findest alle unter „Bibliothek“.
- **Mehr zu einem Song:** Halte ihn gedrückt. So legst du ihn in eine Playlist, lädst ihn herunter oder öffnest den Künstler.
- **Eigene Playlist:** Bibliothek → „+“ oben rechts. Dort kannst du auch Playlists importieren und deine Bibliothek sichern.

**Musik ausmachen:** Wischst du HomeBeat aus der Liste der offenen Apps, stoppt die Musik. Das ist Absicht. Drückst du nur die Home-Taste, läuft sie weiter.

## Ohne Internet hören

Tippe im Player auf ↓ oder bei Alben und Playlists auf „Offline speichern“. Heruntergeladene Songs haben ein ✓. Geladen wird nur im WLAN, außer du änderst es unter Einstellungen → Downloads & Speicher. Für größere Downloads lass HomeBeat offen.

Im Flugzeug hilft der **Offline-Modus** (Einstellungen → Downloads & Speicher): Dann zeigt HomeBeat nur, was ohne Internet spielt.

## Auf Fernseher, Lautsprecher und im Auto

- **Fernseher und Lautsprecher im WLAN:** Tippe im Player auf das Lautsprecher-Symbol und wähle das Gerät. Handy und Gerät müssen im selben WLAN sein, nicht im Gäste-WLAN.
- Bei Geräten mit dem Zusatz „DLNA“ muss HomeBeat auf dem Handy weiterlaufen.
- **Bluetooth und Kopfhörer:** wie gewohnt in Android verbinden.
- **Android Auto:** Einstellungen → Auto & Geräte erklärt, was du einmal einstellen musst.

## Updates

Kleine Updates lädt HomeBeat von selbst. Aktiv werden sie beim nächsten Start. Was neu ist, zeigt dann ein kurzes Fenster.

Ab und zu gibt es eine ganz neue Version. Dann bekommst du einen Hinweis. Tippe darauf, lade die Datei herunter und installiere sie wie beim ersten Mal.

**Mitteilungen dazu** kommen höchstens einmal am Tag, meist morgens zwischen 6 und 8 Uhr. Android bestimmt den genauen Zeitpunkt. Ausschalten kannst du sie unter Einstellungen → Updates.

## Sichern und auf ein neues Handy umziehen

1. Altes Handy: Einstellungen → Bibliothek → **Bibliothek sichern**. Speichere die Datei zum Beispiel unter „Dokumente“ und schick sie dir selbst.
2. Neues Handy: HomeBeat installieren, dann Einstellungen → Bibliothek → **Aus Sicherung wiederherstellen**.

Heruntergeladene Songs sind nicht dabei, die lädst du neu. Mach ab und zu eine Sicherung: Geht das Handy kaputt, gibt es keine andere Kopie.

## Wenn etwas nicht klappt

| Problem | Was hilft |
|---|---|
| Ein Song spielt nicht | „Erneut versuchen“ antippen, sonst „Nächster Song“. Einzelne Songs fehlen manchmal. |
| Gar kein Song spielt | Geht das Internet? Ist der Offline-Modus an? Danach HomeBeat schließen, neu öffnen und zehn Sekunden warten, dann noch einmal schließen und öffnen. So kommt ein neues Update an. |
| Immer noch nichts | Einstellungen → Über HomeBeat → **Feedback senden**, mit eingeschaltetem Diagnose-Bericht. |
| Musik stoppt bei ausgeschaltetem Bildschirm | Android-Einstellungen → Apps → HomeBeat → Akku → **Nicht eingeschränkt**. |
| Keine Mitteilungen zu Updates | Einstellungen → Updates prüfen. Auch hier hilft Akku → **Nicht eingeschränkt**. |
| Eigene Musikdateien fehlen | Einstellungen → Lokale Musik: Zugriff erlauben, dann „Jetzt neu einlesen“. |
| Symbol auf dem Startbildschirm verschwunden | Nach dem Wechsel des App-Symbols normal: In der App-Übersicht HomeBeat suchen und neu ablegen. |

---

# Teil 2: Für die Person, die HomeBeat betreut

Alle Befehle laufen im Projektordner (`D:\HomeBeat`). Technische Hintergründe stehen in `CLAUDE.md`.

## Wenn YouTube nicht mehr geht

YouTube ändert regelmäßig etwas, dann spielen plötzlich keine oder nur wenige Songs. HomeBeat weicht auf andere Quellen aus, die haben aber viel weniger Musik.

**1. Nachsehen, was los ist.** Auf dem Handy: Einstellungen → Diagnose → „Quellen testen“, danach „Bericht kopieren“.
   - `yt-direct:YTMUSIC` ist in Ordnung → YouTube geht. Das Problem liegt am Song, am Internet oder am Handy.
   - `yt-direct:YTMUSIC` scheitert, ein anderer `yt-direct:…` geht → weiter mit Schritt 2.
   - Alle `yt-direct:…` scheitern → weiter mit Schritt 3.

**2. Sofort helfen, ohne Update.** In der [Fern-Konfiguration](#fern-konfiguration-ändern) den Weg, der noch geht, nach vorn stellen. Beispiel, wenn nur `ANDROID_VR` klappt:
   ```json
   "youtube": { "clientOrder": ["ANDROID_VR", "YTMUSIC", "TV", "IOS", "WEB_EMBEDDED"] }
   ```
   Wirkt bei allen beim nächsten App-Start.

**3. Reparieren.** Meist hilft eine neue Fassung der Bibliothek `youtubei.js`. Das geht per Update, ohne neue APK:
   ```bash
   npm install youtubei.js@latest
   npx tsc --noEmit
   npm test
   ```
   Danach auf dem eigenen Handy mit „Quellen testen“ prüfen und dann ein [Update verschicken](#update-verschicken). Hilft es nicht, gib den Diagnose-Bericht an Claude Code weiter. Auf der [Fehlerseite von youtubei.js](https://github.com/LuanRT/YouTube.js/issues) steht oft schon, ob alle betroffen sind.

**4. Bescheid sagen.** Solange es hakt, kannst du in der Fern-Konfiguration eine Mitteilung setzen. Jedes Handy zeigt sie einmal:
   ```json
   "news": { "id": "2026-12-20", "text": "YouTube hakt gerade, ein Update kommt bald." }
   ```

## Update verschicken

Für alles außer neuen nativen Teilen (siehe [Neue APK](#neue-apk-bauen)).

```bash
npx tsc --noEmit
npm test
npx eas-cli@latest update --channel preview --message "Kurz, was sich ändert" --environment preview
```

Vorher in `src/config/changelog.ts` eintragen, was neu ist. Die Punkte erscheinen im Fenster „Was ist neu“.

- **Ein Update erreicht nur Handys mit derselben App-Version** wie in `app.json` (`version`). Nach einem Versionssprung also erst die neue APK verteilen.
- Die Handys laden es beim nächsten Start im Hintergrund und nutzen es ab dem Start danach.
- Ob es angekommen ist: [expo.dev](https://expo.dev) → Projekt homebeat → Updates. Auf dem Handy: Einstellungen → Updates.

**Update zurücknehmen:**
```bash
npx eas-cli@latest update:rollback
```
Der Befehl fragt nach Kanal (`preview`) und Ziel. Stürzt ein Update direkt beim Start ab, nehmen die Handys von selbst wieder die vorherige Fassung.

## Neue APK bauen

Nötig bei neuen nativen Bibliotheken, Änderungen in `modules/` oder `plugins/`, an `app.json` oder der Expo-Version.

1. In `app.json` und `package.json` die `version` erhöhen, in `app.json` zusätzlich `android.versionCode` um 1. (Für 0.6.0 ist das schon erledigt.)
2. Bauen:
   ```bash
   npx eas-cli@latest build -p android --profile preview
   ```
3. Den Link am Ende öffnen und die APK **zuerst auf dem eigenen Handy** testen.
4. Erst danach verteilen: in der Fern-Konfiguration unter `app` die neue `latestVersion` und den Link als `downloadUrl` eintragen.

**Neue Schlüssel** (z. B. Jamendo) gehören in `src/config/secrets.ts` und zusätzlich als Umgebungsvariable zu Expo, weil der Build-Server die Datei nicht kennt:
```bash
npx eas-cli@latest env:set --name JAMENDO_CLIENT_ID --value "DEINE-ID" --environment preview --environment production --visibility sensitive
```

## Fern-Konfiguration ändern

Eine kleine öffentliche Datei auf GitHub, die alle Handys beim Start lesen: `remote-config.json` im Repository `homebeat-config`.

1. Datei auf github.com öffnen, Stift-Symbol antippen, ändern.
2. `configVersion` neu setzen, zum Beispiel auf das Datum. `schemaVersion` bleibt 1.
3. „Commit changes“. GitHub braucht bis zu fünf Minuten.
4. Prüfen: HomeBeat neu starten, dann Einstellungen → Updates. Dort steht die geladene Fassung.

| Was | Feld |
|---|---|
| Neue APK ankündigen | `app.latestVersion`, `app.downloadUrl`, `app.message` |
| Alte Versionen bei jedem Start erinnern | `app.minimumVersion` |
| Mitteilung an alle | `news` (neue `id` = wird wieder angezeigt) |
| Reihenfolge bei YouTube | `youtube.clientOrder` |
| Einen Abrufweg abschalten | `disabledAttempts`, z. B. `["yt-direct:IOS"]` |
| Eine ganze Quelle abschalten | `disabledSources`, z. B. `["hearthis"]` |

Alle Felder erklärt `remote-config.example.json`. Ist die Datei fehlerhaft (meist ein fehlendes Komma), behalten die Handys die letzte gültige. **Nie Passwörter oder Schlüssel eintragen**, die Datei ist öffentlich.

## Update-Benachrichtigung

Ab Version 0.6.0 prüft jedes Handy einmal am Tag ab 6 Uhr selbst, ob es etwas Neues gibt. Einen Server gibt es dafür nicht, du musst nichts verschicken.

| Du machst | Die Handys melden |
|---|---|
| `eas update` | „HomeBeat-Update bereit – App öffnen zum Aktivieren“ |
| `app.latestVersion` in der Fern-Konfiguration erhöhen | „Neue HomeBeat-Version … – tippen zum Herunterladen“ (öffnet `app.downloadUrl`) |

- Jede Version wird nur einmal gemeldet.
- Trag `latestVersion` erst ein, wenn `downloadUrl` auf die fertige APK zeigt. Sonst führt die Mitteilung ins Leere.
- Nach der Erlaubnis für Mitteilungen fragt HomeBeat erst, wenn es zum ersten Mal etwas zu melden gab.
- Manche Handys (Xiaomi, Huawei, teils Samsung) bremsen Apps im Hintergrund. Dann hilft in Android: HomeBeat → Akku → **Nicht eingeschränkt**. Der Hinweis beim Öffnen der App kommt in jedem Fall.

## Regelmäßig erledigen

- Alle paar Wochen „Quellen testen“ auf dem eigenen Handy.
- Den Stand sichern: `git push` lädt ihn zu GitHub. `src/config/secrets.ts` ist dort nicht dabei, davon eine eigene Kopie aufheben.
- Die Zugangsdaten für Expo und GitHub gut aufheben. **Ohne das Expo-Konto lässt sich keine neue Version bauen, die sich über die alte installieren lässt.**
