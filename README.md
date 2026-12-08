# 🎧 SongPilot

**Twitch-Song-Requests, die direkt in deiner Spotify-Queue landen** – mit OBS-Overlay,
Dashboard, Limits, Channel-Points-Integration und Mehrbenutzer-Betrieb.
Läuft komplett serverless auf **Vercel + Supabase**.

> **Lieber deine eigene Instanz statt der öffentlichen Seite?**
> Schritt für Schritt – auf Vercel + Supabase oder lokal auf deinem PC:
> **[docs/SELBST-HOSTEN.md](docs/SELBST-HOSTEN.md)**

```
Zuschauer                Twitch                  SongPilot (Vercel)         Spotify
─────────                ──────                  ──────────────────         ───────
!sr daft punk   ──▶  EventSub-Webhook  ──▶  Prefix-Filter
                                              ├─ Rechte & Limits (Postgres)
                                              ├─ Track suchen  ──────────▶  /v1/search
                                              ├─ in eigene Queue schreiben
                                              └─ Antwort in den Chat ◀──── Helix Chat API

OBS-Overlay     ──▶  /api/overlay/<token>/state
                       ├─ Spotify-Zustand (gecacht)  ──────────────────▶  /v1/me/player
                       └─ nächsten Song übergeben, immer einen im Voraus ─▶  /v1/me/player/queue
```

---

## Was drin ist

### Chat
| Befehl | Wer | Wirkung |
|--------|-----|---------|
| `!sr <song>` | alle* | Song wünschen – Suchbegriff, `Artist - Titel` oder **Link von jedem Dienst** |
| `!song` | alle | Was läuft gerade (mit Wunsch-von-Name) |
| `!queue` | alle | Die nächsten Songs |
| `!mysongs` | alle | Eigene Wünsche mit Position |
| `!wrongsong` | alle | Letzten eigenen Wunsch zurücknehmen |
| `!lastsong` | alle | Was lief davor |
| `!voteskip` | alle | Gemeinsam überspringen |
| `!skip` | Mods | Sofort überspringen |
| `!play` / `!pause` | Mods | Wiedergabe steuern |
| `!volume <0-100>` | Mods | Lautstärke (standardmäßig aus) |
| `!sron` / `!sroff` / `!srtoggle` | Mods | Requests an/aus |
| `!clearqueue` | Mods | Queue leeren |
| `!srblock <song>` / `!srunblock` | Mods | Songs (per Name oder Link), Artists, Zuschauer, Worte sperren |
| `!srlimit <key> <n>` | Mods | Limits live ändern |
| `!playlist` | alle | Stream-Playlist mit Link anzeigen |
| `!playlistneu` / `!playliston` / `!playlistoff` | Mods | Playlist neu anlegen, Sammeln steuern |
| `!srtrust` / `!sruntrust` / `!srtrusted` | echte Mods | Zuschauer für Mod-Befehle freischalten |
| `!srhelp` | alle | Kurzhilfe passend zur Rolle |

\* konfigurierbar: alle / nur Subs / nur VIPs+Mods / nur Mods

Alle Befehle haben Aliase (`!sr` = `!songrequest` = `!songwunsch` …), der Prefix ist
pro Kanal einstellbar, und die Antworten gibt es auf **Deutsch oder Englisch**.

### Links von jedem Dienst
`!sr` versteht Links von **Spotify, Apple Music, YouTube, YouTube Music, Deezer,
SoundCloud, Tidal, Bandcamp und Amazon Music** – auch wenn der Kanal über einen
anderen Dienst abspielt. Der Link wird über die öffentliche Schnittstelle des
Ursprungsdienstes in Titel und Interpret aufgelöst (ohne API-Schlüssel) und dann
auf dem Wiedergabe-Dienst gesucht.

Damit dabei nicht der falsche Song landet, wird bewertet statt einfach den
ersten Treffer zu nehmen: Titel, Interpret und vor allem die **Spieldauer** aus
dem Ursprungsdienst – dieselbe Aufnahme ist sekundengenau gleich lang, ein Remix
oder eine Live-Fassung nicht. YouTube-Titel werden zusätzlich von Beiwerk wie
`(Official Video)` befreit, ohne `(Remix)` oder `(feat. …)` zu verlieren.

Abgerufen werden ausschließlich Adressen bekannter Musikdienste, auch nach
Weiterleitungen – sonst wäre das ein SSRF-Hebel, weil Zuschauer beliebige URLs
in den Chat schreiben können.

### Overlay für OBS
Vier Layouts (`card`, `bar`, `text`, `queue`), vier Looks (`glass`, `dark`, `light`, `neon`),
frei wählbare Akzentfarbe, Cover, Fortschrittsbalken, „Wunsch von @…“, optionale
Vorschau der nächsten Songs, Auto-Ausblenden bei Stille. Alles über Query-Parameter
oder den Konfigurator im Dashboard – inklusive Live-Vorschau.

### Stream-Playlist
Jeder angenommene Wunsch landet automatisch in einer Spotify-Playlist – per
Klick im Dashboard angelegt, pro Kanal ein- und ausschaltbar, im Chat über
`!playlist` abrufbar. Optional entsteht bei jedem Streamstart eine frische
Playlist mit Datum im Namen. **Dubletten werden übersprungen**, weil SongPilot
sich merkt, was bereits drin liegt.

### Vertraute
Nicht jede:r, der die Musik betreuen soll, braucht Twitch-Moderationsrechte.
Einzelne Zuschauer lassen sich gezielt für die Mod-Befehle freischalten – im
Dashboard oder per `!srtrust <name>`. Sie dürfen dann alles, was Mods dürfen,
**außer** weitere Vertraute ernennen: sonst wäre die Freischaltung nicht mehr
kontrollierbar. Gespeichert wird die stabile Twitch-User-ID, nicht der Name.

### Dashboard
Aktueller Song mit Skip/Play/Pause, Live-Queue mit Entfernen und Vorziehen,
manuelles Einreihen, alle Regeln als Formular, Sperrliste, 30-Tage-Statistik
(Top-Wünscher, Top-Songs, gespielte Minuten), Verbindungsstatus und Overlay-Konfigurator.

### Schutz gegen Chaos
Cooldown · Requests pro Zuschauer · Sub-/VIP-Bonus · max. Queue-Länge ·
min./max. Songlänge · Duplikat-Sperre mit Zeitfenster · Explicit-Filter ·
Regionsprüfung · Sperrlisten für Songs, Artists, Zuschauer und Worte ·
nur-live-Modus · Vote-Skip mit Schwelle.

### Mehrbenutzer
Ein Deployment, beliebig viele Streamer. Jeder Kanal hat eigene Einstellungen,
eigenes Overlay-Token und eigene Spotify-Verbindung. Alle OAuth-Tokens liegen
**AES-256-GCM-verschlüsselt** in Supabase, RLS ist überall aktiv und ohne Policies
(Deny-by-default) – nur der Server kommt an die Daten.

Wer sich neu anmeldet, landet im Assistenten unter `/dashboard/setup`: vier
Schritte, jeder Wert kopierfertig. Der Kern davon ist die **eigene Spotify-App**
des Streamers. Spotify lässt eine App im Development-Mode nur von wenigen,
einzeln per E-Mail freigeschalteten Nutzern verwenden (bei Apps, die seit
Februar 2026 angelegt wurden, höchstens **fünf**) – als offenes Angebot ist das
keine Grundlage. Mit eigener App gilt das Limit pro Streamer, und die
Spotify-Zugriffe laufen über dessen eigenen Zugang.

Was vor einer öffentlichen Ankündigung noch zu setzen ist, steht in
**[docs/LAUNCH.md](docs/LAUNCH.md)** – inklusive fertiger Ankündigungstexte.

---

## Selbst hosten

Die komplette Anleitung – Vercel + Supabase, lokal mit Tunnel oder lokal ganz
ohne öffentliche Adresse – steht in **[docs/SELBST-HOSTEN.md](docs/SELBST-HOSTEN.md)**.
Kurzfassung für Entwickler:

```bash
# 1. Abhängigkeiten
npm install

# 2. Secrets erzeugen und in .env.local eintragen
cp .env.example .env.local
npm run secrets

# 3. Datenbank: Supabase-Projekt anlegen, dann die Sammeldatei im SQL-Editor ausführen
npm run db:bundle          # -> supabase/_all-migrations.sql
#    oder per CLI:  npx supabase link --project-ref <dein-ref> && npm run db:push

# 4. Lokal starten
npm run dev
```

Betrieb der öffentlichen Instanz auf Vercel: **[docs/DEPLOY.md](docs/DEPLOY.md)**
Anderen Streamern anbieten: **[docs/LAUNCH.md](docs/LAUNCH.md)**

### Voraussetzungen
- Node 22+
- **Spotify Premium** (die Wiedergabesteuerung der Spotify-API verlangt das)
- Supabase-Projekt (kostenlos reicht)
- Vercel-Account (Hobby reicht) – oder ein eigener PC, siehe SELBST-HOSTEN.md

---

## Projektstruktur

```
src/
├── app/
│   ├── page.tsx                  Landing
│   ├── login/                    Twitch-Login
│   ├── dashboard/                Dashboard + Server Actions
│   ├── overlay/[token]/          OBS-Overlay (Client-Komponente + eigenes CSS)
│   └── api/
│       ├── auth/twitch|spotify/  OAuth-Flows
│       ├── twitch/eventsub/      Chat- und Channel-Points-Webhook
│       ├── overlay/[token]/state Overlay-Daten + Player-Herzschlag
│       ├── bot/                  Schnittstelle für den optionalen IRC-Worker
│       ├── cron/sync             Aufräum-Cron (täglich) als doppelter Boden
│       └── health                Konfigurationscheck ohne Secrets
├── lib/
│   ├── bot/                      Command-Router, Rechte, Request-Pipeline, i18n
│   ├── music/                    Link-Erkennung aller Dienste, Titel-Heuristik
│   ├── twitch/                   OAuth, Helix, EventSub, Signaturprüfung
│   ├── spotify/                  OAuth, API, Link-Parser
│   ├── player/                   Sync, Übergabe an Spotify, Steuerung
│   ├── db/                       Repositories über Supabase
│   ├── overlay/                  Query-Parameter-Validierung
│   └── util/                     HTTP, Logging, Result, Formatierung
├── middleware.ts                 nonce-CSP + Zugangsschutz
supabase/migrations/              Schema, Funktionen, RLS
worker/                           optionaler IRC-Reader (siehe worker/README.md)
tests/                            603 Tests, inkl. echtem Postgres via PGlite
docs/                             Setup, Deployment, Architektur, OBS, Befehle
```

---

## Qualität

Jeder Push nach `main` durchläuft `.github/workflows/ci.yml`: Typecheck, Lint
und alle Tests. Erst wenn das grün ist, deployt der zweite Job nach Vercel und
prüft anschließend `/api/health` der Live-URL. Ein roter Test deployt nicht.

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # 603 Tests (532 Unit + 71 Postgres-Integration)
npm run build       # Produktionsbuild
```

Die Datenbanktests laufen gegen **echtes Postgres 17** (PGlite als WASM-Build) –
ohne Docker und ohne Supabase-Projekt. Genau dieser Test hat aufgedeckt, dass
`position` in Postgres ein reserviertes Wort ist und als Spaltenname in
`RETURNS TABLE` nicht erlaubt ist.

Selbstdiagnose im Betrieb:

```
GET /api/health          Umgebung + Datenbank, Statuscode 503 solange etwas fehlt
GET /api/health?deep=1   zusätzlich: welche Tabellen und Funktionen fehlen konkret
```

---

## Warum das so gebaut ist

Zwei Entscheidungen erklären fast das ganze Design – Details in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

1. **Chat über EventSub-Webhooks statt Dauer-IRC-Verbindung.**
   Serverless kann keine offene Socket-Verbindung halten. Twitch schickt
   Chat-Nachrichten stattdessen per HTTP – damit läuft der Bot ohne eigenen Server.
   Für sehr große Kanäle liegt ein optionaler IRC-Worker bei.

2. **Die Queue liegt bei uns, nicht bei Spotify.**
   Die Spotify-API kann nichts aus der eigenen Queue entfernen oder umsortieren.
   SongPilot hält die Reihenfolge in Postgres und gibt immer nur genau einen
   Song im Voraus an Spotify. Deshalb funktionieren `!wrongsong`, Vorziehen und
   `!clearqueue` wirklich – und nicht nur in der Anzeige.

---

## Sicherheit

Tokens liegen verschlüsselt in der Datenbank, RLS ist überall aktiv, Schlüssel
gehören nie ins Repo. Was SongPilot wie schützt und wie du eine Lücke **privat**
meldest: **[SECURITY.md](SECURITY.md)**.

---

## Lizenz & Hinweis

Kein offizielles Produkt von Twitch oder Spotify.
Spotify-Wiedergabesteuerung erfordert ein Premium-Konto.
