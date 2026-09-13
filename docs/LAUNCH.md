# SongPilot öffentlich anbieten

Alles, was nötig ist, bevor andere Streamer die Instanz mitbenutzen – und die
fertigen Texte für die Ankündigung.

---

## 1. Vorher zwingend erledigen

| Schritt | Warum | Status prüfen |
|---|---|---|
| `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` setzen | Anbieterkennzeichnung ist Pflicht, sobald das Angebot öffentlich beworben wird (§ 5 DDG). Ohne die Werte sagt `/rechtliches` das offen. | `/rechtliches` aufrufen |
| `SUPPORT_URL` setzen | Sonst fehlt der Trinkgeld-Knopf komplett (Absicht, kein Fehler). | Startseite unten |
| `/api/health?deep=1` grün | Tabellen und Funktionen vollständig. | `ok: true` |

Alle vier auf einmal – Werte anpassen:

```bash
npm run env:public -- \
  SUPPORT_URL=https://revolut.me/DEIN-NAME \
  LEGAL_NAME="Vorname Nachname" \
  LEGAL_ADDRESS="Musterweg 1|12345 Musterstadt|Deutschland" \
  LEGAL_EMAIL=du@example.com
```

Danach einmal neu deployen, sonst greifen die Werte nicht:

```bash
git commit --allow-empty -m "chore: Variablen uebernehmen" && git push
```

Hinweise:
- `LEGAL_ADDRESS` wird an `|` umgebrochen.
- Das Skript ersetzt bestehende Werte, statt sie zu verdoppeln – ein zweiter
  Eintrag mit gleichem Namen wuerde das Deployment zum Scheitern bringen.
- Es gibt Werte nie aus, nur deren Laenge.
- `npx vercel env add` funktioniert hier **nicht**: der Projekt-Token ist
  team-gebunden, die CLI versucht damit zuerst den Benutzer aufzuloesen und
  scheitert mit „User not found“. Alternativ geht der Weg über die
  Weboberfläche von Vercel.

---

## 2. Das Spotify-Limit – und wie SongPilot damit umgeht

Spotify lässt eine App im *Development Mode* nur **25 Nutzer** zu, und jeder
müsste einzeln mit E-Mail-Adresse im Spotify-Dashboard freigeschaltet werden.
*Extended Quota* verlangt ein Review, das für ein privates Hobbyprojekt
regelmäßig abgelehnt wird.

**Deshalb ist der Normalweg die eigene Spotify-App des Streamers.**

* Kein Nutzerlimit, keine Freischaltung durch dich, kein Warten.
* Die Spotify-Zugriffe laufen über den Zugang des Streamers, nicht über deinen.
  Das ist auch datenschutzrechtlich die sauberere Variante.
* Der Assistent unter `/dashboard/setup` zeigt jeden Wert kopierfertig an.
  Die häufigste Abbruchursache – eine falsch abgetippte Redirect-URI – ist
  damit ausgeschlossen.

Deine Plattform-App (`SPOTIFY_CLIENT_ID`) bleibt bestehen. Wer in die 25 Plätze
passt, kann sie weiter nutzen; alle anderen bekommen im Assistenten sofort den
richtigen Weg gezeigt. Du musst niemanden manuell freischalten.

> Bewusst **keine** Warteliste und kein „die ersten 25“. Künstliche Knappheit
> für ein dauerhaftes Plattformlimit erzeugt nur Nachfragen und enttäuschte
> Leute.

---

## 3. Warum SongPilot nichts kosten darf

Kurz: **Geld für den Bot zu verlangen, verbietet Spotify.** Nicht "ist heikel",
sondern steht so in der Developer Policy, Abschnitt IV:

> Except for the limited commercial uses for Non-Streaming SDAs (set out below)
> commercial uses are not permitted for SDAs. Some examples of commercial uses
> that are not allowed include: **the sale, whether integrated or as a standalone
> product, of a Streaming SDA** […] **or sale of access to any of the foregoing**;
> **any e-commerce (e.g., in-app payment or monetization) initiated via a
> Streaming SDA**; the sale of advertising, sponsorships, or promotions on the
> Streaming SDA itself.
>
> — [Spotify Developer Policy](https://developer.spotify.com/policy), Stand 15. Mai 2025

Die Ausnahme gilt nur für *Non-Streaming SDAs*. SongPilot ist keins: die App
steuert die Wiedergabe von Tonaufnahmen und verlangt deshalb Premium — genau
die Eigenschaft, an der dieselbe Regel Streaming festmacht.

"5 € dafür, dass jemand den Bot nutzen kann" ist damit wörtlich *sale of access
to a Streaming SDA*. Der Preis spielt keine Rolle, auch 1 € wäre es.

**Was passiert, wenn Spotify es bemerkt:** Entzug des API-Zugriffs. Nicht nur
für die Plattform-App, sondern potenziell für alles, was mit dem Konto
zusammenhängt. Du hättest dann zahlende Kunden ohne Produkt.

### Und das Trinkgeld?

Das ist ein Graubereich, aber ein deutlich anderer. Es ist keine Bezahlung *für*
etwas: keine Zahlung in der App, keine Freischaltung, keine Funktion hängt daran,
und es ist ausdrücklich als freiwillig gekennzeichnet. Damit fällt es nicht unter
"sale of access". Risikofrei ist es trotzdem nicht — `monetization initiated via
a Streaming SDA` ist weit formuliert.

Was das Trinkgeld unbedingt bleiben muss, damit die Unterscheidung trägt:
- kein Betrag schaltet irgendetwas frei
- keine Nennung, kein Badge, kein Vorrang beim Support
- keine "Pro"-Version, keine höheren Limits, keine Extras
- der Knopf bleibt außerhalb des Produktflusses (Startseite, Fußzeile, Dashboard —
  nie im Overlay, nie in einem Dialog, der eine Funktion blockiert)

Der Code hält das ein und dokumentiert es an Ort und Stelle
(`src/app/_components/support.tsx`). Wer das später aufweicht, verschiebt das
Ganze in die verbotene Kategorie.

### Wenn du trotzdem Geld verdienen willst

| Weg | Geht das? |
|---|---|
| Twitch-Subs, Bits, Donations auf **deinem** Kanal | Ja. Hat mit Spotifys Regeln nichts zu tun. |
| Trinkgeld für SongPilot | Graubereich, aktuell so umgesetzt, dass es trägt. |
| 5 € pro Nutzer / Abo / "Pro"-Version | Nein. Siehe oben. |
| Werbung auf der SongPilot-Seite | Nein — "sale of advertising … on the Streaming SDA itself". |
| Bezahlte Einrichtung als Dienstleistung | Faktisch dasselbe wie Zugang verkaufen. Finger weg. |

### Was zusätzlich dranhinge (falls du es je erwägst)

Selbst ohne Spotify wäre Geldnehmen kein kleiner Schritt:

- **Gewerbeanmeldung.** Verkauf ist gewerblich, auch nebenbei, auch bei 5 €.
- **Umsatzsteuer im EU-Ausland.** Digitale Leistungen an Verbraucher in anderen
  EU-Ländern werden ab dem ersten Euro im Land des Käufers besteuert
  (OSS-Verfahren). Die Kleinunternehmerregelung deckt das *nicht* ab.
- **Widerrufsrecht.** 14 Tage für Verbraucher; bei digitalen Leistungen brauchst
  du eine ausdrückliche Zustimmung zum sofortigen Beginn plus Verzichtserklärung.
- **AGB** und ein Impressum, das dann zwingend vollständig ist.
- **Revolut.** `revolut.me` ist ein Privatkonto. Geschäftliche Einnahmen darüber
  verstoßen gegen Revoluts Privatkunden-Bedingungen — im schlimmsten Fall wird
  das Konto eingefroren, mit dem Guthaben darin.
- **Keine Automatik.** Revolut hat keine Kasse und keine Rückmeldung an den
  Server. Jede Zahlung müsstest du von Hand prüfen und freischalten.

---

## 4. Was der Betrieb kostet

| Posten | Tarif | Grenze |
|---|---|---|
| Vercel | Hobby | 100 GB Bandbreite, 1 Cron pro Tag |
| Supabase | Free | 500 MB Datenbank |
| Twitch EventSub | – | 10.000 Subscriptions pro App |
| Spotify | pro Streamer | eigene App = eigenes Kontingent |

Der Engpass ist nicht die Nutzerzahl, sondern **gleichzeitig laufende Overlays**:
jedes offene Overlay ruft alle paar Sekunden `/api/overlay/…/state` auf. Der
3,5-Sekunden-Cache davor begrenzt die Spotify-Aufrufe, die Vercel-Invocations
aber nicht. Realistisch sind auf Hobby einige Dutzend parallel sendende Kanäle.

Wenn es eng wird, in dieser Reihenfolge:
1. Poll-Intervall im Overlay erhöhen (2 s → 4 s halbiert die Last)
2. Vercel Pro
3. Alte Kanäle ohne Aktivität aufräumen

---

## 5. Ankündigung auf X/Twitter

### Einzelner Post

```
Ich habe SongPilot gebaut: kostenlose Song-Requests für Twitch, direkt in Spotify.

Chat schreibt !sr <Song oder Link> – SongPilot findet den Track und spielt ihn ab.
Auch aus Apple-Music-, YouTube- und SoundCloud-Links.

Mit OBS-Overlay, Vote-Skip, Limits und Sperrlisten.

songpilot.vercel.app
```

### Thread, falls es läuft

**1/5**
```
Ich habe SongPilot gebaut: kostenlose Song-Requests für Twitch, direkt in Spotify.
Dein Chat schreibt !sr, der Song landet punktgenau in deiner Wiedergabe.
```

**2/5**
```
Der Unterschied zu anderen Bots: SongPilot schreibt nicht einfach in die
Spotify-Queue. Aus der kann man nämlich nichts mehr entfernen.

SongPilot hält die Reihenfolge selbst und übergibt immer nur den nächsten Song.
Deshalb funktionieren remove, vorziehen und leeren wirklich.
```

**3/5**
```
Links von Apple Music, YouTube, Deezer, SoundCloud und Tidal werden automatisch
zum passenden Spotify-Track aufgelöst – über Titel, Interpret und Spieldauer.

Die Spieldauer entscheidet zuverlässig zwischen Original, Remix und Live-Fassung.
```

**4/5**
```
Dazu: OBS-Overlay in vier Varianten, Vote-Skip, Cooldowns, Limits pro Rolle,
Sperrlisten und ein Vertrauten-System – Mod-Befehle für einzelne Zuschauer,
ohne sie zu Mods zu machen.

Jeder Wunsch kann automatisch in einer Stream-Playlist landen.
```

**5/5**
```
Kostenlos, ohne Konto bei Dritten.

Einmalig verbindest du deine eigene Spotify-App – dauert fünf Minuten, der
Assistent zeigt jeden Wert kopierfertig an. Dafür gibt es kein Nutzerlimit.

songpilot.vercel.app
```

### Wenn jemand fragt „warum kostenlos?“

```
Weil ich es für meinen eigenen Stream gebaut habe und Hosting auf dem Tarif
nichts extra kostet. Es gibt einen Trinkgeld-Knopf, freiwillig, ohne
Gegenleistung – alle Funktionen bleiben für alle offen.
```

---

## 6. Was du erwarten solltest

Die drei wahrscheinlichsten Probleme nach einer Ankündigung:

1. **„Kein aktives Gerät“** – Abstand die häufigste Rückfrage. Spotify nimmt
   Befehle nur an, wenn irgendwo abgespielt wird. Steht in `/hilfe` an erster
   Stelle; verlinke die Seite direkt mit.
2. **Ohne Premium geht die Wiedergabe nicht.** Das ist Spotifys Regel, nicht
   deine – aber du wirst dafür verantwortlich gemacht. Steht deshalb schon auf
   der Startseite.
3. **Musikrechte.** Ob Musik im Stream laufen darf, ist Sache des Streamers.
   Steht in der Fußzeile und unter `/rechtliches`; nimm es nie auf deine Kappe.
