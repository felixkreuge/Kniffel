# Checkliste für neue Saal-Spiele

Verbindlich für `/neues-spiel`. Abschnitte: §1 Steckbrief · §2 Fundament 2.0 · §3 Module · §4 Statistik ·
§5 Design · §6 Weitere Punkte · §7 Lessons learned.

---

## §1 Steckbrief-Vorlage (`docs/spiele/<id>.md`)

```markdown
# <Name> <Icon>
Status: geplant | gebaut · id: `<id>` · Spieler: x–y · Dauer: ~z Min.

## Regeln
- Aufbau, Ablauf eines Zugs, Spielende, Sieger
- Sonderfälle, Gleichstand, Patt, was passiert bei 2 vs. 6 Spielern
- Einstellbare Regeln (max. ~5) mit Standardwert

## Modi
| Live | Nebenbei | Gegen Bot | Pass & Play | Einsatz |
|---|---|---|---|---|
| ✅ Zeitlimit … | ✅ … | ✅/⚠️/❌ Begründung | ✅/⚠️/❌ Begründung | ✅/❌ |

## Daten & Geheimnisse
- `matches.state` (alle sehen): …
- `match_private` (nur ich): …
- `match_hidden` (niemand): …
- `match_moves`-Typen: `type` + `data` je Zugart
- Server-Funktionen: Name(Parameter) → was geprüft wird

## Bot
Strategie in 3–5 Regeln, eine Stärke, Name/Avatar.

## Fairness & Wirtschaft
- Startspieler-Vorteil, max. Spiellänge, Patt-Ausweg
- Belohnung (Standard `match_finish` oder Abweichung + Begründung), `progress`-Schwelle gegen Farming

## Statistik
| Kennzahl | Kategorie (§4) | Berechnung aus `match_moves` | Darstellung |
|---|---|---|---|
(6–10 Zeilen)

## Design
- Kachel: Icon, Farbverlauf `from-[#…] to-[#…]`, Untertitel (≤ 40 Zeichen)
- ASCII-Skizze 390×844 (oben Info, Mitte Spielfläche, unten Aktionen)
- Großmoment (genau einer), Sounds, Animationen
- Wiederverwendete Bausteine

## Shop
Wiederverwendung oder neue Items (max. 3–4, Preis/Level im bestehenden Raster)

## Regeltext („?“-Sheet, max. 10 Zeilen)

## Tests
SQL-Fälle, E2E-Szenarien, Balancing-Simulation
```

---

## §2 Fundament 2.0 (einmalig, vor dem ersten neuen Spiel)

✅ **Erledigt 2026-12-03** (`0015_fundament2.sql`, `0016_saal_shop.sql`, `src/games/`, `LocalMatch.tsx`, `SaalStats.tsx`). Neue Spiele hängen sich nur noch ein.

Prüfen, ob vorhanden; sonst als Schritt 0 bauen und separat committen:
1. **Registry-Tabelle `match_games`** (id, name, min, max, has_bot, has_local, has_secret, enabled, added_at) ersetzt
   die festen `check (game in …)` / `match_max()` aus `0011_matches_ships.sql`. `enabled = false` = Not-Aus:
   Spiel verschwindet aus dem Saal, laufende Partien werden mit Einsatz-Rückgabe abgebrochen.
2. **`match_moves`** (match_id, user_id, nr, type, data jsonb, at) + Index; jede Zug-Funktion schreibt hinein.
   Schiffe versenken nachrüsten.
3. **Bot-Plätze**: `match_players.is_bot`, Bot-Profil(e) (z. B. „Kalle“), `match_bot_step(id)` → `<id>_bot_move`,
   nach jedem Zug und in `match_tick`. Bot-Partien: keine Coins, halbe XP, kein Einsatz.
4. **Pass & Play** für Saal-Spiele: lokal ohne Server (Muster `src/pages/LocalGame.tsx`), Regeln aus
   `src/games/<id>/rules.ts`, Übergabe-Bildschirm „Handy an X geben“ bei Geheimem. Keine Coins/Statistik.
5. **`match_stats(game)`** für die gemeinsamen Kennzahlen (§4 Ebene 1) + Spielesaal-Tab in `Stats.tsx`
   + Rangliste pro Spiel.
6. **Regeln-Sheet** „?“ in der TopBar von `MatchPage.tsx` (Kurzregeln + aktive Einstellungen; beim ersten Spiel automatisch).
7. **Modus-Auswahl** in `NewMatch.tsx`: Live · Nebenbei · Gegen Bot · Pass & Play (ausgegraut, wenn nicht möglich).
8. **Frontend-Registry** in `types.ts` erweitert um `modes`, `homeTurn(m, me)`, `rules`, `isNew`.
9. **Admin**: laufende Saal-Partien sehen/abbrechen im `AdminPanel`.

---

## §3 Betroffene Module – jedes Spiel klärt jede Zeile

| Modul | Pflicht |
|---|---|
| Startseite / Spielesaal | Kachel (Icon, Verlauf, Untertitel), „Du bist dran“-Logik, „Laufende Spiele“, „NEU“-Badge 2 Wochen |
| Einladen / Lobby | min/max, Regel-Toggles + Defaults; Code/WhatsApp/Revanche laufen über das Fundament |
| Modi | Live · Nebenbei · Bot · Pass & Play · Einsatz – je ✅/⚠️/❌ mit Begründung |
| Coins & XP | Standard `match_finish` (Sieg 40 + 15 je weiterem Spieler / 120 XP, sonst 10 / 40). Coins pro Minute ≈ Kniffel |
| Anti-Farming | `state.progress` hochzählen; frühes Aufgeben = keine Siegprämie |
| Level | Freischaltung (Standard: ab Level 1) |
| Shop | Wiederverwendung oder max. 3–4 neue Items (Preise 300–8000, Level 1–12, Kategorie in `shop_items.kind`) |
| Statistik / Rangliste | §4 vollständig |
| Chat / Emojis | kommt aus `MatchPage` – nur prüfen, dass nichts verdeckt wird |
| Zeitlimits / Offline | `deadline` + `match_tick`; abgelaufener Zug = Bot-Zug; Wiederverbinden testen |
| Sicherheit | RLS über Fundament-Tabellen, nur `security definer`-RPCs, `grant execute` nur `authenticated`, `get_advisors` nach Einspielen |
| Casino | nicht anfassen |
| „Was ist neu“ | einmaliger Hinweis beim nächsten App-Start |
| Recht | nur Gattungsspiele/eigene Ideen, keine Marken- oder Produktnamen |
| Supabase Free Tier | keine riesigen `state`-Objekte, Realtime nur auf die eigene Partie |

---

## §4 Statistik

Vorbild: Kniffel-Statistik (`player_stats()` in `supabase/migrations/0007_group_games.sql`, `src/pages/Stats.tsx`).
Datengrundlage ist `match_moves` – damit lassen sich Kennzahlen auch rückwirkend berechnen.

### Ebene 1 – gemeinsam (aus `match_stats`)
Spiele/Siege/Niederlagen/Unentschieden (getrennt Live, Nebenbei, Bot) · Siegquote gesamt + letzte 20 (Form) ·
Siegesserie aktuell + längste · Ø Spieldauer · Ø Züge · Aufgaben (selbst/Gegner) · Pott-Bilanz ·
direkter Vergleich pro Gegner · Verlauf der letzten 40 Partien · Rangliste pro Spiel (ab 10 Spielen).
Pass & Play zählt nicht.

### Ebene 2 – spielspezifisch (6–10 Kennzahlen, aus allen Kategorien)
1. **Glücks-Check** – Verteilung gegen Erwartung (Würfelaugen, Karten, Buchstaben …)
2. **Können/Effizienz** – Trefferquote, Ø Punkte/Runde, Ø Würfe …
3. **Rekorde** – schnellster Sieg, höchste Punktzahl, längste Serie
4. **Großmomente** – zählt den Großmoment des Spiels
5. **Lustiges/Peinliches** – vergessene Ansagen, Strafkarten, Lieblings-…

### Darstellung
Spielesaal-Tab → Spiel-Chips mit Icon → 4 Kopf-Kacheln (Spiele, Siegquote, Serie, Rekord) → Glücks-Check →
Spielspezifisches → Verlauf → Gegner. Leerer Zustand mit Start-Knopf. Nur bestehende Komponenten/Diagrammstile.

### Tests
SQL: simulierte Partie → erwartete Zahlen (inkl. Bot, Aufgabe). E2E: neue Partie taucht im Tab auf.

---

## §5 Design

- 390×844 Hochformat; Info oben, Spielfläche Mitte, **Aktionen unten in der Daumenzone**; Touch ≥ 48 px; kein Hover.
- Farben nur aus dem Theme (`src/index.css`): `hertha`, `hertha-light`, `navy`, `night`, `ink`, `muted`, `cyan`,
  `gold` (nur besondere Momente), `win`, `loss`. Eigene Spielfarbe nur im Kachel-Verlauf `GAMES.grad` und sparsam als Akzent.
- Bausteine: `.glass`, `rounded-2xl`, `.btn-primary`/`.btn-white`/`.btn-gold`, Höhen `h-12`/`h-14`, `TopBar`, `Sheet`,
  `Toggle`, `useToast`; Zahlen/Codes in `font-mono`; Großmoment in Outfit fett kursiv mit `text-glow`.
- Bewegung: Framer Motion (`whileTap={{ scale: 0.97 }}`, Spring-Einblendungen), `fx` für Sound + Vibration,
  Konfetti nur beim echten Highlight. **Genau ein** Großmoment pro Spiel (wie „KNIFFEL!“, „Versenkt!“).
- Würfelspiele nutzen `Die`/`Cup` mit den gekauften Designs – der Gegner sieht dein Design.
- Zugänglichkeit: nichts nur über Farbe unterscheiden (Symbole dazu), Text ≥ 14 px (Kleingedrucktes ≥ 11 px wie bisher).
- Texte Deutsch, locker, Berliner Ton, kurz. `data-testid` nach Schema `<id>-<element>`.
- Abschluss: Screenshots neben Schiffe versenken/Kniffel legen – Abstände, Karten, Buttons, Schriftgrößen gleich?

---

## §6 Weitere Punkte, die jedes Spiel abhakt
- [ ] Regeltext fürs „?“-Sheet
- [ ] Einstellungen pro Partie gespeichert; spätere Regeländerungen brechen laufende Partien nicht
- [ ] Bot-Strategie + Auto-Zug bei Zeitablauf
- [ ] Balancing-Simulation (Bot vs. Bot) mit Zahlen im Bericht
- [ ] Coins/XP pro Minute verglichen
- [ ] 2–3 Sounds
- [ ] „NEU“-Badge + „Was ist neu“-Hinweis
- [ ] Startseite bleibt übersichtlich (ab vielen Spielen Raster prüfen)
- [ ] Migration live **vor** dem Push, danach `get_advisors`

---

## §7 Lessons learned
<!-- Nach jedem Spiel ergänzen: Datum, Spiel, Stolperfalle, wie gelöst. Kurz halten. -->
- 2026-12 · Schiffe versenken (vor dem Skill gebaut): Platzierungsphase braucht eigene „Du bist dran“-Logik auf der
  Startseite (`state.phase === 'place'`), weil dort beide gleichzeitig dran sind.
- 2026-12-03 · Fundament 2.0: Bots ziehen über `match_as()` (setzt `request.jwt.claim.sub`), damit alle Zug-Funktionen
  unverändert bleiben. Immer die alte Identität zurücksetzen. Bei einer Ausnahme greift `<spiel>_timeout`.
- 2026-12-03 · Bots als echte `auth.users` + `profiles.is_bot` → **überall filtern**: Rangliste, Admin-Liste, Spielersuche,
  Profil-Zähler in Tests.
- 2026-12-03 · Pass & Play: TS-Regeln spiegeln SQL 1:1, Gleichheit über Saal-Vektoren. JS-Falle: `null >= 0` ist `true`
  → `typeof x === 'number'` prüfen.
- 2026-12-03 · `match_stats` braucht `plpgsql` + Temp-Tabelle (`volatile`), sonst ist `create temp table` verboten.
  jsonb-Minus mit Literal: `- 'key'::text` casten.
- 2026-12-03 · `data-testid` im Saal eindeutig präfixen (`saal-mode-*`), Kniffel hat schon `mode-bot`.
