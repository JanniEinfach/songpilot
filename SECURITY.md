# Sicherheit

## Eine Lücke gefunden?

Bitte **kein öffentliches Issue** aufmachen – sonst kennt jeder die Lücke, bevor
sie geschlossen ist. Stattdessen im Repo unter **Security → Report a
vulnerability** privat melden.

Hilfreich sind: was betroffen ist, wie es sich auslösen lässt und was ein
Angreifer damit erreichen könnte. Bitte keine fremden Instanzen oder Konten
angreifen, um eine Lücke zu belegen – eine eigene Instanz reicht
([docs/SELBST-HOSTEN.md](docs/SELBST-HOSTEN.md)).

Unterstützt wird jeweils der aktuelle Stand von `main`. Wer selbst hostet,
bekommt Korrekturen über ein Update seines Forks.

## Wie SongPilot Daten schützt

| Bereich | Schutz |
|---------|--------|
| OAuth-Tokens (Twitch, Spotify, Bot) | AES-256-GCM-verschlüsselt in der Datenbank, Schlüssel nur in der Umgebung (`ENCRYPTION_KEY`) |
| Datenbank | RLS auf allen Tabellen ohne Policies, `anon`/`authenticated` ohne Rechte; nur der Server spricht mit dem Service-Key, der nie an den Browser geht |
| Datenbank-Funktionen | `sp_*` laufen als `SECURITY DEFINER` mit festem `search_path` und sind nur für `service_role` ausführbar |
| Anmeldung | signiertes Session-Cookie (HS256, httpOnly); OAuth-State einmalig, mit Ablaufzeit und an den startenden Browser gebunden |
| Private Instanz | `ALLOWED_TWITCH_LOGINS` lässt nur freigeschaltete Twitch-Accounts herein |
| Twitch-Webhooks | HMAC-Signatur mit einem pro Kanal abgeleiteten Secret, Zeitfenster gegen Wiederholung, Duplikate werden verworfen |
| Interne Endpunkte | Cron und Worker-Schnittstelle nur mit Secret; im Betrieb ohne Secret gesperrt |
| Links im Chat | abgerufen werden nur bekannte Musikdienste per HTTPS, auch nach Weiterleitungen (kein SSRF) |
| Browser | Content-Security-Policy mit Nonce, `frame-ancestors 'self'`, HSTS, `nosniff` |
| Overlay | geheimes, jederzeit erneuerbares Token in der URL |

Mehr zum Aufbau: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Für alle, die selbst hosten

- Schlüssel nur in `.env.local` oder in den Vercel-Einstellungen – nie im Repo.
- `ALLOWED_TWITCH_LOGINS` setzen, wenn die Instanz nur für dich ist.
- Updates zeitnah einspielen; was bei einem geleakten Schlüssel zu tun ist, steht
  in [docs/SELBST-HOSTEN.md](docs/SELBST-HOSTEN.md#sicherheit).
