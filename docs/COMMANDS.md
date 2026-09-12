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

Nimmt drei Eingabeformen:

```
!sr daft punk one more time                          Freitextsuche
!sr Daft Punk - One More Time                        Artist - Titel  (treffsicherer)
!sr One More Time by Daft Punk                        Titel by Artist
!sr https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT
!sr https://open.spotify.com/intl-de/track/...?si=... Sprachpräfix und si werden ignoriert
!sr spotify:track:4cOdK2wGLETKBW3PvgPWqT
!sr 4cOdK2wGLETKBW3PvgPWqT                            nackte Track-ID
```

`Artist - Titel` und `Titel by Artist` werden in Spotify-Feldsuchen übersetzt
(`track:"…" artist:"…"`) – das trifft deutlich zuverlässiger als reine
Volltextsuche. Findet das nichts, wird automatisch nochmal als Volltext gesucht.

Album-, Playlist- und Artist-Links werden mit einer Erklärung abgelehnt: es muss
ein einzelner Track sein.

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

### `!lastsong`
Aliase: `!prevsong` · `!davor`

### `!srhelp`
Aliase: `!songhelp` · `!srcommands` · `!musikhilfe`

Kurzhilfe, für Mods mit zusätzlicher Zeile.

---

## Für Mods und den Streamer

Mods und der Broadcaster umgehen **alle** Limits: Cooldown, Requests pro Person,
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

### `!srblock <art> [wert]`
Aliase: `!blocksong` · `!bansong`

```
!srblock song                laufenden Song sperren
!srblock artist              Interpret des laufenden Songs sperren
!srblock user pöbler123      Zuschauer sperren
!srblock word nightcore      Wortfilter auf Titel und Interpret
```

Ohne Wert beziehen sich `song` und `artist` auf das, was gerade läuft.
Deutsche Arten funktionieren ebenfalls: `künstler`, `nutzer`, `wort`.

### `!srunblock <art> <wert>`
Alias: `!unbansong`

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
- **Punkte kommen zurück**, wenn der Wunsch abgelehnt wird (Einlösung wird auf
  `CANCELED` gesetzt)

Optional lässt sich eine einzelne Belohnung auswählen; ohne Auswahl gilt jede
Belohnung mit Texteingabe.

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
