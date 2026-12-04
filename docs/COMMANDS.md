# Chat-Befehle

Der Prefix ist pro Kanal einstellbar (Standard `!`). Erlaubt sind
`!` `?` `$` `+` `~` `#` `.` `-` – die Auswahl ist absichtlich klein, weil der
EventSub-Handler anhand dieser Zeichen filtert, bevor er die Datenbank anfasst.

Unbekannte Befehle werden **stillschweigend ignoriert**: in den meisten Kanälen
laufen weitere Bots mit demselben Prefix, und „unknown command“-Spam hilft niemandem.

---

## Für Zuschauer

### `!sr <song>`
Aliase: `!songrequest` · `!request` · `!songwunsch` · `!addsong`

Nimmt jede dieser Formen:

```
!sr daft punk one more time                          Freitextsuche
!sr Daft Punk - One More Time                        Artist - Titel  (treffsicherer)
!sr One More Time by Daft Punk                        Titel by Artist

Links - egal von welchem Dienst:
!sr https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT
!sr https://music.apple.com/de/album/kitchen/1443108897?i=1443109064
!sr https://www.youtube.com/watch?v=dQw4w9WgXcQ
!sr https://youtu.be/dQw4w9WgXcQ
!sr https://music.youtube.com/watch?v=dQw4w9WgXcQ
!sr https://www.deezer.com/de/track/3135556
!sr https://soundcloud.com/forss/flickermood
!sr https://tidal.com/browse/track/77822794
!sr https://artist.bandcamp.com/track/song-name
!sr spotify:track:4cOdK2wGLETKBW3PvgPWqT
```

### Wie Links von anderen Diensten funktionieren

Abgespielt wird immer über den Dienst, den der Kanal verbunden hat (aktuell
Spotify). Ein Link von woanders wird deshalb zuerst über die **öffentliche
Schnittstelle des Ursprungsdienstes** in Titel und Interpret aufgelöst und
dann hier gesucht:

| Dienst | Quelle | Schlüssel nötig |
|--------|--------|-----------------|
| Apple Music | iTunes Lookup API | nein |
| YouTube / YouTube Music | oEmbed | nein |
| Deezer | öffentliche API | nein |
| SoundCloud | oEmbed | nein |
| Tidal, Bandcamp, Amazon Music | OpenGraph der Seite | nein |

**Damit nicht der falsche Song landet**, wird nicht einfach der erste Treffer
genommen. Jeder Kandidat wird bewertet – Titel, Interpret und vor allem die
**Spieldauer** aus dem Ursprungsdienst. Dieselbe Aufnahme ist praktisch immer
sekundengenau gleich lang, ein Remix oder eine Live-Fassung fast nie.

Bei YouTube wird der Videotitel zusätzlich von Beiwerk befreit:
`Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)` wird zu
Interpret `Rick Astley` und Titel `Never Gonna Give You Up`. Zusätze, die den
Song identifizieren – `(Remix)`, `(feat. …)`, `(Live)`, `(Radio Edit)` –
bleiben dabei erhalten.

Aus Sicherheitsgründen ruft der Server ausschließlich Adressen bekannter
Musikdienste ab, auch nach Weiterleitungen. Alles andere wird nie abgerufen,
sondern als Suchtext behandelt.

Album-, Playlist- und Interpreten-Links werden mit einer Erklärung abgelehnt:
es muss ein einzelner Song sein.

**Antworten**

| Fall | Antwort (Deutsch) |
|------|-------------------|
| Erfolg, Queue war leer | `✅ "Titel" – Artist läuft als nächstes! [@user]` |
| Erfolg | `✅ "Titel" – Artist ist auf Platz 3 (ca. 7 min). [@user]` |
| Cooldown | `@user, noch 18s Cooldown. ⏳` |
| Limit erreicht | `@user, du hast schon 2 Song(s) in der Queue.` |
| Queue voll | `Die Queue ist voll (30 Songs).` |
| Duplikat | `"Titel" lief gerade erst oder liegt schon in der Queue. 🔁` |
| Zu lang | `"Titel" ist 9:41 lang – erlaubt sind max. 7:00. ✂️` |
| Explicit gesperrt | `"Titel" ist als Explicit markiert und hier nicht erlaubt. 🔞` |
| Gesperrt | `"Titel" steht auf der Sperrliste. 🚫` |
| Nicht verfügbar | `"Titel" ist in dieser Region nicht abspielbar. 🌍` |
| Kein Gerät | `Auf keinem Gerät läuft Spotify – @streamer, bitte Spotify starten. 🔌` |
| Requests aus | `Song-Requests sind gerade aus. 🚫` |

### `!song`
Aliase: `!np` · `!nowplaying` · `!current` · `!läuft` · `!laeuft`

```
🎧 Läuft: "One More Time" – Daft Punk (1:24/5:20) · Wunsch von @chatterin
```

### `!queue`
Aliase: `!q` · `!songs` · `!warteschlange`

Zeigt die nächsten fünf Einträge und wie viele darüber hinaus warten.

### `!mysongs`
Aliase: `!meinesongs` · `!meinsong` · `!mysong`

Eigene Wünsche mit ihrer Position in der Queue.

### `!wrongsong`
Aliase: `!oops` · `!unrequest` · `!removesong` · `!srremove`

Nimmt den **eigenen letzten, noch nicht laufenden** Wunsch zurück. Funktioniert,
weil die Queue bei uns liegt und nicht bei Spotify.

### `!voteskip`
Aliase: `!vs` · `!skipvote`

Eine Stimme pro Zuschauer pro Song. Bei Erreichen der Schwelle
(`vote_skip_votes`, Standard 5) wird übersprungen. Mods überspringen sofort.
Läuft etwas, das nicht aus der Queue kommt (eigene Playlist des Streamers), ist
Vote-Skip nicht möglich.

### `!playlist`
Aliase: `!pl` · `!spielliste` · `!streamplaylist`

Zeigt die Stream-Playlist mit Name, Anzahl gesammelter Songs und Spotify-Link:

```
📀 Stream-Playlist "JanniEinfach – Stream 13.09.2026" (24 Songs): https://open.spotify.com/playlist/…
```

Ist das Sammeln gerade pausiert, sagt die Antwort das dazu. Gibt es keine
Playlist, kommt ein kurzer Hinweis statt eines toten Links.

### `!lastsong`
Aliase: `!prevsong` · `!davor`

### `!srhelp`
Aliase: `!songhelp` · `!srcommands` · `!musikhilfe`

Kurzhilfe, für Mods mit zusätzlicher Zeile.

---

## Für Mods und den Streamer

Mod-Befehle dürfen nutzen: der **Broadcaster**, **Twitch-Moderatoren** und
**Vertraute** – Zuschauer, die der Streamer eigens freigeschaltet hat, ohne
ihnen Twitch-Moderationsrechte zu geben (siehe unten).

Alle drei umgehen **alle** Limits: Cooldown, Requests pro Person,
Queue-Länge, Duplikat-Sperre, Songlänge, Explicit-Filter und Sperrlisten.

### `!skip`
Aliase: `!next` · `!ueberspringen`

Wichtig ist die Reihenfolge: erst wird der nächste eigene Song in die
Spotify-Queue geschoben, dann geskippt – sonst springt Spotify in die eigene
Playlist und die Queue wird übergangen.

### `!play` / `!pause`
Aliase: `!resume` · `!weiter` · `!stop`

### `!volume <0-100>`
Aliase: `!vol` · `!lautstärke` · `!lautstaerke`
**Standardmäßig deaktiviert** – im Dashboard freischalten.

### `!sron` / `!sroff` / `!srtoggle`
Schaltet Song-Requests an oder aus. Wirkt sofort und ist auch im Dashboard sichtbar.

### `!clearqueue`
Aliase: `!srclear` · `!queueclear`

### `!srblock <song>`
Aliase: `!blocksong` · `!bansong`

```
!srblock Deepthroat cupcakKe         Song suchen und sperren (wie bei !sr)
!srblock https://open.spotify.com/track/…   Song per Link sperren - jeder Dienst geht
!srblock song                        laufenden Song sperren
!srblock artist CupcakKe             Interpret sperren (Name oder Spotify-Link)
!srblock artist                      ersten Interpreten des laufenden Songs sperren
!srblock user pöbler123              Zuschauer sperren
!srblock word nightcore              Wortfilter auf Titel und Interpret
```

Die Art vorne (`song`, `artist`, `user`, `word`) ist freiwillig. Ohne sie ist
alles hinter dem Befehl der Suchtext für einen Song – genau so, wie man es bei
`!sr` tippen würde. Deutsche Arten funktionieren ebenfalls: `künstler`,
`nutzer`, `wort`.

**Was dabei passiert**

- Die Antwort nennt, was tatsächlich gesperrt wurde:
  `🚫 "Deepthroat" – CupcakKe ist gesperrt.` Landet die Suche beim falschen
  Song, sieht man es sofort und nimmt es mit `!srunblock` zurück.
- Ein gesperrter Song gilt für **jede Veröffentlichung**. Derselbe Song liegt
  bei Spotify als Single, auf dem Album und in der Deluxe-Ausgabe – jedes Mal
  mit einer anderen ID. Gemerkt werden deshalb Titel und Interpret, nicht die
  ID; Zusätze wie `(Remastered)` oder `- Radio Edit` spielen keine Rolle.
- Wartende Wünsche, die unter die neue Sperre fallen, fliegen aus der Queue.
  Die Antwort sagt, wie viele es waren. Der eine Song, der schon bei Spotify
  liegt, lässt sich dort nicht mehr entfernen – dafür gibt es `!skip`.
- Findet Spotify nichts, wird **nichts** gesperrt, und die Antwort sagt das.

Ein Wortfilter (`word`) greift auf Titel **und** Interpret und ist bewusst
grob: `nightcore` sperrt alles, in dem das Wort vorkommt.

### `!srunblock <eintrag>`
Alias: `!unbansong`

```
!srunblock Deepthroat cupcakKe       dieselben Worte wie beim Sperren
!srunblock cupcakke                  Interpret
!srunblock user pöbler123            Zuschauer
!srunblock word nightcore            Wortfilter
```

Auch hier ist die Art freiwillig. Passen mehrere Einträge auf die Eingabe,
fragt SongPilot nach, statt zu raten. Wortfilter und Zuschauer werden nur bei
genauer Übereinstimmung entfernt.

### `!playlistneu` · `!playliston` · `!playlistoff`
Aliase: `!playlistnew` · `!newplaylist` · `!plneu` · `!plon` · `!ploff`

| Befehl | Wirkung |
|--------|---------|
| `!playlistneu` | legt sofort eine frische Playlist an (mit Datum im Namen) und sammelt ab jetzt dort |
| `!playliston` | Sammeln fortsetzen |
| `!playlistoff` | Sammeln pausieren – die Playlist bleibt erhalten |

Praktisch, wenn mitten im Stream das Thema wechselt: `!playlistneu`, und der
zweite Teil landet in einer eigenen Playlist.

### `!srlimit <key> <zahl>`
Alias: `!srset`

| key | Einstellung | Bereich |
|-----|-------------|---------|
| `user` | Requests pro Zuschauer | 0–50 (0 = unbegrenzt) |
| `queue` | maximale Queue-Länge | 0–500 (0 = unbegrenzt) |
| `cooldown` | Cooldown in Sekunden | 0–3600 |
| `length` | maximale Songlänge in Sekunden | 30–3600 |
| `duplicate` | Duplikat-Sperre in Minuten | 0–10080 |
| `votes` | Stimmen für Vote-Skip | 1–1000 |

```
!srlimit user 3
!srlimit cooldown 60
!srlimit length 360
```

---

## Channel Points statt Command

Im Dashboard aktivierbar. Eine Belohnung mit **„Zuschauer muss Text eingeben“**
anlegen; der eingegebene Text wird wie ein `!sr`-Argument behandelt.

Unterschiede zum Chat-Request:
- **Priorität 10** – landet vor normalen Wünschen
- **Limits werden umgangen** – bezahlt ist bezahlt
- **Punkte kommen nicht von selbst zurück**, wenn der Wunsch abgelehnt wird.
  Die Absage steht im Chat; die Einlösung lehnt der Streamer in Twitch unter
  *Belohnungsanfragen* ab, dann bekommt der Zuschauer seine Punkte wieder.
  Die Belohnung dafür **ohne** „Warteschlange für Belohnungsanfragen
  überspringen“ anlegen.

  Hintergrund: Twitch lässt eine App Einlösungen nur abschließen, wenn sie die
  Belohnung selbst angelegt hat und das Recht `channel:manage:redemptions`
  besitzt. Beides ist hier bisher nicht der Fall – der Code dafür liegt bereit
  (`resolveRedemption`) und greift, sobald SongPilot die Belohnung selbst
  anlegt.

Optional lässt sich eine einzelne Belohnung auswählen; ohne Auswahl gilt jede
Belohnung mit Texteingabe.

### `!srtrust <name>` · `!sruntrust <name>` · `!srtrusted`
Aliase: `!trust` · `!vertrauen` · `!untrust` · `!entziehen` · `!vertraute`

```
!srtrust musikfan42        schaltet frei
!sruntrust musikfan42      entzieht wieder
!srtrusted                 zeigt, wer freigeschaltet ist
```

⚠️ **`!srtrust` und `!sruntrust` dürfen nur echte Twitch-Moderatoren und der
Broadcaster.** Vertraute selbst können *keine* weiteren Vertrauten ernennen –
sonst ließe sich eine einmal vergebene Freischaltung beliebig weiterreichen
und der Streamer verlöre die Kontrolle darüber, wer seine Musik steuert.

`!srtrusted` darf jede:r mit Mod-Rechten, auch Vertraute – eine Liste
anzusehen ist harmlos.

---

## Vertraute

Nicht jede:r, der die Musik betreuen soll, braucht Twitch-Moderationsrechte.
Mit **Vertrauten** schaltest du einzelne Zuschauer gezielt für die Mod-Befehle
von SongPilot frei – ohne dass sie timeouten, bannen oder den Streamtitel
ändern können.

Einrichten im Dashboard unter **Vertraute** oder per `!srtrust <name>`.

**Was Vertraute dürfen:** alles, was auch Mods dürfen – `!skip`, `!clearqueue`,
`!srblock`, `!srlimit`, `!sron`/`!sroff`, `!playlistneu` und so weiter. Sie
umgehen außerdem dieselben Limits wie Mods (Cooldown, Sperrlisten,
Duplikat-Sperre) und dürfen auch dann wünschen, wenn „nur Subs" eingestellt ist.

**Was Vertraute nicht dürfen:** weitere Vertraute ernennen oder entziehen.

**Wie es technisch funktioniert:** Gespeichert wird die **Twitch-User-ID**,
nicht der Name. Namen lassen sich ändern – eine Berechtigung darf dadurch weder
verschwinden noch versehentlich auf jemand anderen übergehen. Der Bot schlägt
den Status erst nach, wenn tatsächlich ein Befehl erkannt wurde, und nur bei
Leuten, die nicht ohnehin Mod sind. Fällt die Abfrage aus, gilt im Zweifel:
keine Rechte.

---

## Stream-Playlist

Jeder angenommene Songwunsch landet automatisch in einer Spotify-Playlist des
Streamers – als Rückblick auf den Stream oder zum Weiterhören.

Einrichten im Dashboard unter **Stream-Playlist**:

- **Playlist anlegen** – ein Klick, die Playlist entsteht im verbundenen
  Spotify-Konto. Nichts muss von Hand in Spotify vorbereitet werden.
- **Öffentlich sichtbar** – dann können Zuschauer sie abonnieren.
- **Vorhandene Playlist verwenden** – Link oder ID einfügen, statt eine neue
  anzulegen. Sie muss dem verbundenen Konto gehören.
- **Sammeln pausieren** – ohne die Verknüpfung zu verlieren.
- **Pro Stream eine eigene Playlist** – beim Streamstart entsteht automatisch
  eine frische mit Datum im Namen.

**Dubletten werden übersprungen.** SongPilot merkt sich, was bereits in welcher
Playlist liegt; eine Playlist mit dreimal demselben Song entsteht also nicht.
Spotify selbst würde das zulassen, und die Playlist vor jedem Hinzufügen
abzufragen wäre teuer – deshalb steht die Buchhaltung in der eigenen Datenbank.

Schlägt das Eintragen fehl, geht der Songwunsch trotzdem durch: eine nicht
geschriebene Playlist-Zeile ist ein Schönheitsfehler, ein abgelehnter Wunsch
wäre einer im Kernablauf. Wurde die Playlist in Spotify gelöscht, schaltet
SongPilot das Sammeln automatisch ab, statt bei jedem Wunsch ins Leere zu
schreiben.

---

## Rollen und Zugang

`min_role` im Dashboard:

| Einstellung | Wer darf `!sr` |
|-------------|----------------|
| `viewer` | alle |
| `subscriber` | Subs, VIPs, Mods, Broadcaster |
| `vip` | VIPs, Mods, Broadcaster |
| `moderator` | nur Mods und Broadcaster |

Subs und VIPs bekommen zusätzlich `sub_bonus_requests` Extra-Plätze
(Standard +1). Die Rollen kommen aus den Chat-Badges – es wird kein zusätzlicher
Twitch-Scope dafür gebraucht.

> `follower` ist vorgesehen, verhält sich aktuell aber wie `viewer`: Chat-Badges
> enthalten keinen Follower-Status.

---

## Sprache

`language` pro Kanal (`de` / `en`) stellt **alle** Chat-Antworten um.
Das Dashboard bleibt deutsch.
