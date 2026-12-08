# Deployment (Vercel + Supabase)

> Du willst SongPilot nur für dich (oder ein paar Freunde) betreiben? Dann ist
> **[SELBST-HOSTEN.md](SELBST-HOSTEN.md)** der kürzere Weg. Diese Datei vertieft
> den Betrieb einer Instanz für viele Kanäle: Regionen, Cron, Worker, Kosten.

---

## 1. Repository nach Vercel

Das Repo (bzw. deinen Fork) auf [vercel.com/new](https://vercel.com/new)
importieren. Framework wird als Next.js erkannt, Build-Befehl und
Output-Verzeichnis bleiben Standard.

Alternativ deployt `.github/workflows/ci.yml` per Vercel-CLI, sobald die
Secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` und `VERCEL_PROJECT_ID` hinterlegt sind –
dann nur, wenn Typecheck, Lint und Tests grün sind. Ohne `VERCEL_TOKEN` laufen
dort nur die Prüfungen.

---

## 2. Environment Variables

Alles aus `.env.example` in **Project Settings → Environment Variables** eintragen –
für *Production* **und** *Preview*, wenn du Previews nutzt.

`APP_URL` muss auf die endgültige Domain zeigen, **ohne** Slash am Ende:

```
APP_URL=https://songpilot.example.com
```

Fehlt `APP_URL`, fällt die App auf `VERCEL_PROJECT_PRODUCTION_URL` zurück. Das geht
für einen ersten Test, aber OAuth-Redirects und die EventSub-Callback-URL sollten
stabil sein – also besser explizit setzen.

> Der `SUPABASE_SERVICE_ROLE_KEY` ist bewusst **nicht** mit `NEXT_PUBLIC_`
> präfixiert und wird an keiner Stelle an einen Client ausgeliefert.

Nach dem ersten Deploy prüfen:

```
https://<domain>/api/health
```

Zeigt pro Variable nur `true`/`false` – keine Werte.

### Region: Funktionen neben die Datenbank stellen

Vercel führt Funktionen standardmäßig in **Washington (`iad1`)** aus – egal, wo
deine Besucher sitzen und wo die Datenbank steht. Liegt das Supabase-Projekt in
Europa, überquert dann **jede einzelne Datenbankabfrage den Atlantik** – hin
und zurück. Ein Songwunsch macht ein gutes Dutzend Abfragen, das Overlay
mehrere alle zwei Sekunden.

Gemessen an dieser Instanz von außen, bevor die Region gesetzt war (Median
aus je 15 Aufrufen):

| Aufruf | Antwort nach |
|--------|--------------|
| Endpunkt ohne Datenbank | 190 ms |
| Endpunkt mit **einer** Abfrage | 301 ms |
| Seite ohne Datenbank (mit Middleware) | 220 ms |
| Selbsttest, **zwei** Abfragen (mit Middleware) | 455 ms |

Beide Vergleiche ergeben dasselbe: rund **110 ms je Abfrage**. Das passt zur
Strecke Washington–Mitteleuropa und zurück. Dazu kommen die 190 ms, die schon
ein leerer Aufruf braucht, weil er von Europa aus erst nach Washington muss.

`vercel.json` legt die Region deshalb fest:

```json
{ "regions": ["fra1"] }
```

`fra1` ist Frankfurt und passt zu einem Supabase-Projekt in `eu-central-1`.
**Steht deine Datenbank woanders, trag die passende Region ein** – sonst
verschiebst du das Problem nur. Gängige Paare:

| Supabase-Region | Vercel-Region |
|-----------------|---------------|
| `eu-central-1` (Frankfurt) | `fra1` |
| `eu-west-1` (Irland) | `dub1` |
| `eu-west-2` (London) | `lhr1` |
| `eu-west-3` (Paris) | `cdg1` |
| `us-east-1` (Virginia) | `iad1` |
| `us-west-1` (Kalifornien) | `sfo1` |

Ob es passt, sagt der Selbsttest:

```json
{ "region": "fra1", "database": { "latencyMs": 14 } }
```

`latencyMs` ist die Dauer einer einfachen Abfrage, gemessen von der Funktion
aus. Niedrig zweistellig heißt: gleiche Region. Um die hundert oder mehr
heißt: falsche Region. Der Hobby-Tarif erlaubt genau eine Region, das genügt.

---

## 3. Redirect-URLs nachtragen

**Twitch** ([dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps)):
```
https://<domain>/api/auth/twitch/callback
```

**Spotify** ([developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)):
```
https://<domain>/api/auth/spotify/callback
```

Beide Dienste verlangen exakte Übereinstimmung – kein zusätzlicher Slash, gleiches
Schema, gleiche Subdomain.

---

## 4. Datenbank

### Variante A: eigenes Supabase-Projekt (Supabase-CLI)

```bash
npx supabase link --project-ref <ref>
npm run db:push
```

### Variante B: Datenbank aus der Vercel-Supabase-Integration

Hier liegt das Projekt in einer **von Vercel verwalteten** Supabase-Organisation.
Ein persoenlicher Supabase-Access-Token sieht sie nicht, `supabase link`
funktioniert also nicht. Ausserdem legt die Integration ihre Variablen als
`sensitive` an – Werte lassen sich danach weder per API noch per CLI auslesen.

Deshalb liegt ein eigener Runner bei, der nur die Verbindungszeichenfolge braucht:

```bash
# Supabase-Dashboard -> Connect -> Connection string -> URI
# "Session pooler" (Port 5432), NICHT der Transaction Pooler (6543)
DATABASE_URL="postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:5432/postgres" \
  npm run db:migrate

npm run db:migrate -- --dry    # Probelauf, schreibt nichts
```

Der Runner fuehrt jede Datei aus `supabase/migrations/` in einer eigenen
Transaktion aus, merkt sich Name und Checksumme in `_songpilot_migrations` und
ueberspringt unveraenderte Dateien. Am Ende zaehlt er Tabellen und
`sp_*`-Funktionen als Funktionstest.

Alternativ ohne jede Zugangsdaten: `npm run db:bundle` erzeugt
`supabase/_all-migrations.sql` (alle Migrationsdateien in einer Datei). Den
Inhalt komplett im Supabase-SQL-Editor ausfuehren.

### Tabellenrechte (Supabase seit 2026)

Supabase gibt neue Tabellen nicht mehr automatisch fuer die API-Rollen frei
("Automatically expose new tables"). Die Migrationen vergeben die Rechte fuer
`service_role` deshalb selbst (`20261208000000_service_role_grants.sql`).
**Wer eine neue Tabelle anlegt, vergibt die Rechte in derselben Migration** -
`tests/db-bundle.test.ts` schlaegt sonst fehl.

### Prefix der Integration ist egal

Falls die Integration die Variablen mit Prefix angelegt hat
(`test_SUPABASE_URL`), muss nichts angepasst werden: `src/env.ts` loest
`SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY` ueber eine dokumentierte
Kandidatenliste auf und akzeptiert jeden Prefix sowie die neue
`sb_secret_...`-Key-Generation.

Migrationen sind idempotent (`create table if not exists`, `create or replace
function`) – ein erneuter Lauf nach einem Update ist gefahrlos.

---

## 5. EventSub aktivieren

Die Webhooks werden **automatisch beim Twitch-Login** angelegt. Nach dem ersten
Deploy also einmal `/login` durchlaufen. Der Status steht im Dashboard unter
*Verbindungen → Twitch-Chat (EventSub)*.

Twitch ruft zur Verifizierung sofort `POST /api/twitch/eventsub` auf und erwartet
den `challenge`-Wert als Klartext. Klappt das nicht, steht der Grund im Dashboard
und in den Function-Logs. Reparatur per Knopf **Chat-Verbindung reparieren**.

Manuell prüfen lässt sich das so:

```bash
# App-Access-Token holen
curl -s -X POST 'https://id.twitch.tv/oauth2/token' \
  -d "client_id=$TWITCH_CLIENT_ID" \
  -d "client_secret=$TWITCH_CLIENT_SECRET" \
  -d 'grant_type=client_credentials'

# Subscriptions auflisten
curl -s 'https://api.twitch.tv/helix/eventsub/subscriptions' \
  -H "Client-Id: $TWITCH_CLIENT_ID" \
  -H "Authorization: Bearer <app-token>"
```

Erwartet: `channel.chat.message`, `stream.online`, `stream.offline` mit Status
`enabled` und deiner Callback-URL.

---

## 6. Cron

`vercel.json` enthaelt:

```json
{ "crons": [{ "path": "/api/cron/sync", "schedule": "0 4 * * *" }] }
```

### Warum nur einmal taeglich?

**Vercel Hobby erlaubt ausschliesslich taegliche Cron-Jobs – und lehnt feinere
Ausdruecke beim Deploy hart ab:**

```
Error: Hobby accounts are limited to daily cron jobs.
This cron expression (*/1 * * * *) would run more than once per day.
```

Das Deployment schlaegt also komplett fehl, es degradiert *nicht* stillschweigend
auf taeglich. Wer `*/1 * * * *` haben will, braucht den Pro-Plan.

### Was der Cron macht
Er ist **nur ein doppelter Boden**. Den Player-Sync treibt normalerweise das
offene OBS-Overlay an (alle ~2 s), zusaetzlich das offene Dashboard
(alle ~6 s). Der
taegliche Lauf raeumt vor allem die kurzlebigen Hilfstabellen auf
(`processed_events`, `oauth_states`, `skip_votes`).

### Wenn du ohne Overlay streamst

Dann soll die Queue trotzdem weiterlaufen. Drei Wege, alle ohne Pro-Plan:

**A) Externer Monitor (empfohlen, kostenlos)**
Ein Dienst wie cron-job.org oder UptimeRobot ruft alle 1–5 Minuten auf:
```
GET https://<domain>/api/cron/sync
Header: Authorization: Bearer <CRON_SECRET>
```

**B) Beiliegender GitHub-Actions-Workflow**
`.github/workflows/player-sync.yml` laeuft alle 30 Minuten. Damit er etwas tut:
Repo → *Settings → Secrets and variables → Actions* → `APP_URL` und
`CRON_SECRET` hinterlegen. Ohne die beiden ueberspringt er sich mit einem
Hinweis (in einem Fork muessen Actions ausserdem erst eingeschaltet werden).

Achtung: in einem **privaten** Repo zaehlt das gegen die kostenlosen
Actions-Minuten (Rechnung im Kopf der Workflow-Datei). Oeffentliche Repos
haben unbegrenzte Minuten.

**C) Lokal per Aufgabenplanung / systemd-Timer**
```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/sync
```

---

## 7. Optional: IRC-Worker

Nur nötig bei sehr großen Kanälen, bei denen jede Chat-Nachricht als
Function-Invocation zu teuer wird. Siehe [../worker/README.md](../worker/README.md).
Der Worker braucht einen Always-on-Host (Fly.io, Railway, Raspberry Pi, eigener PC)
und sieht dabei **kein einziges OAuth-Token**.

---

## 8. Betriebskosten realistisch einschätzen

| Posten | Bemerkung |
|--------|-----------|
| Function-Invocations Chat | Nur Nachrichten mit Command-Prefix lösen Arbeit aus. Der Handler verwirft alles andere vor dem ersten DB-Zugriff. |
| Function-Invocations Overlay | ~30 Aufrufe/Minute pro offenem Overlay (bei `refresh=2000`). Mit `?refresh=4000` halbiert sich das. |
| Spotify-API | Der Zustand wird 3,5 s gecacht – unabhängig davon, wie oft das Overlay fragt. |
| Supabase | Ein Song-Request sind wenige Zeilen. Free-Tier reicht für viele Kanäle. |

Stellschrauben, wenn es zu viel wird: `?refresh=` im Overlay hochsetzen,
`PLAYER_SNAPSHOT_TTL_MS` in `src/lib/spotify/config.ts` erhöhen, oder den
IRC-Worker verwenden.

---

## 9. Nach dem Deploy: Checkliste

- [ ] `/api/health` meldet `ok: true`
- [ ] `/api/health` zeigt bei `database.latencyMs` einen niedrigen zweistelligen Wert
      (sonst passt die Region in `vercel.json` nicht zur Datenbank)
- [ ] `/login` funktioniert, Dashboard lädt
- [ ] Dashboard: EventSub „aktiv“, Spotify verbunden, Tarif „premium“
- [ ] `!sr <song>` im eigenen Chat wird beantwortet
- [ ] Overlay-URL zeigt in OBS den laufenden Song
- [ ] `!skip` funktioniert
- [ ] Cron-Log zeigt einen erfolgreichen Lauf

---

## Lockfile und CI

Die Pipeline installiert mit `npm install`, nicht mit `npm ci`. Das ist eine
bewusste Entscheidung, kein Versehen.

`npm ci` validiert den kompletten Baum gegen das Lockfile, inklusive der
plattformspezifischen optionalen Pakete. Das Lockfile entsteht hier aber unter
Windows, und npm loest dort andere Versionen auf als Linux verlangt:

```
npm error Missing: @emnapi/runtime@1.11.3 from lock file
npm error Missing: @emnapi/core@1.11.3 from lock file
```

`@napi-rs/wasm-runtime` braucht auf Linux `@emnapi/core ^1.11.1`. Unter Windows
ist das Paket nicht im Baum, dort landet `1.10.0` im Lockfile. Auch
`npm install --package-lock-only --os=linux --cpu=x64` und eine komplette
Neuerzeugung des Lockfiles loesen das nicht - ein Windows-Rechner kann den
Linux-Idealbaum nicht erzeugen.

Mit `npm install` respektiert npm das Lockfile fuer alles, was passt, und
ergaenzt nur die Plattform-Luecken. Die eigentliche Absicherung der Pipeline
sind ohnehin Typecheck, Lint und die Tests - die laufen vor jedem Deploy
und blockieren ihn im Fehlerfall.

Wer echte `npm ci`-Strenge will, muesste das Lockfile auf Linux erzeugen (etwa
in einem Container oder per CI-Job, der es zurueckcommittet).

---

## Update einspielen

```bash
git pull
npm install
npm run typecheck && npm test && npm run build   # lokal prüfen
git push                                         # Vercel baut automatisch
npm run db:push                                  # nur falls neue Migrationen dabei sind
# ohne CLI: npm run db:bundle und die Datei im SQL-Editor ausfuehren (gefahrlos)
```
