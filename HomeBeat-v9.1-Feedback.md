# HomeBeat – v9.1: Tester-Feedback vom 18.12.2026

Ergänzt `HomeBeat-Master-Prompt.md` (v8.10) und `HomeBeat-v9.0-Plan.md`. Grundlage: Quellentests der Tester (0.2.0 und 0.3.0 vom 09.12., 0.6.0 vom 16.12.), eigener Test vom 18.12. (0.6.0) und Rückmeldungen aus dem Alltag.

**Reihenfolge:** E1 bis E3 zuerst (das Abspielen muss zuverlässig laufen), danach E4 bis E8.

## Stand 28.12.2026

**Gefundene Ursachen (am Rechner mit echten Abrufen gemessen, auf dem Handy noch zu bestätigen):**
- **Ruckeln:** Der Player (Media3) fragt den Dateianfang ohne Bereichsangabe (`Range`) ab. Genau solche Abrufe bremst YouTube auf rund 31 KB/s; mit `Range: bytes=0-` kommen mehrere MB/s. Behoben per Update: Der Player schickt die Bereichsangabe mit.
- **403 trotz PO-Token:** Welche Sorte Token ein Minter liefert, ist Zufall. Nur Minter mit 84 Zeichen langem Integritäts-Token liefern PO-Token mit 116 Zeichen, die YouTube annimmt; 120/124 Zeichen bekommen ab etwa 1 MB 403. Die App behielt einen schlechten Minter bis zu 12 Stunden. Behoben per Update: schlechte Minter werden verworfen, Vorbereitung schon beim App-Start.
- **iPhone (Befund 26.12.):** immer 120/124 Zeichen und 403. Versuch per Update: unter iOS die echte Kennung der WebView statt Chrome/Windows; Ergebnis steht aus. Hilft es nicht, wird er zurückgenommen.
- **„LIMBO RE:“ (UnknownHost):** Den Server kannte kein geprüfter DNS-Dienst, auch ohne Werbeblocker; dnsforge war wahrscheinlich nicht schuld.

**Erledigt (per Update, Commits `58034dd`, `7171858`, `8eb6522`):**
- E1: Zeiten je Schritt und Abbrüche in der Diagnose, Abbruch → derselbe Weg neu an derselben Stelle, dann der nächste; nächster Song vorbereitet; Prüfabruf nur einmal; tote Wege 10 min ausgelassen; Instanzlisten dynamisch; YouTube-Dauertest mit Tempo in KB/s; feste Zeitgrenzen je Schritt. Den Puffer des Players lässt @rntp/player nicht größer einstellen, nach dem Range-Fix ist das nicht mehr nötig.
- E2: Hörproben werden verworfen (Länge beim Auflösen und im Player, auch gegen YouTubes eigene Songlänge); alle Bereiche laufen über den StreamResolver.
- E3: Benachrichtigung verschwindet am Ende der Warteschlange, bei „Stopp“ und nach 30 min Pause.
- E4: × in allen Suchfeldern (die Bibliothek hat kein eigenes Suchfeld), letzte Suchen mit Eintrag und Bild, Feld nach Auswahl leer, „Ergebnisse für …“, Filter-Chips erst über den Ergebnissen.
- E7: SoundCloud ohne Schlüssel. Große Labels liefern dort nur Hörproben oder kopiergeschützte Fassungen; die werden ausgelassen.
- E9 Stufe 1 und 3: Ist ein YouTube-Server nicht erreichbar, nimmt die App den zweiten Server aus der Adresse, danach `redirector.googlevideo.com`; zählt nicht als „Weg tot“; Hinweis in der Diagnose.
- E8: Änderungsverlauf ergänzt.

**Entscheidungen des Nutzers (28.12.):**
- E9 Stufe 2 (eigene DNS-over-HTTPS-Abfrage): **gestrichen**.
- Punkt 7 (eigener Webserver als Abspielweg): **zurückgestellt**, bleibt offener Punkt (Grund: YouTube-Songs ohne doppelten Abruf in den Hör-Cache).
- E5 und E6: kommen mit der Songerkennung (`HomeBeat-v9.2-Songerkennung.md`) in die Test-APK.

**Offen:** E5 Android Auto, E6 DLNA (inkl. Bereichsangabe beim Abruf von YouTube), beide in der Test-APK 0.7.0. „YTMUSIC gescheitert nach 94 s“ ist nicht geklärt (vermutlich hielt Android die App an; die Fehlerdetails vermerken das jetzt).

---

## Befund aus den Quellentests

- **YouTube hängt an einem einzigen Weg.** Nur `yt-direct:YTMUSIC` funktioniert noch. ANDROID_VR und TV: „LOGIN_REQUIRED“, IOS: 403, WEB_EMBEDDED: nicht verfügbar.
- **Der frische PO-Token versagt seit 0.6.0.** Am 09.12. ging `yt-direct:frisch` noch (0.2.0 und 0.3.0), am 16.12. kam 403 trotz PO-Token, am 18.12. wurde er übersprungen.
- **Die Ausweichwege sind tot.** Invidious ging am 09.12. und 16.12. noch auf Instanz 0, am 18.12. auf keiner. Piped: alle drei Instanzen fallen aus (403 bzw. Server gibt es nicht mehr: `pipedapi.nosebs.ru`, `piped-api.privacy.com.de`). Fällt YTMUSIC mitten im Song aus, bleibt für YouTube-Songs praktisch nichts.
- **Der Prüfabruf liest nur die ersten 2 MB.** Ein Song kann den Test bestehen und trotzdem später abbrechen. Das passt zu „langes Laden, ständige Unterbrechungen“.
- **SoundCloud wird übersprungen („ohne Schlüssel“).** Laut Master-Prompt soll die `client_id` automatisch ermittelt werden, ein Schlüssel ist nicht nötig. Damit fehlt eine wichtige Ausweichquelle.
- **Fern-Konfiguration zeigt „2026-15-06“.** Das ist kein gültiges Datum (Monat 15). Wahrscheinlich ein Tippfehler im Feld für die Version in `homebeat-config`. Bitte prüfen und z. B. auf `2026-12-18` setzen.
- Alle anderen Quellen laufen (Audius, Jamendo, Internet Archive, Openverse, LibriVox, fyyd, Apple Podcasts, hearthis.at, JioSaavn unsigniert, Radio Browser).

---

## E1 Abspielen: langes Laden und Unterbrechungen (höchste Priorität)

- **Zuerst messen, dann ändern.** Pro Song protokollieren: Zeit für Suche bzw. Auflösung, PO-Token, Prüfabruf, Start der Wiedergabe. Dazu jeden Abbruch mitten im Song mit Zeitpunkt, Position im Song, Abrufweg, HTTP-Status und ob der Player danach selbst weitermachen konnte. Ergebnis in der Diagnose unter „Letzte Abspielfehler“ und im Bericht.
- **Ursache klären:**
  - Warum liefert der frische PO-Token seit 0.6.0 403? Was hat sich zwischen 0.3.0 und 0.6.0 am Token-Ablauf, an der WebView oder an `youtubei.js` geändert?
  - Brechen Streams nach einer bestimmten Datenmenge oder Zeit ab (Token- bzw. URL-Ablauf, Drosselung durch YouTube)?
  - Wird die Datei in einem Stück geladen? YouTube drosselt große Einzelabrufe. Bewährt ist das Laden in Blöcken (Range-Anfragen, z. B. je ca. 10 MB), wie es NewPipe macht (nur als Vorbild, kein Code übernehmen).
- **Robuster machen:**
  - Bricht ein Song mitten drin ab: an derselben Stelle über einen neuen Abruf bzw. eine andere Quelle weiterspielen, ohne Sprung an den Anfang. Erst wenn alles scheitert, gilt die Regel „anhalten statt weiterspringen“.
  - Nächsten Song in der Warteschlange schon während des aktuellen Songs vorbereiten (Adresse auflösen, PO-Token bereit), damit der Wechsel ohne Ladepause klappt.
  - Prüfabruf nicht bei jedem Song neu, wenn derselbe Weg in den letzten Minuten funktioniert hat.
  - Puffer des Players großzügiger einstellen (soweit `@rntp/player` das erlaubt).
  - Piped/Invidious: Instanzlisten wirklich dynamisch laden (offizielle Listen) und tote Server automatisch aussortieren; feste Adressen nur über die Fern-Konfiguration.
- **Diagnose verbessern:** „Quellen testen“ zusätzlich mit einem Dauertest je YouTube-Weg (z. B. 3 Minuten bzw. 10 MB am Stück, nicht nur 2 MB) und der gemessenen Ladezeit bis Wiedergabestart.

## E2 Songs auf der Startseite nur 30 Sekunden lang

- Songs aus der Startseite (Neuerscheinungen, Empfehlungen, Mixe usw.) spielen nur 30 Sekunden. Vermutlich wird eine Hörprobe (z. B. von Deezer oder Apple) als Stream abgespielt statt den Song über den StreamResolver aufzulösen.
- Regel aus dem Master-Prompt: **Hörproben werden nie als Song abgespielt.** Einträge aus Metadaten-Quellen werden immer über den StreamResolver aufgelöst.
- Zusätzlich als Sicherung: Weicht die Länge des gefundenen Streams stark von der bekannten Songlänge ab (z. B. 30 s statt 3:45), wird der Treffer verworfen und die nächste Quelle genommen.
- Prüfen, ob das auch in anderen Bereichen vorkommt (Entdecken-Kacheln, Charts, Künstlerseiten, Autoplay).
- Test: 10 Songs von verschiedenen Bereichen der Startseite bis zum Ende abspielen.

## E3 Benachrichtigung verschwindet nicht

- Im Medienbereich des Handys bleibt „HomeBeat wird ausgeführt“ mit Play-Knopf und leerem Fortschrittsbalken stehen (Screenshot vom 15.12.).
- Ursache klären: Ist das der Wiedergabe-Dienst, der nach dem Stoppen nicht beendet wird, oder ein anderer Dienst (Downloads, DLNA, Android Auto, Mitteilungen)?
- Soll-Verhalten:
  - Wiedergabe läuft oder ist pausiert → normale Benachrichtigung mit Titel, Künstler, Cover.
  - App weggewischt, Warteschlange zu Ende oder „Stopp“ → Benachrichtigung verschwindet sofort und vollständig, auch im Medienbereich.
  - Länger als ca. 30 Minuten pausiert → Benachrichtigung verschwindet (Antippen der App setzt fort).
  - Niemals eine leere Benachrichtigung ohne Titel.
- Laufende Downloads dürfen eine eigene, klar beschriftete Benachrichtigung haben, die nach dem letzten Download verschwindet.

## E4 Suche: Löschen-Knopf und letzte Suchen

- **× im Suchfeld:** Rechts im Suchfeld ein ×-Knopf, sobald Text drinsteht. Antippen leert das Feld, schließt die Vorschläge und lässt die Tastatur offen. Gilt für alle Suchfelder (Suche, Radio, Bibliothek, Lieblingskünstler).
- **Letzte Suchen speichern, was wirklich ausgewählt wurde:**
  - Antippen eines Vorschlags speichert genau diesen Eintrag (Künstler, Song, Album, Playlist, Sender) mit Bild, Name und Art – nicht die getippten Buchstaben. Beispiel: „sys“ getippt, „System of a Down“ gewählt → gespeichert wird „System of a Down · Künstler“.
  - Antippen eines Ergebnisses nach einer vollen Suche speichert ebenfalls diesen Eintrag.
  - Eine volle Suche mit Enter speichert den Suchbegriff als Text-Eintrag.
  - Nur getippte Buchstaben ohne Auswahl werden nicht gespeichert.
  - In der Liste zeigt jeder Eintrag Bild bzw. Symbol, Name und Art. Antippen öffnet direkt die Künstlerseite, das Album oder spielt den Song; Text-Einträge starten die Suche erneut.
  - Weiter gilt aus Plan v9.0 (A2): 20 Einträge, neueste oben, keine Doppelten, einzeln und komplett löschbar, nichts in der privaten Sitzung.
- **Suchfeld automatisch leeren:**
  - Nach dem Antippen eines Vorschlags wird das Feld geleert.
  - Nach einer vollen Suche bleiben die Ergebnisse stehen, darüber steht „Ergebnisse für „…““. Das Feld ist leer und bereit für die nächste Suche.
- **Filter-Chips erst nach einer Suche:** Die Chips (Alle, Songs, Künstler, Alben, Playlists, DJ-Sets & Live, Hörbücher, Podcasts) sind ausgeblendet, solange keine Suche mit Enter bestätigt wurde – also auch beim Tippen mit offenen Vorschlägen und bei den Entdecken-Kacheln. Sie erscheinen erst über den Ergebnissen einer vollen Suche und verschwinden wieder, wenn die Ergebnisse geschlossen werden.

## E5 Android Auto: Suche und mehr

- **Sprachsuche:** „Hey Google, spiele [Song/Künstler/Playlist/Sender] auf HomeBeat“ startet direkt die Wiedergabe (bester Treffer nach denselben Regeln wie in der App; Künstler → Zufallswiedergabe seiner Songs; Playlist und Lieblingssender aus der Bibliothek zuerst).
- **Suche in der Android-Auto-Oberfläche** (Lupe), Ergebnisse gruppiert nach Songs, Künstlern, Alben, Playlists, Sendern. Hinweis: Android Auto kann die Tastatur während der Fahrt sperren, die Sprachsuche geht immer.
- **Mehr Bereiche im Menü:** Kürzlich gehört, Lieblingskünstler, Mixe für dich, Charts, Radio nach Genre, Podcasts und Hörbücher weiterhören.
- **Knöpfe im Player:** Favorit (Herz), Zufallswiedergabe, Wiederholen.
- Prüfen, was `@rntp/player` bzw. der native Media3-Dienst dafür unterstützt und ob eine neue APK nötig ist. Testschritte mit der Desktop Head Unit dokumentieren.

## E6 DLNA: Verbindung bricht beim Spulen ab

- Beim Vor- oder Zurückspulen auf dem Fernseher bricht die Verbindung ab.
- Vermutung: Der Fernseher lädt die YouTube-Adresse direkt. Beim Spulen fragt er einen anderen Teil der Datei ab, und YouTube lehnt das ab (fehlender PO-Token, abgelaufene Adresse) – oder der Fernseher kann ohne passende DLNA-Angaben nicht spulen.
- Lösungsweg (prüfen):
  - Spulen über den UPnP-Befehl „Seek“ (Zeitangabe) statt die Wiedergabe neu zu starten.
  - Das Handy liefert den Ton selbst an den Fernseher aus (kleiner Server in der App im WLAN, mit Unterstützung für Teilabrufe/Range und den üblichen DLNA-Angaben wie `contentFeatures.dlna.org`). So bleiben PO-Token und Adresserneuerung beim Handy, und der Fernseher kann frei spulen.
  - Läuft eine Adresse ab, erneuert das Handy sie im Hintergrund, ohne dass der Fernseher es merkt.
- Test mit mindestens einem Fernseher: 10-mal spulen, Pause, Weiter, nächster Song.
- Sag mir, ob dafür eine neue APK nötig ist.

## E7 SoundCloud ohne Schlüssel

- SoundCloud wird derzeit ohne `SOUNDCLOUD_CLIENT_ID` übersprungen. Laut Master-Prompt soll die `client_id` automatisch ermittelt werden (aus den öffentlichen Skripten der SoundCloud-Webseite), zwischengespeichert und bei Fehlern neu geholt werden. Ein eingetragener Schlüssel bleibt optional.
- Hörproben (30 s, ohne Go+) weiter nie als ganzen Song abspielen (siehe E2).

## E9 Werbeblocker-DNS darf das Abspielen nicht verhindern

- Befund 18.12.: Mit dem DNS-Werbeblocker dnsforge (Privates DNS am Handy) war ein YouTube-Server (`rr2---sn-….googlevideo.com`) nicht auffindbar („UnknownHostException“). Alle Wege bekamen denselben Server, der Song war nicht abspielbar. Ohne den Blocker (und nach Flugmodus) ging es. Tester können solche Blocker ebenfalls nutzen.
- Lösung in Stufen:
  1. Bei „Unable to resolve host“ oder Verbindungsfehlern zu einem `googlevideo.com`-Server: Host in der Adresse gegen `redirector.googlevideo.com` tauschen und erneut versuchen. Dieser Fehler zählt nicht als „Weg tot“, und die 10-Minuten-Sperre für „frisch“ greift dabei nicht.
  2. Wenn auch das scheitert: Die App löst die Adressen der YouTube-Server selbst über eine verschlüsselte DNS-Abfrage (DNS-over-HTTPS, z. B. Cloudflare oder Google) auf, nur für YouTube-Server, am System-DNS vorbei. Prüfen, ob das ohne neue native Bibliothek geht; falls nicht, in die Test-APK (zusammen mit Punkt 7, E5, E6) aufnehmen.
  3. Die Diagnose erkennt den Fall (andere Adressen gehen, YouTube-Server nicht) und zeigt einen verständlichen Hinweis: „Ein Werbeblocker (z. B. Privates DNS) blockiert YouTube-Server. HomeBeat weicht aus; falls Songs trotzdem nicht laden, Privates DNS auf ‚Automatisch‘ stellen.“
- Test: Mit eingeschaltetem dnsforge „LIMBO RE:“ (Disembodied Tyrant) abspielen.

## E8 Was ist neu

- Alle für Nutzer sichtbaren Punkte in `changelog.ts` eintragen (kurz, einfach, mit „Neu:“, „Besser:“, „Behoben:“).

---

## Nachtrag v9.1 für ein bestehendes Projekt

> Bitte setze die Punkte aus `HomeBeat-v9.1-Feedback.md` um, ohne Funktionierendes kaputt zu machen. Lies die Datei ganz, auch den „Befund aus den Quellentests“. Reihenfolge:
>
> 1. **E1 Abspielen** zuerst: messen (Zeiten je Schritt, Abbrüche mitten im Song mit Position, Weg und HTTP-Status), Ursache für das Versagen des frischen PO-Tokens seit 0.6.0 finden, Laden in Blöcken prüfen, bei Abbruch an derselben Stelle weiterspielen, nächsten Song vorbereiten, Instanzlisten dynamisch, Dauertest in der Diagnose. Sag mir, was du als Ursache gefunden hast, bevor du große Umbauten machst.
> 2. **E2** 30-Sekunden-Hörproben: nie als Song abspielen, Längenabgleich als Sicherung, alle Bereiche prüfen.
> 3. **E3** Benachrichtigung: Ursache finden, Soll-Verhalten wie beschrieben, nie leer.
> 4. **E4** Suche: ×-Knopf in allen Suchfeldern; letzte Suchen speichern den ausgewählten Eintrag (mit Bild und Art), nicht die getippten Buchstaben; Feld nach Auswahl bzw. Suche automatisch leeren.
> 5. **E5** Android Auto: Sprachsuche, Suche, mehr Bereiche, Herz/Zufall/Wiederholen.
> 6. **E6** DLNA: Spulen ohne Abbruch (Seek-Befehl, Auslieferung über das Handy).
> 7. **E7** SoundCloud mit automatisch ermittelter `client_id`.
> 7a. **E9** Werbeblocker-DNS: Umweg über `redirector.googlevideo.com`, notfalls eigene DNS-over-HTTPS-Auflösung nur für YouTube-Server, Hinweis in der Diagnose.
> 7b. **E4 Ergänzung**: Filter-Chips in der Suche erst nach einer mit Enter bestätigten Suche anzeigen.
> 8. **E8** `changelog.ts`, `CLAUDE.md` ergänzen, Tests, `npx tsc --noEmit`, committen.
>
> Liefere alles, was ohne neue native Bibliothek geht, zuerst per `eas update` aus (E1–E4, E7 vermutlich). Was eine neue APK braucht (vermutlich Teile von E5 und E6), bündle in eine Version und sag mir vorher Bescheid. Am Ende eine Liste: erledigt, offen, per Update oder neue APK.
>
> **Android Auto (E5) und DLNA (E6) teste ich selbst, bevor sie an die Nutzer gehen.** Gib diese Teile nicht von dir aus frei: kein `eas update` mit E5/E6-Änderungen für die Tester und keine Änderung an `latestVersion`/`downloadUrl` in der Fern-Konfiguration. Wenn E5/E6 per Update gehen würden, baue sie so, dass sie ohne Freigabe nicht bei den Testern ankommen (z. B. eigener Kanal oder Schalter in der Fern-Konfiguration, standardmäßig aus), und sag mir, wie ich sie auf meinem Handy teste. Braucht es eine neue APK, baue sie nur auf mein Kommando als Testversion für mich. Erst wenn ich „freigeben“ schreibe, geht es an die Nutzer.
