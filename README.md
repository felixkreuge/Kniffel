# 🎲 Kniffel Berlin

Live-Kniffel gegen deine Kumpels – **mobile first**, blau-weiß, ehrlich auf dem Server gewürfelt.

## Features
- **Online-Duell live** per 4-stelligem Code, WhatsApp-Link oder direkter Herausforderung über den Benutzernamen
- Würfe, gehaltene Würfel und Emoji-Reaktionen des Gegners in Echtzeit, Online-Anzeige, Revanche, Aufgeben
- **Solo-Training** (zählt in die Statistik), **gegen Bot „Kalle“**, **Pass & Play** für 2–4 Leute an einem Handy
- **Kabine:** 8 Würfelbecher, Würfel-Designer (10 Vorlagen, Farben, Material, Augen-Stil) – der Gegner sieht dein Design
- **Statistiken:** Glücks-Check aller geworfenen Würfel, Siegquote, Ø, Rekord, Kniffel, Trefferquote je Feld, Verlauf, direkter Vergleich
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
npm run e2e          # 2 Handys spielen ein komplettes Duell gegen das echte Supabase
```

## Datenbank
Migrationen liegen in `supabase/migrations/`. Die Regeln existieren doppelt (TypeScript für die Anzeige,
SQL für die Wahrheit) – `src/lib/vectors.json` stellt sicher, dass beide identisch rechnen.
