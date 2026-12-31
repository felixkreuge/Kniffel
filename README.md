# 🎲 Kniffel Berlin

Live-Kniffel gegen deine Kumpels – **mobile first**, blau-weiß, ehrlich auf dem Server gewürfelt.

## Features
- **Online-Duell live** per 4-stelligem Code, WhatsApp-Link oder direkter Herausforderung über den Benutzernamen
- Würfe, gehaltene Würfel und Emoji-Reaktionen des Gegners in Echtzeit, Online-Anzeige, Revanche, Aufgeben
- **Solo-Training** (zählt in die Statistik), **gegen Bot „Kalle“**, **Pass & Play** für 2–4 Leute an einem Handy
- **Spieltisch im Kachel-Layout:** alle 13 Felder auf einen Blick, Würfelschale, 3 Becher als Wurfanzeige, Spieler-Avatare
- **Coins & Level:** Coins + XP für jedes Spiel (Sieg, Punkte, Kniffel), Level-Up-Bonus, tägliches Gratis-Glücksrad
- **Shop:** 9 Becher, 11 Würfel, 7 Hintergründe, Würfel-Designer, Saal-Designs (Kartenrücken, Flotten, Bierdeckel, Buchstaben-Kacheln) – teils erst ab bestimmtem Level; der Gegner sieht dein Design
- **Casino (Spielgeld):** Roulette, einarmiger Bandit, Glücksrad, Über/Unter 7, Münzwurf – alles serverseitig ausgewürfelt
- **Spielesaal:** Schiffe versenken, Schocken (mit Jule & Schock doof), Mau-Mau, Stadt-Land-Fluss –
  live, nebenbei, **gegen Bots** (Kalle, Uschi, Atze, Moni, Dieter 🤖) oder **Pass & Play** an einem Handy; Einsatz optional,
  „?“-Regeln im Spiel, Not-Aus pro Spiel im Admin-Bereich
- **Rangliste** nach XP, im Spielesaal zusätzlich pro Spiel (ab 10 Partien gegen Menschen)
- **Statistiken:** Spielesaal-Tab pro Spiel (Siegquote, Serie, Glücks-Check, Spielspezifisches, Gegner, Verlauf); Glücks-Check aller geworfenen Würfel, Siegquote, Ø, Rekord, Kniffel, Trefferquote je Feld, Verlauf, direkter Vergleich
- Regeln: Klassik + optional Extra-Kniffel-Bonus (+100) und Joker-Regel
- Schütteln zum Würfeln, Sound & Vibration, als App installierbar (PWA)
- Login nur mit Benutzername + Passwort (ab 6 Zeichen)

## Technik
| Teil | |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind, Framer Motion |
| Backend | Supabase: Postgres, Auth, Realtime |
| Spiellogik | Postgres-Funktionen (`roll_dice`, `score_category`, …) – Clients können nicht schummeln |
| Hosting | GitHub Pages via GitHub Actions |

Der Benutzername wird intern auf `<name>@spieler.kniffel-berlin.de` abgebildet; E-Mail-Bestätigung ist im Supabase-Projekt abgeschaltet.

## Entwickeln
```bash
npm install
npm run dev          # http://localhost:5173
npm test             # Regel-Tests (Vitest)
npm run test:sql     # Server-Logik gegen lokales Wegwerf-Postgres
npm run e2e          # 2 Handys spielen ein komplettes Duell gegen das echte Supabase (nur Testaccounts e2eTest1–3)
```

## Datenbank
Migrationen liegen in `supabase/migrations/`. Die Regeln existieren doppelt (TypeScript für die Anzeige,
SQL für die Wahrheit) – `src/lib/vectors.json` stellt sicher, dass beide identisch rechnen.
Für Pass & Play sind die Saal-Spiele in `src/games/<spiel>/rules.ts` nachgebaut; `src/games/vectors-saal.json`
(erzeugt mit `npx vite-node scripts/gen-saal-vectors.ts`) prüft sie gegen SQL. Jeder Zug landet in `match_moves`
(Statistik), Bots ziehen über `match_bot_step`.
