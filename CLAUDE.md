# Kniffel Berlin – Projektregeln

Mobile-first Spiele-App für eine Kumpelrunde: Kniffel (Online, Solo, Bot, Pass & Play), Spielesaal (weitere Spiele),
Casino mit Spielgeld, Coins/XP/Level, Shop, Statistik. Sprache in App, Docs und Commits: **Deutsch**, locker, kurz.

## Stack
- React 18 + TypeScript + Vite, Tailwind v4 (Theme in `src/index.css`), Framer Motion, react-router (Hash-Routing)
- Supabase: Postgres, Auth, Realtime. Migrationen in `supabase/migrations/NNNN_name.sql`
- Hosting: GitHub Pages. **Jeder Push auf `main` oder `claude/**` testet, baut und veröffentlicht sofort** (`.github/workflows/deploy.yml`)

## Harte Regeln
- **Spiellogik und Zufall nur auf dem Server** (Postgres-Funktionen, `security definer`, `set search_path = public`).
  Clients rufen nur RPCs auf und lesen per RLS. Niemand darf schummeln oder Geheimes sehen können.
- Geheimes im Spielesaal: öffentlich → `matches.state`, nur ein Spieler → `match_private`, niemand → `match_hidden`.
- **Migrationen sind idempotent** (`create … if not exists`, `create or replace`, `drop policy if exists`, `on conflict`):
  `supabase/tests/run.sh` spielt alle Migrationen zweimal ein.
- Regeln, die im Client angezeigt werden, existieren doppelt (TS + SQL). Gleichheit über Vektor-Tests absichern (`src/lib/vectors.json`).
- Coins/XP nur über `grant_reward` bzw. `match_finish`; kein Coin-Farming durch frühes Aufgeben (`state.progress`).
- **Reihenfolge beim Ausrollen:** Migration zuerst live einspielen (Supabase-Connector), **dann** pushen. Sonst ruft die
  veröffentlichte App Funktionen auf, die es noch nicht gibt.

## Befehle
```bash
npm test            # Vitest (Regeln)
npm run test:sql    # alle Migrationen + SQL-Tests gegen Wegwerf-Postgres
npm run build       # tsc + vite
npm run e2e         # Playwright gegen das echte Supabase (Handy-Viewport)
```

## Design
- Ausgelegt auf 390×844, Hochformat, Daumenzone unten, Touch-Ziele ≥ 48 px, kein Hover, Dark.
- Farben nur aus dem Theme: `hertha` `hertha-light` `navy` `night` `ink` `muted` `cyan` `gold` `win` `loss`.
- Bausteine: `.glass`, `.btn-primary` / `.btn-white` / `.btn-gold`, `rounded-2xl`, Buttons `h-12`/`h-14`,
  `TopBar`, `Sheet`, `Toggle`, `useToast` (`src/components/ui.tsx`), `fx` für Sound + Vibration (`src/lib/fx.ts`),
  Würfel/Becher `Die`/`Cup` mit den gekauften Designs (`src/lib/cosmetics.ts`).
- Schrift Outfit (fett/kursiv für Großmomente), `font-mono` für Zahlen und Codes.
- Kein offizielles Vereinslogo, keine Markennamen.
- `data-testid` für alles, was E2E-Tests anklicken.

## Wo was liegt
- Kniffel: `src/pages/OnlineGame.tsx`, `LocalGame.tsx`, `components/GameView.tsx`, `lib/scoring.ts`, `lib/bot.ts`
- 6er-Kniffel: `rules.variant = 'six'`, alle Unterschiede über `kit(rules)` in `lib/scoring.ts` (SQL: `kniffel_cats`, `kniffel6_score`, Stand Migration 0018; Regeln: yatzy.com/de/regeln#six-dice + Unter 10, Über 33, Kniffel), Vektoren `lib/vectors6.json`
- Zettel (am Tisch würfeln, am Handy eintragen): `src/pages/Zettel.tsx`, `lib/zettel.ts`; Stand nur lokal, Wertung am Ende per `paper_submit`/`paper_answer` (Migration 0017)
- `src/lib/server.ts`: Schalter `SERVER_17` (Migration 0017 ist seit 26.12.2026 live, daher `true`)
- Push: Trigger auf `games`/`matches` → `push_notify` → pg_net → Edge Function `supabase/functions/push` (Migration 0019; Texte in `push_say`),
  Handy-Seite `src/lib/push.ts`, `components/PushSettings.tsx`, `public/sw.js`. Wer online ist (`seen_ping`), bekommt nichts; `push_tick` (pg_cron, jede Minute) holt nach.
  Die Edge Function wird **nicht** von GitHub Actions ausgerollt: `POST /v1/projects/{ref}/functions/deploy?slug=push` (Management-API, `verify_jwt: false`).
  Geheimes nur bei Supabase: Function-Secrets `PUSH_KEY`, `VAPID_PUBLIC`, `VAPID_PRIVATE`, Vault `push_key`, `push_url`
- Kumpels: `src/lib/friends.ts`, `components/Friends.tsx`, Tabelle `friendships` + `friend_add`/`friend_remove`/`friends_list`
- Spiel starten: `src/pages/match/NewKniffel.tsx` (Kacheln, Spielauswahl, Kniffel-Fenster), `NewMatch.tsx` (Saal-Spiele)
- Spielesaal: `src/pages/match/` (`types.ts` = Spiel-Registry `GAMES`, `NewMatch.tsx`, `MatchPage.tsx`, je Spiel eine Komponente),
  Fundament in `supabase/migrations/0011_matches_ships.sql`
- Casino: `src/pages/casino/`, Shop: `src/pages/Shop.tsx` + Tabelle `shop_items`, Statistik: `src/pages/Stats.tsx`
- Pläne: `PLAN.md`, `docs/PLAN-neue-spiele.md`, Steckbriefe neuer Spiele in `docs/spiele/`

## Neue Spiele
Immer über den Skill **`/neues-spiel`** (`.claude/skills/neues-spiel/`).
