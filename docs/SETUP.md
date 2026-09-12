# Setup

Schritt für Schritt von Null bis zum ersten `!sr` im Chat.
Reine Lokal-Einrichtung; für das Deployment siehe [DEPLOY.md](DEPLOY.md).

---

## 0. Was du brauchst

- Node 20 oder neuer (`node -v`)
- Ein **Spotify-Premium-Konto** – ohne Premium verweigert die Spotify-API jede
  Wiedergabesteuerung (Queue, Skip, Play/Pause). Das ist eine Einschränkung von
  Spotify, kein Fehler dieser App.
- Einen Twitch-Account (der Kanal, in dem der Bot laufen soll)
- Ein Supabase-Projekt (Free-Tier genügt)

---

## 1. Projekt vorbereiten

```bash
npm install
cp .env.example .env.local
npm run secrets      # gibt SESSION_SECRET, ENCRYPTION_KEY usw. aus
```

Die ausgegebenen Werte in `.env.local` eintragen. Zur Bedeutung:

| Variable | Zweck |
|----------|-------|
| `SESSION_SECRET` | signiert das Login-Cookie (HS256-JWT) |
| `ENCRYPTION_KEY` | verschlüsselt **alle** OAuth-Tokens in der DB (AES-256-GCM, base64 von genau 32 Byte) |
| `TWITCH_EVENTSUB_SECRET` | Master-Secret, aus dem pro Kanal ein Webhook-Secret abgeleitet wird |
| `CRON_SECRET` | schützt `/api/cron/sync` |
| `INTERNAL_API_SECRET` | schützt die Worker-Schnittstelle |

> **`ENCRYPTION_KEY` niemals nachträglich ändern.** Alle gespeicherten Tokens
> wären danach unlesbar und jeder Streamer müsste Twitch und Spotify neu verbinden.

---

## 2. Supabase

1. Auf [supabase.com](https://supabase.com) ein Projekt anlegen.
2. **Project Settings → API** öffnen und in `.env.local` eintragen:
   - `SUPABASE_URL` = Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = `service_role`-Key
     (nicht der `anon`-Key! Der Service-Role-Key verlässt niemals den Server.)
3. Migrationen einspielen:

```bash
npx supabase login
npx supabase link --project-ref <dein-project-ref>
npm run db:push
```

Alternativ die drei Dateien aus `supabase/migrations/` in der Reihenfolge ihres
Namens im SQL-Editor von Supabase ausführen.

**Kontrolle:** Es sollten neun Tabellen existieren (`channels`, `channel_settings`,
`queue_items`, `now_playing`, `blocklist`, `skip_votes`, `eventsub_subscriptions`,
`processed_events`, `oauth_states`) und die Funktionen `sp_enqueue`, `sp_claim_next`,
`sp_advance`, `sp_reorder`, `sp_stats` … vorhanden sein.

Der Security-Advisor von Supabase meldet „RLS enabled, no policies“ – das ist
**Absicht**: nur der Server greift zu, öffentliche Rollen sollen gar nichts sehen.

---

## 3. Twitch-App

1. [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) → **Register Your Application**
2. Felder:
   - **Name:** frei wählbar (muss twitchweit eindeutig sein)
   - **OAuth Redirect URLs:** `http://localhost:3000/api/auth/twitch/callback`
     (später die Produktions-URL zusätzlich eintragen – mehrere sind erlaubt)
   - **Category:** `Chat Bot`
   - **Client Type:** `Confidential`
3. `Client ID` und ein neu erzeugtes `Client Secret` nach `.env.local`:
   `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`

### Welche Rechte fragt SongPilot ab?

| Scope | Wofür |
|-------|-------|
| `user:read:chat` | Chat per EventSub mitlesen, um `!sr` zu erkennen |
| `user:write:chat` | Antworten in den Chat schreiben |
| `user:bot`, `channel:bot` | ermöglichen optional einen separaten Bot-Account |
| `channel:read:redemptions` | Channel-Points-Einlösungen als Song-Request |

Es wird **kein** Moderationsrecht angefragt, kein Zugriff auf E-Mail oder Follower.

### Optional: eigener Bot-Account

Standardmäßig schreibt SongPilot die Antworten im Namen des Streamers – null
Zusatzaufwand. Wer einen separaten Bot-Account will:

1. Mit dem Bot-Account einmal den OAuth-Flow deiner App durchlaufen
   (Scopes `user:read:chat user:write:chat user:bot`).
2. Das erhaltene **Refresh-Token** als `BOT_TWITCH_REFRESH_TOKEN` eintragen.
3. Im Dashboard unter *Absender* auf „Bot-Account“ umstellen.

---

## 4. Spotify-App

1. [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) → **Create app**
2. Felder:
   - **Redirect URI:** `http://localhost:3000/api/auth/spotify/callback`
   - **APIs used:** `Web API`
3. `Client ID` und `Client Secret` nach `.env.local`:
   `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`

### ⚠ Das 25-Nutzer-Limit von Spotify

Eine neue Spotify-App steht im **Development Mode**. Dort darf sie von höchstens
**25 Nutzern** verwendet werden, und jeder davon muss vorher manuell freigegeben
werden (*App → Settings → User Management*, Name + E-Mail des Spotify-Kontos).

Für mehr Nutzer gibt es zwei Wege:

**A) Quota Extension beantragen** – Spotify prüft die App manuell. Dauert und wird
nicht immer genehmigt.

**B) BYO-Modus (empfohlen, bereits eingebaut)** – Jeder Streamer legt eine eigene
Spotify-App an und trägt Client-ID und Secret im Dashboard ein
(*Verbindungen → „Eigene Spotify-App verwenden“*). Damit gilt das Limit pro
Streamer und die Nutzerzahl ist praktisch unbegrenzt. Die Zugangsdaten werden
verschlüsselt gespeichert. Wichtig: In der eigenen App muss dieselbe Redirect-URI
eingetragen sein (`<deine-domain>/api/auth/spotify/callback`).

---

## 5. Starten

```bash
npm run dev
```

- `http://localhost:3000` → Landing
- `http://localhost:3000/api/health` → zeigt, welche Variablen gesetzt sind (ohne Werte)

**Wichtig für lokale Entwicklung:** Twitch-EventSub braucht eine **öffentlich
erreichbare HTTPS-URL** für den Webhook. `localhost` funktioniert dafür nicht.
Zwei Möglichkeiten:

### Variante A: Tunnel
```bash
# z. B. cloudflared, ngrok o. ä.
cloudflared tunnel --url http://localhost:3000
```
Die erhaltene HTTPS-URL als `APP_URL` in `.env.local` setzen, dev-Server neu
starten und dieselbe URL als Redirect in der Twitch-App hinterlegen.

### Variante B: IRC-Worker (kein Tunnel nötig)
```bash
APP_URL=http://localhost:3000 \
INTERNAL_API_SECRET=<wert aus .env.local> \
node worker/index.mjs
```
Der Worker liest den Chat anonym per IRC mit und ruft die lokale API direkt auf.
Details: [worker/README.md](../worker/README.md)

---

## 6. Erster Durchlauf

1. `/login` → **Weiter zu Twitch** → Rechte bestätigen
2. Im Dashboard **Spotify verbinden**
3. Spotify auf einem Gerät starten und **irgendetwas abspielen** – die API braucht
   ein aktives Gerät, sonst kommt „Kein aktives Spotify-Gerät“
4. Im eigenen Chat testen: `!sr daft punk one more time`
5. Overlay-URL aus dem Dashboard kopieren und in OBS als Browser-Quelle einfügen
   ([OBS.md](OBS.md))

---

## Fehlersuche

| Symptom | Ursache / Lösung |
|---------|------------------|
| „Chat-Verbindung: fehlt“ im Dashboard | `APP_URL` ist nicht öffentlich erreichbar, oder Twitch konnte den Webhook nicht verifizieren. Knopf **Chat-Verbindung reparieren** drücken und Function-Logs prüfen. |
| Bot antwortet nicht | Prefix im Dashboard prüfen. Danach: ist `enabled` an? Steht „Requests AUS“? |
| „Kein aktives Spotify-Gerät“ | In der Spotify-App einmal Play drücken. Das Gerät muss aktiv sein, nicht nur eingeschaltet. |
| „Spotify Premium erforderlich“ | Wiedergabesteuerung gibt es bei Spotify nur mit Premium. |
| Songs landen in der DB, laufen aber nicht | Queue-Modus `managed` übergibt erst ~20 s vor Songende. Ist gerade nichts am Laufen, Play drücken. |
| Spotify-Login schlägt mit „INVALID_CLIENT“ fehl | Redirect-URI in der Spotify-App stimmt nicht exakt mit `<APP_URL>/api/auth/spotify/callback` überein. |
| Nach Deploy plötzlich alle Tokens ungültig | `ENCRYPTION_KEY` wurde geändert. Nur Lösung: alle Verbindungen neu herstellen. |
