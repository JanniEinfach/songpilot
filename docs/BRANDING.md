# Profilbild für den Bot-Account

Fertige Prompts für Gemini (Nano Banana) — einfach kopieren und einfügen.

---

## Die Farben des Projekts

Diese Werte stehen so in `src/app/globals.css` und stecken in jedem Prompt drin,
damit das Bild neben Dashboard und Overlay nicht fremd wirkt.

| Rolle | Hex | wofür |
|---|---|---|
| Mint | `#00DFA2` | der Akzent, alles Aktive |
| Mint dunkel | `#00A16F` | Verläufe, Tiefe |
| Violett | `#A76EF8` | zweiter Akzent, Lichtkanten |
| Fast-Schwarz | `#03040B` | Hintergrund |
| Fläche | `#121421` | Körper, Gehäuse |

---

## Worauf es bei einem Twitch-Avatar ankommt

Das sind keine Geschmacksfragen, sondern die Gründe, warum in den Prompts
bestimmte Dinge ausdrücklich verlangt werden:

- **Twitch schneidet rund zu.** Alles Wichtige muss weit innen liegen, sonst
  wird es abgeschnitten.
- **Im Chat ist es winzig.** Etwa 30 Pixel. Feine Linien und Details
  verschwinden zu Matsch — deshalb große, klare Formen.
- **Kein Text.** Buchstaben sind bei der Größe unlesbar und sehen aus wie
  Dreck auf dem Bildschirm.
- **Eigener Hintergrund, nicht transparent.** Twitch zeigt hell und dunkel —
  ein transparenter PNG sieht in einem der beiden Modi kaputt aus.
- **Quadratisch hochladen**, mindestens 256×256.

---

## Prompt 1 — Maskottchen (Empfehlung)

Am besten für Twitch: Ein Gesicht erkennt man auch winzig wieder, und es wirkt
sympathischer als ein abstraktes Zeichen.

```
Twitch bot avatar, mascot style, square 1:1.

A friendly rounded robot head wearing chunky over-ear headphones, seen
straight on, centred. The head is a smooth dark charcoal shell (#121421) with
a soft matte finish and gently rounded edges. Its single wide visor eye glows
bright mint green (#00DFA2), and inside that glow sits one small stylised
music note as the highlight. The headphone ear cups catch a thin violet rim
light (#A76EF8) along their top-left edge.

Background: deep near-black navy (#03040B) with a soft radial mint glow behind
the head, like a studio lit at night.

Bold, simple silhouette that stays readable when shrunk to 32 pixels and
cropped to a circle. Keep all important detail well inside the central circle
and leave generous breathing room at the edges. Clean vector-like rendering
with soft depth, not photorealistic.

No text, no letters, no numbers, no watermark, no border frame.
```

---

## Prompt 2 — Markenzeichen

Passt am genauesten zur Website: ruhig, grafisch, ohne Figur.

```
Minimal app icon for a music bot, square 1:1, centred composition.

A single stylised eighth note whose stem stretches into a smooth upward flight
path, like the trail of a paper plane taking off. The note and trail are a
gradient from mint green (#00DFA2) at the head to violet (#A76EF8) at the tip
of the trail. The shape is thick and confident, drawn with even line weight,
no thin details.

Background: deep near-black navy (#03040B) with a very subtle darker-to-lighter
radial gradient and a faint mint halo directly behind the mark.

Flat modern vector style with one soft inner shadow for depth. Strong contrast
between mark and background. Must stay instantly recognisable at 32 pixels and
when cropped to a circle — keep the mark well inside the middle of the frame.

No text, no letters, no numbers, no watermark, no border.
```

---

## Prompt 3 — Cockpit

Greift den Namen auf. Ungewöhnlicher, fällt zwischen anderen Bots auf.

```
Square 1:1 icon, dark aviation theme, viewed head on.

A round cockpit window seen from inside a dark aircraft at night. Through the
glass, instead of a horizon, runs a glowing mint green (#00DFA2) audio
waveform stretching left to right across the view. Above it, a few tiny violet
(#A76EF8) stars. The cockpit frame is dark charcoal (#121421) with a soft
highlight along its upper-left curve, suggesting thick rounded metal.

Background outside the frame: near-black navy (#03040B).

Simple, graphic, high contrast. The waveform is the hero and must remain
visible at 32 pixels. Keep the whole cockpit circle inside the frame with
margin around it so a circular crop does not cut the rim.

No text, no letters, no numbers, no cockpit instruments, no watermark.
```

---

## Wenn das Ergebnis nicht passt

Kleine Zusätze am Ende des Prompts, je nach Problem:

| Problem | anhängen |
|---|---|
| zu unruhig, zu viele Details | `Simplify drastically. Fewer shapes, larger forms, more empty space.` |
| zu dunkel, geht im Chat unter | `Increase the brightness and size of the mint glow so the icon reads clearly against a dark background.` |
| Rand wird abgeschnitten | `Zoom out. The subject should fill only the middle 70 percent of the frame.` |
| wirkt zu verspielt | `More serious and restrained. Precise geometry, no cartoon exaggeration.` |
| wirkt zu steril | `Warmer and more characterful, slightly friendlier proportions.` |

## Vorher prüfen

Das Bild auf **32×32 Pixel verkleinern** und ansehen. Ist dann nicht mehr
erkennbar, was es darstellt, taugt es nicht als Avatar — egal wie gut es in
groß aussieht. Das ist die Größe, in der es die meisten Zuschauer sehen.
