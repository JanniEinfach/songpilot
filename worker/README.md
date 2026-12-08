# SongPilot IRC-Worker (optional)

Der Standardweg fuer Chat ist **Twitch EventSub per Webhook** – komplett serverless,
kein Worker noetig. Dieser Worker ist die Alternative fuer sehr grosse Kanaele.

## Wann brauche ich den?

| Situation | Empfehlung |
|-----------|------------|
| Bis ~ ein paar hundert Chat-Nachrichten/Minute | EventSub (nichts tun) |
| Sehr grosse Kanaele, Function-Invocations zu teuer | Worker |
| Du willst den Bot lokal ohne oeffentliche URL testen | Worker |

## Wie er funktioniert

1. Holt die Kanalliste von `GET /api/bot/channels` (nur Login + Prefix).
2. Verbindet sich **anonym** per IRC (`justinfan…`) – ohne jedes Token.
3. Filtert lokal: nur Nachrichten, die mit dem Prefix des Kanals beginnen.
4. Schickt diese an `POST /api/bot/command`.
5. Die Antwort in den Chat verschickt die API mit den dort verschluesselt
   gespeicherten Tokens. Der Worker sieht nie ein Secret von Twitch/Spotify.

## Starten

```bash
APP_URL=https://deine-app.vercel.app \
INTERNAL_API_SECRET=dasselbe_wie_in_vercel \
node worker/index.mjs
```

Lokal neben `npm start` (liest `APP_URL` und `INTERNAL_API_SECRET` aus
`.env.local`, siehe [docs/SELBST-HOSTEN.md](../docs/SELBST-HOSTEN.md), Weg C):

```bash
npm run worker:local
```

Keine npm-Abhaengigkeiten, benoetigt Node >= 22 (eingebautes WebSocket).

## Als Dienst betreiben

### systemd

```ini
[Unit]
Description=SongPilot IRC Worker
After=network-online.target

[Service]
Environment=APP_URL=https://deine-app.vercel.app
Environment=INTERNAL_API_SECRET=...
ExecStart=/usr/bin/node /opt/songpilot/worker/index.mjs
Restart=always
RestartSec=5
User=songpilot

[Install]
WantedBy=multi-user.target
```

### Docker

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY worker/index.mjs ./worker/index.mjs
CMD ["node", "worker/index.mjs"]
```

## Beide Wege parallel?

Moeglich, aber unnoetig: dann wird jeder Command zweimal verarbeitet.
Wenn du den Worker nutzt, loesche die `channel.chat.message`-Subscription
(im Dashboard Spotify/Chat trennen und neu verbinden legt sie wieder an) oder
setze `reply_mode = silent` fuer den doppelten Pfad. Empfehlung: genau einen Weg.
