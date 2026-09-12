# Deployment (Vercel + Supabase)

---

## 1. Repository nach Vercel

```bash
git init
git add .
git commit -m "feat: SongPilot"
git remote add origin git@github.com:<user>/songpilot.git
git push -u origin main
```

Auf [vercel.com/new](https://vercel.com/new) importieren. Framework wird als
Next.js erkannt, Build-Befehl und Output-Verzeichnis bleiben Standard.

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

```bash
npx supabase link --project-ref <ref>
npm run db:push
```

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

`vercel.json` enthält:

```json
{ "crons": [{ "path": "/api/cron/sync", "schedule": "*/1 * * * *" }] }
```

### Was der Cron macht
Er ist **nur ein doppelter Boden**. Den Player-Sync treibt normalerweise das
offene OBS-Overlay an (alle ~2 s). Der Cron greift, wenn das Overlay geschlossen
ist, und räumt außerdem abgelaufene Hilfszeilen auf. Er fasst nur Kanäle an, bei
denen es wirklich etwas zu tun gibt (siehe `sp_due_for_sync`).

### Plan-Unterschied
| Plan | Verhalten |
|------|-----------|
| **Hobby** | maximal 2 Cron-Jobs, Ausführung **einmal pro Tag** – feinere Ausdrücke werden auf täglich reduziert |
| **Pro** | Minutengenau wie konfiguriert |

Auf Hobby ist das unkritisch, solange das Overlay in OBS läuft. Wer ohne Overlay
arbeitet und Minutentakt braucht: Pro-Plan, oder den Sync von außen anstoßen:

```bash
# z. B. per systemd-Timer, GitHub Action oder uptime-Dienst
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
- [ ] `/login` funktioniert, Dashboard lädt
- [ ] Dashboard: EventSub „aktiv“, Spotify verbunden, Tarif „premium“
- [ ] `!sr <song>` im eigenen Chat wird beantwortet
- [ ] Overlay-URL zeigt in OBS den laufenden Song
- [ ] `!skip` funktioniert
- [ ] Cron-Log zeigt einen erfolgreichen Lauf

---

## Update einspielen

```bash
git pull
npm install
npm run typecheck && npm test && npm run build   # lokal prüfen
git push                                         # Vercel baut automatisch
npm run db:push                                  # nur falls neue Migrationen dabei sind
```
