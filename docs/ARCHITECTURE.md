# Architektur

Dieses Dokument erklärt die drei Entscheidungen, aus denen sich fast alles andere
ergibt – und die Stellen, an denen die Realität von Twitch und Spotify das Design
bestimmt hat.

---

## 1. Chat ohne Dauerverbindung: EventSub-Webhooks

**Das Problem.** Klassische Twitch-Bots halten eine IRC-Verbindung offen. Auf
Vercel gibt es keinen Prozess, der das könnte – Funktionen leben Sekunden.

**Die Lösung.** Twitch EventSub liefert `channel.chat.message` per HTTP-Webhook.
Jede Chat-Nachricht kommt als POST auf `/api/twitch/eventsub`.

```
Zuschauer tippt  →  Twitch  →  POST /api/twitch/eventsub  →  Command-Router
                                     ↓
                              Antwort per Helix
                              POST /helix/chat/messages
```

Kein IRC, kein Worker, kein Server.

### Ablauf im Handler
`src/app/api/twitch/eventsub/route.ts`

1. **Rohbody lesen.** Die Signatur gilt für die Bytes, nicht für geparstes JSON.
2. **Broadcaster-ID herausfischen** (`peekBroadcasterId`), um das Kanal-Secret
   auszuwählen. Dieser Wert wird ausschließlich zur Schlüsselauswahl benutzt –
   was danach als echt gilt, entscheidet die Signatur.
3. **HMAC prüfen** über `message-id + timestamp + body`, plus 10-Minuten-Fenster
   gegen Replays (`src/lib/twitch/verify.ts`).
4. **Billiger Vorfilter.** Beginnt der Text nicht mit einem der erlaubten
   Prefix-Zeichen, wird sofort `204` zurückgegeben – **vor** dem ersten
   DB-Zugriff. Das ist der Hebel, der große Kanäle bezahlbar macht: Twitch kann
   nicht serverseitig filtern, also filtern wir so früh wie möglich. Deshalb ist
   `command_prefix` auch auf eine kleine Zeichenmenge beschränkt.
5. **Sofort antworten, dann arbeiten.** `after()` aus `next/server` führt die
   eigentliche Verarbeitung nach der Response aus. Twitch erwartet eine schnelle
   Antwort und wiederholt sonst.
6. **Idempotenz.** Die `twitch-eventsub-message-id` landet in `processed_events`
   (Unique-Key). Eine Wiederholung wird verworfen, statt den Song zweimal
   einzureihen.

### Ein Secret pro Kanal, ohne Speicherung
```
secret = HMAC-SHA256(TWITCH_EVENTSUB_SECRET, "eventsub:" + broadcasterUserId)[0..64]
```
Deterministisch ableitbar, also nichts zusätzlich zu speichern – und ein einzelnes
geleaktes Kanal-Secret gibt keinen Zugriff auf andere Kanäle.

### Warum der Broadcaster den Chat liest
Die Subscription nutzt `condition: { broadcaster_user_id: X, user_id: X }`.
Wenn beide gleich sind, genügt das `user:read:chat` des Streamers selbst – es
braucht keinen separaten Bot-Account und keine Moderatorrechte. Antworten gehen
standardmäßig ebenfalls über den Streamer-Account (`user:write:chat`).
Wer einen eigenen Bot-Account will, kann ihn hinterlegen; dafür sind
`user:bot` / `channel:bot` schon beim Login mit im Scope-Set.

### Alternative für Großkanäle
`worker/index.mjs` liest den Chat **anonym** per IRC (`justinfan…`, kein Token),
filtert lokal auf den Prefix und ruft `POST /api/bot/command` auf. Damit kostet
Chat keine Invocations mehr, und der Worker bekommt trotzdem nie ein Secret von
Twitch oder Spotify zu sehen. Genau einen der beiden Wege verwenden.

---

## 2. Die Queue liegt bei uns, nicht bei Spotify

**Das Problem.** Die Spotify-API kennt `POST /me/player/queue` zum Hinzufügen –
aber **kein Entfernen und kein Umsortieren**. Wer jeden Wunsch sofort
weitergibt, kann `!wrongsong`, „vorziehen“ und `!clearqueue` nur vortäuschen.

**Die Lösung: Modus `managed` (Standard).**
`queue_items` in Postgres ist die Wahrheit. An Spotify geht immer nur **genau ein**
Song im Voraus – sobald der laufende spielt, liegt der nächste dort bereit.

Früher wurde erst kurz vor Songende übergeben. Das setzte voraus, dass in genau
diesem Fenster jemand nachsieht; lief kein Overlay und schrieb niemand im Chat,
endete der Song ins Leere. Der Preis der jetzigen Lösung: der eine bereits
übergebene Song lässt sich nicht mehr zurückholen. Alles dahinter bleibt frei
bearbeitbar.

```
Status-Lebenslauf eines Eintrags:

queued ──(sobald Platz ist)───▶ pushed ──(Spotify wechselt)──▶ playing ──▶ played
   │                               │                              │
   └── removed (!wrongsong,        └── skipped (Streamer hat      └── skipped (!skip)
       Dashboard, clearqueue)          manuell weitergedrückt)
```

Der Modus `direct` gibt jeden Wunsch sofort weiter. Reaktionsschneller, aber danach
in Spotify unveränderlich – bewusst als Option, nicht als Standard.

### Der Herzschlag
`src/lib/player/sync.ts` · `syncChannel()`

Aufgerufen von drei Seiten:
- **OBS-Overlay**, alle ~2 s, solange es offen ist → der Normalfall
- **Dashboard**, solange es offen ist (der LivePoller rendert neu, die Seite
  ruft `syncChannel` mit derselben Frischhaltegrenze auf)
- **Vercel-Cron**, als Netz

Was dabei passiert:

1. Snapshot aus `now_playing` lesen. Jünger als 3,5 s → direkt zurückgeben.
   **Dadurch entkoppelt die Overlay-Frequenz von der Spotify-Last:** zehn offene
   Overlays erzeugen nicht zehnmal so viele Spotify-Aufrufe.
2. `GET /me/player` abrufen – gleichzeitig mit dem Abgleich des Live-Status.
3. Trackwechsel erkennen → `sp_advance()` schließt den alten Eintrag ab und hebt
   den übergebenen auf `playing`.
4. Ist ein Eintrag `pushed`, läuft aber nicht und ist auch nicht mehr in
   `GET /me/player/queue`, hat der Streamer manuell weitergedrückt → `skipped`.
   Diese Nachfrage läuft **nicht bei jedem Abgleich**, sondern nur, wenn sich
   seit der letzten Antwort etwas geändert haben kann: der Track hat gewechselt,
   ein anderer Song wurde übergeben, oder eine Minute ist um
   (`src/lib/player/queue-check.ts`).
5. Liegt noch kein Song bei Spotify und wartet einer → übergeben. Spotify hat
   damit immer genau einen Song im Voraus und spielt von selbst weiter, auch
   wenn eine Weile niemand nachsieht.
6. Snapshot schreiben.

Antwortet Spotify mit `204` (kein aktives Gerät), wird der Push-Versuch gespart
und stattdessen ein verständlicher Hinweis ins Overlay geschrieben.

### Fortschrittsbalken ohne Dauer-Polling
Der Server liefert `progressMs` plus Zeitstempel. Das Overlay rechnet lokal weiter
und nutzt die **Client**-Empfangszeit als Basis – so spielt eine abweichende Uhr
im OBS-Rechner keine Rolle. Animiert wird `transform: scaleX()`, nicht `width`,
damit die Arbeit im Compositor bleibt.

---

## 3. Race Conditions gehören in die Datenbank

**Das Problem.** Chat ist bursty. Zehn Zuschauer können in derselben Millisekunde
`!sr` tippen, und Vercel startet dafür zehn parallele Instanzen. Ein
„erst `SELECT count`, dann `INSERT`“ im Anwendungscode unterläuft jedes Limit.

**Die Lösung.** Alle Prüfungen laufen in `sp_enqueue()` – einer plpgsql-Funktion
unter `pg_advisory_xact_lock(hash(channel))`, also atomar in einer Transaktion:

| Prüfung | Rückgabe |
|---------|----------|
| Duplikat (läuft / wartet / lief kürzlich) | `duplicate` |
| Queue voll | `queue_full` + Limit |
| Requests pro Zuschauer erschöpft | `user_limit` + Limit |
| Cooldown aktiv | `cooldown` + Restsekunden |
| alles in Ordnung | `ok` + `item_id` + `queue_position` |

Genauso abgesichert:
- `sp_claim_next()` reserviert höchstens einen Song zur Übergabe. Scheitert der
  Spotify-Aufruf, nimmt `revertToQueued()` die Reservierung zurück – kein Song
  geht verloren.
- `sp_vote_skip()` nutzt `on conflict do nothing`: eine Stimme pro Zuschauer.
- **Token-Refresh** verwendet eine Sperre über ein bedingtes `UPDATE` (in Postgres
  atomar). Twitch invalidiert beim Rotieren das alte Refresh-Token – zwei parallel
  refreshende Instanzen würden sich gegenseitig aussperren.

> Die Spalte heißt `queue_position`, nicht `position`: `position` ist in Postgres
> ein reserviertes Wort und in `RETURNS TABLE` nicht erlaubt. Aufgefallen ist das
> im Integrationstest gegen echtes Postgres, nicht im Code-Review.

---

## Datenfluss eines Song-Requests

```
!sr daft punk - one more time
        │
        ▼
EventSub-Webhook ── Signatur ── Prefix-Filter ── Idempotenz
        │
        ▼
dispatchMessage()          Prefix, Command-Alias, Mod-Rechte
        │
        ▼
addRequest()               src/lib/bot/request.ts
        ├─ 1 aktiv? Spotify verbunden? live? Mindestrolle erfüllt?
        ├─ 2 Sperrliste laden          ┐ gleichzeitig –
        ├─ 3 Track bei Spotify finden  ┘ beide brauchen nichts voneinander
        ├─ 4 Zuschauer gesperrt? Länge, Explicit, Sperrliste, Region
        ├─ 5 sp_enqueue()  ← alle Limits atomar
        └─ 6 Antwort mit Position und geschätzter Wartezeit
        │
        ▼
replyInChat()              Helix, als Reply auf die Nachricht
        │
        ▼
Nacharbeit                 erst jetzt, die Antwort ist schon draußen:
        ├─ Position 1 → sofort synchronisieren (Song startet direkt)
        └─ optional: Stream-Playlist
```

Die Songsuche selbst (`src/lib/bot/resolve.ts`) teilen sich `!sr`, `!srblock`
und `!srunblock` – damit `!srblock x` denselben Song sperrt, den `!sr x`
einreihen würde.

**Erst antworten, dann aufräumen.** Befehle melden Arbeit, die die Antwort nicht
aufhalten soll, über `ctx.defer()` an. Der Router schickt zuerst die
Chat-Antwort und wartet danach auf alles Angemeldete. Abgewartet wird es
trotzdem – sonst friert die Laufzeitumgebung die Funktion ein, bevor es fertig
ist.

Derselbe Pfad wird von Channel-Points-Einlösungen (Priorität 10, Limits umgangen)
und vom Dashboard benutzt – damit es
keine zweite Regelwelt gibt, die auseinanderlaufen kann.

---

## Sicherheitsmodell

| Ebene | Maßnahme |
|-------|----------|
| **Tokens** | AES-256-GCM mit frischem 96-Bit-IV pro Wert. Format `v1.<iv>.<tag>.<ct>`. Manipulation schlägt beim Entschlüsseln fehl (AEAD). |
| **Datenbank** | Nur der Server, nur mit Service-Role-Key. RLS auf allen Tabellen **aktiv und ohne Policies** → `anon`/`authenticated` sehen nichts, selbst wenn der anon-Key leakt. Zusätzlich `revoke all`. |
| **Session** | HS256-JWT im `httpOnly`-Cookie, `SameSite=Lax`, `Secure` bei HTTPS. Direkt auf WebCrypto umgesetzt, damit dieselbe Datei in der Edge-Middleware läuft. |
| **Webhook** | HMAC-Signatur + Replay-Fenster + Idempotenz-Tabelle. |
| **Overlay** | Zufälliges 32-Byte-Token in der URL, im Dashboard rotierbar. Der Endpunkt liefert nur Titel, Interpret, Cover und Wunschnamen. |
| **Interne API** | `INTERNAL_API_SECRET` im Header, laufzeitkonstant verglichen. |
| **Cron** | `CRON_SECRET` als Bearer, laufzeitkonstant verglichen. |
| **Eingaben** | Chat-Text wird von Steuer- und Zero-Width-Zeichen befreit; Overlay-Parameter hart validiert (Farben nur als Hex – sie landen in inline-styles); Einstellungen per zod **und** per Check-Constraint in der DB. |
| **Autorisierung** | Jede Server Action lädt den Kanal aus der Session und filtert Queries darauf. Fremde IDs greifen ins Leere. |
| **Browser** | nonce-basierte CSP aus der Middleware, HSTS, `nosniff`, `X-Frame-Options: SAMEORIGIN`, restriktive `Permissions-Policy`. |
| **Logs** | `src/lib/util/log.ts` ersetzt alles, was nach Token, Secret oder Overlay-Token aussieht, durch `[redacted]`. |

---

## Datenmodell

```
channels ──1:1── channel_settings
    │
    ├──1:n── queue_items ──1:n── skip_votes
    ├──1:1── now_playing
    ├──1:n── blocklist
    └──1:n── eventsub_subscriptions

processed_events   (Idempotenz, TTL 6 h)
oauth_states       (CSRF, TTL 30 min)
```

`queue_items` ist gleichzeitig Queue **und** Historie – Statistik und
Duplikaterkennung greifen auf dieselben Zeilen zu, ohne zweite Tabelle.

---

## Warum kein Supabase Realtime?

Wäre elegant, verlangt aber pro Client ein Auth-Token mit passender RLS-Policy.
Da öffentliche Rollen bewusst gar keinen Datenzugriff haben, müsste dafür eine
zweite, aufgeweichte Zugriffsschicht her. Der Overlay-Endpunkt liefert stattdessen
in einem Aufruf Zustand **und** treibt den Player-Sync an – ein Weg, ein Secret,
keine zusätzliche Policy-Fläche. Wenn später Realtime dazukommt, ist der
Schnittpunkt genau ein Endpunkt.

---

## Bekannte Grenzen

| Grenze | Warum | Umgang |
|--------|-------|--------|
| Spotify Premium nötig | API-Vorgabe für Wiedergabesteuerung | Im Dashboard wird der Tarif angezeigt und gewarnt |
| 25 Nutzer pro Spotify-App im Dev-Mode | Spotify-Vorgabe | BYO-Modus pro Streamer (eingebaut) |
| Aus der Spotify-Queue kann nichts entfernt werden | API-Lücke | Modus `managed` gibt nur einen Song nach vorne |
| Cron auf Vercel Hobby nur täglich | Plan-Limit | Overlay treibt den Sync; alternativ externer Aufruf |
| Follower-Only-Modus prüft nicht wirklich Follower | Chat-Badges enthalten keinen Follower-Status | `follower` verhält sich wie `viewer`; für echte Prüfung wäre ein weiterer Scope nötig |
| Funktionen laufen in genau einer Region | Vercel-Hobby-Tarif | Region in `vercel.json` passend zur Datenbank wählen, siehe DEPLOY.md |
