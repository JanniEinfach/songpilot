# OBS-Overlay

---

## In 30 Sekunden einrichten

1. Dashboard öffnen → Abschnitt **Overlay**
2. Layout und Look wählen, Live-Vorschau kontrollieren
3. URL kopieren
4. In OBS: **Quellen → + → Browser**
5. URL einfügen, Breite und Höhe setzen (Empfehlungen unten)
6. Fertig – die Seite ist von sich aus transparent, es braucht **kein** eigenes CSS
   und keinen Haken bei „Transparenter Hintergrund“

> Die Overlay-URL enthält ein geheimes Token. Nicht im Stream einblenden und
> nicht weitergeben. Falls es doch passiert: im Dashboard **Token neu** drücken –
> die alte URL ist danach sofort wertlos.

---

## Layouts

| Layout | Aussehen | Empfohlene Größe |
|--------|----------|------------------|
| `card` *(Standard)* | Cover, Titel, Interpret, Wunsch-von, Fortschrittsbalken, Zeit | **600 × 200** |
| `bar` | schmale Pille mit rundem Cover und Fortschrittsring | **700 × 80** |
| `text` | große Textzeile, ohne Fläche – gut über Gameplay | **800 × 120** |
| `queue` | Liste: laufender Song plus die nächsten | **400 × 320** |

```
?layout=card    ?layout=bar    ?layout=text    ?layout=queue
```

## Looks

| Theme | Beschreibung |
|-------|--------------|
| `glass` *(Standard)* | dunkles Glas mit Weichzeichner, Cover-Schimmer im Hintergrund |
| `dark` | deckend dunkel, kein Blur – sparsamste Variante |
| `light` | helle Fläche, dunkle Schrift |
| `neon` | Glow-Rand in der Akzentfarbe |

---

## Alle Parameter

| Parameter | Werte | Standard | Wirkung |
|-----------|-------|----------|---------|
| `layout` | `card` `bar` `text` `queue` | `card` | Grundform |
| `theme` | `glass` `dark` `light` `neon` | `glass` | Optik |
| `accent` | Hex (`%23ff0055` oder `ff0055`) | `#1ed760` | Fortschritt, Wunsch-von, Glow |
| `art` | `1` / `0` | `1` | Cover anzeigen |
| `progress` | `1` / `0` | `1` | Fortschritt anzeigen |
| `requester` | `1` / `0` | `1` | „Wunsch von @…“ anzeigen |
| `queue` | `0`–`10` | `0` | zusätzlich die nächsten N Songs |
| `hideIdle` | `1` / `0` | `0` | komplett ausblenden, wenn nichts läuft |
| `scale` | `0.5`–`3` | `1` | skaliert alles |
| `align` | `left` `center` `right` | `left` | Ausrichtung in der Quelle |
| `refresh` | `1000`–`15000` | `2000` | Abfrageintervall in ms |
| `marquee` | `1` / `0` | `1` | lange Titel laufen durch statt abgeschnitten |
| `radius` | `0`–`48` | `18` | Eckenrundung in px |
| `width` | `0`–`4000` | `0` | feste Breite in px; `0` = Breite der OBS-Quelle |

`#` muss in URLs als `%23` geschrieben werden. Ungültige Werte werden ignoriert
und durch den Standard ersetzt – ein kaputter Parameter macht das Overlay nie leer.

---

## Beispiele

**Dezente Leiste am unteren Rand, nur wenn Musik läuft**
```
https://<domain>/overlay/<token>?layout=bar&hideIdle=1&refresh=3000
```

**Große Karte in Markenfarbe mit den nächsten drei Songs**
```
https://<domain>/overlay/<token>?accent=%23ff2e88&queue=3
```

**Neon-Look, rechts ausgerichtet, ohne Cover**
```
https://<domain>/overlay/<token>?theme=neon&align=right&art=0
```

**Reine Textzeile fürs Gameplay-Layout**
```
https://<domain>/overlay/<token>?layout=text&hideIdle=1&scale=0.9
```

**Queue-Liste als eigene Szene-Quelle**
```
https://<domain>/overlay/<token>?layout=queue&queue=5&theme=dark
```

---

## Praxis-Tipps

**Die Größe ist stabil.** Das Overlay füllt die Browser-Quelle immer vollständig
aus. Es ändert seine Abmessungen weder beim Songwechsel noch wenn die
„Wunsch von"-Zeile fehlt – für diese Zeile bleibt der Platz reserviert. Die
Größe legst du ausschließlich über die Quellengröße in OBS fest (oder mit
`?width=` auf einen festen Pixelwert).

**Größe statt `scale`.** Die Browser-Quelle in OBS auf die Zielgröße stellen und
`scale` nur zum Feintuning nutzen – sonst wird Text unscharf.

**Ressourcen sparen.** In den Eigenschaften der Browser-Quelle
„Quelle herunterfahren, wenn nicht sichtbar“ aktivieren. Dann pollt das Overlay
nur in Szenen, in denen es wirklich zu sehen ist.

**Nicht neu laden lassen.** „Browser beim Szenenwechsel aktualisieren“ **aus**
lassen – sonst startet die Einblend-Animation bei jedem Szenenwechsel neu.

**Nur eine Quelle pro Overlay.** Das Overlay treibt gleichzeitig den Player-Sync
an. Fünf Kopien derselben URL erzeugen fünfmal so viele Aufrufe, ohne Mehrwert.
Für mehrere Szenen: **eine** Browser-Quelle anlegen und als *Quelle referenzieren*
in andere Szenen einfügen.

**Overlay zu = Queue steht?** Teilweise. Das offene Dashboard treibt den Sync
ebenfalls an. Ist beides zu, springt nur noch der Cron ein – und der läuft auf
Vercel Hobby nur **einmal täglich** (feinere Ausdrücke lehnt Vercel beim Deploy
ab). Wenn du ohne Overlay und ohne Dashboard streamst, richte den externen
Aufruf von `/api/cron/sync` ein, siehe [DEPLOY.md](DEPLOY.md) Abschnitt 6.

**Was, wenn Spotify nicht läuft?** Das Overlay zeigt statt eines leeren Kastens
den Grund: „Kein aktives Spotify-Gerät“, „Spotify Premium erforderlich“ oder
„Spotify ist nicht verbunden“. Mit `hideIdle=1` bleibt es dabei unsichtbar.

---

## Eigenes Design

Zwei Wege:

**A) Custom CSS in OBS.** Die Klassen sind stabil und dokumentiert:

```css
/* Titel größer und in eigener Schrift */
.ov-title { font-size: 1.4rem; font-family: 'Bebas Neue', sans-serif; }

/* Fläche komplett entfernen, nur Text */
.ov-card { background: none; border: none; box-shadow: none; backdrop-filter: none; }

/* Cover rund */
.ov-art { border-radius: 50%; }

/* Fortschrittsbalken dicker */
.ov-progress__track { height: 6px; }
```

Weitere Klassen: `.ov-root` `.ov-artist` `.ov-requester` `.ov-bar` `.ov-text`
`.ov-queue` `.ov-queue__item` `.ov-idle` – siehe
`src/app/overlay/[token]/overlay.css`.

**B) Eigenes Widget.** Der Endpunkt liefert JSON mit CORS für alle Ursprünge:

```
GET https://<domain>/api/overlay/<token>/state
```

```json
{
  "channel": { "name": "TestStreamer", "login": "teststreamer" },
  "enabled": true,
  "isPlaying": true,
  "fetchedAt": 1757700000000,
  "progressMs": 84000,
  "current": {
    "id": "4cOdK2wGLETKBW3PvgPWqT",
    "title": "One More Time",
    "artist": "Daft Punk",
    "album": "Discovery",
    "cover": "https://i.scdn.co/image/...",
    "durationMs": 320357,
    "explicit": false,
    "requestedBy": "chatterin",
    "source": "chat"
  },
  "queue": [ { "id": "...", "title": "...", "artist": "...", "requestedBy": "..." } ],
  "queueLength": 4,
  "device": "Wohnzimmer",
  "volume": 70,
  "error": null
}
```

Für den Fortschritt `progressMs` plus die eigene Empfangszeit verwenden (nicht
`fetchedAt` gegen die lokale Uhr rechnen – Uhren driften).
Der Aufruf treibt gleichzeitig den Player-Sync an; unter 1 Sekunde Intervall
bringt nichts, weil der Zustand serverseitig 3,5 s gecacht wird.
