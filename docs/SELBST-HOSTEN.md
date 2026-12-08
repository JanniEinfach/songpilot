# SongPilot selbst hosten

Du willst SongPilot nutzen, aber nicht über die öffentliche Seite? Dann betreibst
du deine eigene Instanz: mit deinen eigenen Schlüsseln, deiner eigenen Datenbank
und deinem eigenen Bot. Niemand außer dir sieht deine Tokens oder deine Queue.

Alles, was du dafür brauchst, gibt es kostenlos – bis auf **Spotify Premium**,
das Spotify für jede Steuerung der Wiedergabe verlangt.

---

## Welcher Weg passt zu dir?

| Weg | Läuft auf | Gut, wenn … | Einschränkung |
|-----|-----------|-------------|---------------|
| **A · Vercel + Supabase** (empfohlen) | Cloud, kostenlos | SongPilot einfach laufen soll – auch wenn dein PC aus ist | – |
| **B · Lokal mit Tunnel** | dein PC + ngrok | alles bei dir laufen soll | PC muss beim Streamen an sein |
| **C · Lokal ohne öffentliche Adresse** | nur dein PC | du gar nichts nach außen öffnen willst | keine Channel Points, Chat über den IRC-Worker |

Die Teile **1 bis 5** (Vorbereitung) sind für alle Wege gleich. Danach geht es
mit deinem Weg weiter und zum Schluss mit **„Erster Start“**.

> Kommst du von der öffentlichen Seite? Dann trenne dort zuerst die Verbindung:
> auf Twitch unter **Einstellungen → Verbindungen** die alte SongPilot-App
> entfernen. Sonst antworten im Chat zwei Bots.

---

## Was du brauchst

- **Spotify Premium.** Ohne Premium lässt Spotify keine Steuerung zu. Seit Februar
  2026 muss außerdem der Besitzer einer Spotify-Entwickler-App selbst Premium haben.
- **Deinen Twitch-Account** (den Kanal, in dem der Bot laufen soll) mit
  **Zwei-Faktor-Anmeldung** – ohne die lässt dich Twitch keine App anlegen.
- **Einen zweiten Twitch-Account für den Bot**, z. B. `deinname_bot`. SongPilot
  antwortet ausschließlich über einen eigenen Bot-Account, nie unter deinem Namen.
- **Node.js 22 LTS oder neuer** und **Git** auf deinem Rechner – auch für Weg A,
  weil du damit die Schlüssel und die Datenbankdatei erzeugst.
- Für Weg A: einen **GitHub**-Account und einen **Vercel**-Account (Hobby, kostenlos).
- Für Weg B: einen **ngrok**-Account (kostenlos).

### Deine `APP_URL`

Fast jeder Schritt braucht die Adresse, unter der SongPilot erreichbar ist –
ohne Schrägstrich am Ende. Leg sie jetzt fest:

| Weg | APP_URL |
|-----|---------|
| A | `https://<projektname>.vercel.app` – den Projektnamen wählst du gleich in Vercel |
| B | `https://<deine-domain>.ngrok-free.app` (bzw. `.ngrok-free.dev`) – steht in deinem ngrok-Dashboard |
| C | `http://127.0.0.1:3000` – **nicht** `localhost`, das lehnt Spotify ab |

---

## Teil 1 · Code holen

**Weg A:** Auf GitHub oben rechts **Fork** klicken. Dein Fork ist öffentlich –
das ist in Ordnung, solange du nie Schlüssel ins Repo schreibst (die kommen
später in die Vercel-Einstellungen). Danach deinen Fork klonen:

```bash
git clone https://github.com/<dein-name>/songpilot.git
cd songpilot
```

**Weg B und C:** Das Original klonen und die Abhängigkeiten installieren:

```bash
git clone https://github.com/JanniEinfach/songpilot.git
cd songpilot
npm install
```

---

## Teil 2 · Schlüssel erzeugen

```bash
npm run secrets
```

Das gibt fünf zufällige Werte aus: `SESSION_SECRET`, `ENCRYPTION_KEY`,
`TWITCH_EVENTSUB_SECRET`, `CRON_SECRET` und `INTERNAL_API_SECRET`.

- **Weg B und C:** `.env.example` nach `.env.local` kopieren
  (`cp .env.example .env.local`) und die Werte dort eintragen. `.env.local` steht
  in `.gitignore` und landet nie im Repo.
- **Weg A:** Die Werte gut aufheben – sie kommen gleich in Vercel.

> **`ENCRYPTION_KEY` nach dem ersten Start nie mehr ändern.** Damit sind alle
> Tokens in der Datenbank verschlüsselt. Ein neuer Wert macht sie unlesbar, und
> Twitch, Spotify und der Bot müssen neu verbunden werden.

---

## Teil 3 · Datenbank (Supabase)

### Variante 1: Supabase in der Cloud (für alle Wege empfohlen)

1. Auf [supabase.com](https://supabase.com) ein Projekt anlegen (Free reicht).
   Region möglichst nah an dir, z. B. Frankfurt (`eu-central-1`).
   Falls nach der **Data API** gefragt wird: eingeschaltet lassen – SongPilot
   spricht über diese Schnittstelle mit der Datenbank.
2. Die Datei mit allen Tabellen erzeugen:
   ```bash
   npm run db:bundle
   ```
   Das legt `supabase/_all-migrations.sql` an.
3. Im Supabase-Dashboard **SQL Editor → New query** öffnen, den kompletten Inhalt
   der Datei einfügen und **Run** klicken. Supabase fragt eventuell nach, weil
   `drop … if exists` vorkommt – das ist gewollt, bestätigen.
4. Zwei Werte notieren:
   - **Project URL** (`https://<ref>.supabase.co`): oben im Dashboard über
     **Connect** oder unter **Project Settings → Data API**.
   - **Secret key** (`sb_secret_…`): **Project Settings → API Keys**. Bei älteren
     Projekten geht auch der `service_role`-Key unter *Legacy API Keys*.
     **Niemals** den `anon`- oder `publishable`-Key nehmen – damit sieht SongPilot
     nichts.

Der Secret key hat vollen Zugriff auf deine Datenbank. Er gehört nur in
`.env.local` bzw. in die Vercel-Einstellungen und an keinen anderen Ort.

<details>
<summary>Alternative: mit dem Supabase-CLI statt SQL-Editor</summary>

```bash
npx supabase login
npx supabase link --project-ref <dein-project-ref>
npm run db:push
```
</details>

### Variante 2: Supabase komplett lokal (nur Weg B und C, braucht Docker)

```bash
npx supabase start     # beim ersten Mal dauert das, die Migrationen laufen automatisch
npx supabase status    # zeigt API URL und den Service-/Secret-Key
```

`SUPABASE_URL` ist dann `http://127.0.0.1:54321`. Supabase empfiehlt, den lokalen
Stack nie öffentlich erreichbar zu machen – im fremden WLAN also nur an
`127.0.0.1` binden (siehe Supabase-Doku zu *Local Development*).

---

## Teil 4 · Twitch-App anlegen

1. [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) →
   **Register Your Application**
2. Felder:
   - **Name:** frei wählbar, muss auf ganz Twitch einmalig sein
   - **OAuth Redirect URLs:** `<APP_URL>/api/auth/twitch/callback`
   - **Category:** `Chat Bot`
   - **Client Type:** `Confidential`
3. **Client ID** kopieren, **New Secret** erzeugen und kopieren →
   `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`

SongPilot fragt beim Anmelden nur nach Chat lesen/schreiben, Bot-Betrieb und
Channel-Points-Einlösungen. Keine Moderationsrechte, keine E-Mail.

---

## Teil 5 · Spotify-App anlegen

1. [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) →
   **Create app**
2. Felder:
   - **Redirect URI:** `<APP_URL>/api/auth/spotify/callback`
   - **Which API/SDKs are you planning to use:** `Web API`
3. **Client ID** und **Client Secret** → `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`

Neue Apps laufen im *Development Mode*: höchstens fünf freigeschaltete Nutzer,
und du als Besitzer brauchst Premium. Für deine eigene Instanz reicht das. Will
jemand anderes mitmachen (z. B. ein Co-Streamer), trägst du ihn unter
**User Management** mit Name und Spotify-E-Mail ein.

---

## Weg A · Vercel + Supabase

1. **Region prüfen.** `vercel.json` stellt die Funktionen nach Frankfurt (`fra1`).
   Liegt deine Supabase-Datenbank woanders, trag in deinem Fork die passende
   Region ein – sonst geht jede Abfrage einmal um die halbe Welt. Tabelle der
   Paare: [DEPLOY.md](DEPLOY.md), Abschnitt 2.
2. Auf [vercel.com/new](https://vercel.com/new) deinen Fork importieren. Der
   **Project Name** bestimmt deine Adresse (`<projektname>.vercel.app`). Framework
   (Next.js) und Build-Befehle erkennt Vercel selbst.
3. Unter **Environment Variables** eintragen:

   | Variable | Wert |
   |----------|------|
   | `APP_URL` | `https://<projektname>.vercel.app` |
   | `SESSION_SECRET`, `ENCRYPTION_KEY`, `TWITCH_EVENTSUB_SECRET`, `CRON_SECRET`, `INTERNAL_API_SECRET` | aus Teil 2 |
   | `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | aus Teil 4 |
   | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | aus Teil 5 |
   | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Project URL und Secret key aus Teil 3 |
   | `OWNER_TWITCH_LOGIN` | dein Twitch-Login in Kleinbuchstaben |
   | `ALLOWED_TWITCH_LOGINS` | dein Twitch-Login – macht die Instanz privat (siehe unten) |

   Vercel kann Werte als **Sensitive** markieren. Für die Schlüssel lohnt sich
   das: Sie lassen sich danach nicht mehr auslesen, nur noch ersetzen.
4. **Deploy** klicken und danach `https://<projektname>.vercel.app/api/health`
   öffnen. Dort muss `"ok": true` stehen. Was fehlt, steht unter `nextSteps` – ohne
   dass Werte angezeigt werden.
5. Hat Vercel dir eine andere Adresse gegeben als gedacht: `APP_URL` und beide
   Redirect-URLs (Twitch und Spotify) anpassen und unter **Deployments → ⋯ →
   Redeploy** neu bauen. Geänderte Variablen gelten erst nach einem neuen Deploy.

Der tägliche Aufräum-Cron aus `vercel.json` läuft auf dem Hobby-Tarif automatisch
und meldet sich mit `CRON_SECRET` an. Mehr braucht es nicht: Während du streamst,
treiben das Overlay und der Chat die Queue an.

Weiter mit **[Erster Start](#erster-start)**.

---

## Weg B · Lokal mit Tunnel (ngrok)

Dein PC betreibt SongPilot, ngrok gibt ihm eine feste HTTPS-Adresse. Damit
funktioniert alles wie auf Vercel – solange dein PC läuft.

1. Bei [ngrok.com](https://ngrok.com) registrieren, ngrok installieren und
   einmalig den Token eintragen (`ngrok config add-authtoken <token>`). Deine
   feste kostenlose Domain steht im ngrok-Dashboard unter **Domains**.
2. In `.env.local`:
   - `APP_URL=https://<deine-domain>.ngrok-free.app`
   - alle Werte aus Teil 2 bis 5
   - `OWNER_TWITCH_LOGIN` und `ALLOWED_TWITCH_LOGINS` (siehe unten)
3. Bauen und starten – nur an `127.0.0.1`, damit niemand im Heimnetz direkt
   darauf zugreift:
   ```bash
   npm run build
   npm start -- -H 127.0.0.1 -p 3000
   ```
4. In einem zweiten Terminal den Tunnel öffnen:
   ```bash
   ngrok http 127.0.0.1:3000
   ```
   `127.0.0.1` statt `localhost` ist Absicht: Windows löst `localhost` gern
   zuerst über IPv6 auf, und dann findet ngrok den Server nicht.
5. SongPilot immer über die ngrok-Adresse öffnen. ngrok zeigt beim ersten Aufruf
   im Browser eine Warnseite – einmal **Visit Site** klicken.
6. **Für OBS nicht die ngrok-Adresse nehmen**, sondern dieselbe Overlay-URL mit
   `http://127.0.0.1:3000` vorne. Das umgeht die Warnseite und verbraucht kein
   ngrok-Datenvolumen (kostenlos: 1 GB im Monat).

Vor jedem Stream: Server und Tunnel starten. Nach einem Update: `npm run build`
und neu starten.

Weiter mit **[Erster Start](#erster-start)**.

---

## Weg C · Lokal ohne öffentliche Adresse (IRC-Worker)

Hier ist SongPilot von außen gar nicht erreichbar. Twitch kann den Chat deshalb
nicht per Webhook zustellen – stattdessen liest der mitgelieferte IRC-Worker
den Chat anonym mit und reicht nur Befehle an deinen lokalen Server weiter.

1. In `.env.local`:
   - `APP_URL=http://127.0.0.1:3000`
   - alle Werte aus Teil 2 bis 5, Redirect-URLs mit `http://127.0.0.1:3000`
   - `OWNER_TWITCH_LOGIN` und `ALLOWED_TWITCH_LOGINS` (siehe unten)
2. Bauen und starten:
   ```bash
   npm run build
   npm start -- -H 127.0.0.1 -p 3000
   ```
3. Im zweiten Terminal den Worker starten (liest `.env.local` selbst):
   ```bash
   npm run worker:local
   ```
4. SongPilot unter `http://127.0.0.1:3000` öffnen.

Was hier anders ist:
- **Keine Channel Points** – die kommen nur per Webhook.
- Im Dashboard steht bei *Twitch-Chat (EventSub)* „fehlt“. Das ist hier normal:
  den Chat liest der Worker.
- Spotify erlaubt `http://` nur für `127.0.0.1`. Nimmt die Twitch-Konsole
  `http://127.0.0.1:3000/api/auth/twitch/callback` bei dir nicht an, nimm Weg B.

Weiter mit **[Erster Start](#erster-start)**.

---

## Erster Start

1. **`<APP_URL>/api/health`** öffnen → `"ok": true`.
2. **`<APP_URL>/login`** → mit **deinem** Twitch-Account anmelden (nicht dem Bot).
3. **Bot verbinden:** Im Dashboard erscheint – nur für `OWNER_TWITCH_LOGIN` – die
   Karte **Bot-Account**. **Bot-Account verbinden** klicken. Twitch zeigt dann den
   Account, mit dem du gerade angemeldet bist: über *„Nicht du?“* zum Bot-Account
   wechseln und bestätigen. Den ganzen Vorgang im selben Browserfenster machen.
4. **Bot zum Moderator machen** (empfohlen): im eigenen Chat `/mod deinname_bot`.
   Sonst bremsen Follower- oder Sub-Modus den Bot aus.
5. **Spotify verbinden:** Im Dashboard bzw. im Assistenten unter
   `/dashboard/setup` auf **Spotify verbinden**. Danach Spotify auf einem Gerät
   öffnen und irgendetwas abspielen – ohne aktives Gerät kann SongPilot nichts
   steuern.
6. **Testen:** im Chat `!sr daft punk one more time`.
7. **Overlay:** Dashboard → **Overlay** → URL kopieren → in OBS als
   Browser-Quelle. Details: [OBS.md](OBS.md). Alle Befehle: [COMMANDS.md](COMMANDS.md).

---

## Privat halten

**`ALLOWED_TWITCH_LOGINS` setzen.** Ohne diese Liste kann sich jeder, der deine
Adresse kennt, anmelden – und dein Bot würde dann auch in dessen Chat schreiben.
Mit der Liste kommt nur herein, wer draufsteht:

```
ALLOWED_TWITCH_LOGINS=deinname,dein_costreamer
```

Getrennt durch Komma, Groß-/Kleinschreibung egal. `OWNER_TWITCH_LOGIN` darf
sich immer anmelden. Ob die Liste aktiv ist, zeigt `/api/health` unter
`"loginRestricted": true`. Wer vorher schon drin war, wird beim nächsten Aufruf
abgemeldet; seine Daten löschst du bei Bedarf in Supabase in der Tabelle
`channels` (die zugehörigen Einträge verschwinden mit).

**Die Overlay-URL ist ein Schlüssel.** Wer sie hat, sieht deine Queue. Nicht im
Stream zeigen und nicht weitergeben. Ist sie doch rausgerutscht: im Dashboard
beim Overlay **Token neu** – die alte URL ist sofort wertlos.

**Rechtliches.** `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` und `SUPPORT_URL`
brauchst du nur, wenn du deine Instanz öffentlich für andere anbietest. Für den
Eigengebrauch kannst du sie leer lassen.

---

## Sicherheit

- **Schlüssel gehören nie ins Repo.** Nur in `.env.local` (steht in
  `.gitignore`) oder in die Vercel-Einstellungen. Auch nicht in Screenshots,
  Discord-Nachrichten oder Issues.
- **Wenn doch etwas rausgerutscht ist**, den Wert sofort ersetzen:

  | Was | Was tun | Folge |
  |-----|---------|-------|
  | `TWITCH_CLIENT_SECRET` | Twitch-Konsole → App → **New Secret** | keine |
  | `SPOTIFY_CLIENT_SECRET` | Spotify-Dashboard → deine App → Settings: neues Client Secret erzeugen (notfalls neue App anlegen) | Spotify neu verbinden |
  | Supabase Secret key | Supabase → **API Keys**: neuen Secret key anlegen, alten löschen | keine |
  | `SESSION_SECRET` | neuen Wert erzeugen | alle werden abgemeldet |
  | `CRON_SECRET`, `INTERNAL_API_SECRET` | neuen Wert erzeugen (überall, wo er steht) | keine |
  | `ENCRYPTION_KEY` | neuen Wert erzeugen | **alle** Verbindungen neu herstellen |
  | Overlay-URL | Dashboard → **Token neu** | neue URL in OBS eintragen |

  Danach bei Vercel neu deployen bzw. lokal neu starten.
- **Aktuell bleiben.** Sicherheitskorrekturen kommen über Updates (siehe unten).
- Wie SongPilot Daten schützt und wie du eine Lücke meldest:
  [SECURITY.md](../SECURITY.md).

---

## Updates einspielen

**Weg A:** Auf GitHub in deinem Fork **Sync fork → Update branch**. Vercel baut
danach automatisch neu. Sind neue Dateien in `supabase/migrations/`
dazugekommen: `git pull`, `npm run db:bundle` und die Datei wie in Teil 3 im
SQL-Editor ausführen. Das ist gefahrlos – Bestehendes bleibt, Neues kommt dazu.

**Weg B und C:**

```bash
git pull
npm install
npm run build
# Server neu starten; bei neuen Migrationen wie oben npm run db:bundle + SQL-Editor
```

Bei lokaler Supabase (Teil 3, Variante 2) übernimmt `npx supabase migration up`
neue Migrationen.

---

## Kosten und Grenzen

| Dienst | Kostenlos bis | Gut zu wissen |
|--------|---------------|---------------|
| Vercel Hobby | reicht für eine Instanz | Cron höchstens einmal täglich – genügt hier |
| Supabase Free | reicht für viele Kanäle | Projekte mit wenig Aktivität pausieren nach 7 Tagen; im Dashboard mit **Resume** wieder starten |
| ngrok Free | 1 feste Domain, 1 GB/Monat | Overlay über `127.0.0.1` zählt nicht mit |
| Spotify | – | Premium nötig; Development Mode: höchstens 5 Nutzer pro App |

---

## Fehlersuche

| Symptom | Ursache / Lösung |
|---------|------------------|
| `/api/health` zeigt `"ok": false` | Unter `missing` und `nextSteps` steht, was fehlt. Nach Änderungen an Variablen bei Vercel neu deployen. |
| Datenbank: „Zugriff verweigert“ / `permission denied` | Falscher Key (anon/publishable statt Secret key) – oder die Migrationen sind nicht in der aktuellen Version eingespielt. Teil 3 wiederholen, das ist gefahrlos. |
| Login: „konnte nicht verifiziert werden“ | Anmeldung im selben Browser starten und beenden; Cookies für die Seite erlauben; SongPilot über `APP_URL` öffnen. |
| Login: „Diese Instanz ist privat“ | Dein Login steht nicht in `ALLOWED_TWITCH_LOGINS`. |
| Twitch: `redirect_uri does not match` | Redirect-URL in der Twitch-Konsole muss exakt `<APP_URL>/api/auth/twitch/callback` sein – gleiches Schema, kein Schrägstrich am Ende. |
| Spotify: `INVALID_CLIENT: Invalid redirect URI` | Dasselbe für `<APP_URL>/api/auth/spotify/callback`. Lokal `127.0.0.1` statt `localhost`. |
| Keine Karte **Bot-Account** im Dashboard | `OWNER_TWITCH_LOGIN` fehlt oder passt nicht zu deinem Login (Kleinbuchstaben). |
| Bot: „Das war dein eigener Account“ | Beim Verbinden war dein Streamer-Account angemeldet. Über *„Nicht du?“* zum Bot wechseln. |
| Bot antwortet nicht | Bot verbunden? Bot Moderator? Prefix im Dashboard prüfen, Requests eingeschaltet? Bei Weg C: läuft `npm run worker:local`? |
| Zwei Bots antworten | Du hast vorher die öffentliche Seite genutzt – dort die Verbindung trennen (Twitch → Einstellungen → Verbindungen). |
| „Kein aktives Spotify-Gerät“ | In Spotify einmal Play drücken – das Gerät muss aktiv sein, nicht nur offen. |
| Spotify-Tarif „unbekannt“ | Spotify gibt bei Apps im Development Mode seit Februar 2026 den Tarif nicht mehr heraus. Solange Play und Skip funktionieren, ist alles in Ordnung. |
| Nach einem Deploy alle Verbindungen weg | `ENCRYPTION_KEY` wurde geändert. Alten Wert zurück – oder alles neu verbinden. |
| Seite lädt nicht (Supabase Free) | Projekt pausiert nach einer Woche ohne Aktivität – im Supabase-Dashboard **Resume**. |
