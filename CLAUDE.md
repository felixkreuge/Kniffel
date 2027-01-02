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
- **Testen nur mit den drei festen Accounts `e2eTest1`, `e2eTest2`, `e2eTest3`.** Nie andere Accounts anlegen, auch nicht für Screenshots oder kurze
  Versuche: immer `tester()` + `login()` aus `e2e/helpers.ts` (setzt den Account per `test_reset` zurück, Migration 0023). Es ist die echte Datenbank, auf der
  auch gespielt wird: immer nur ein Testlauf mit einem Worker, keine Tests, wenn mehrere Leute online sind (`e2e/setup.ts` und `login` brechen dann ab).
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
- Farben nur aus dem Theme: `hertha` `hertha-light` `navy` `night` `ink` `muted` `cyan` `gold` `win` `loss` `orange` `violet`.
- Bausteine: `.glass`, `.btn-primary` / `.btn-white` / `.btn-gold`, `rounded-2xl`, Buttons `h-12`/`h-14`,
  `TopBar`, `Sheet`, `Toggle`, `useToast` (`src/components/ui.tsx`), `fx` für Sound + Vibration (`src/lib/fx.ts`),
  Würfel/Becher `Die`/`Cup` mit den gekauften Designs (`src/lib/cosmetics.ts`).
- Schrift Outfit (fett/kursiv für Großmomente), `font-mono` für Zahlen und Codes.
- Kein offizielles Vereinslogo, keine Markennamen.
- `data-testid` für alles, was E2E-Tests anklicken.

## Wo was liegt
- Kniffel: `src/pages/OnlineGame.tsx`, `LocalGame.tsx`, `components/GameView.tsx`, `lib/scoring.ts`, `lib/bot.ts`
- 6er-Kniffel: `rules.variant = 'six'`, alle Unterschiede über `kit(rules)` in `lib/scoring.ts`. **Regel-Version** `rules.v`: `6` = aktuell (wie 5, aber Paare dürfen gleich sein: 4 Gleiche = 2 Paare, 4+2 = Drei Paare; `kniffel6_score6`, Migration 0049, `lib/vectors6v6.json`), `5` = bis 02.01.2027 (wie 4, aber Kleine Straße = 4, Große = 5 in Folge; `kniffel6_score5`, Migration 0034, `lib/vectors6v5.json`), `4` = bis 01.01.2027 (Straßen nur 1–5 / 2–6; 22 Felder, Bonus **+45** ab 73, Straßen 30/40/50,
  Full House 25, 6er-Kniffel 75; Migration 0024), `3` = nur 31.12.2026 (gleich, aber Bonus +100; Punkte SQL `kniffel6_score3`, 0022, Vektoren `lib/vectors6v3.json`, gelten auch für v4), `2` = nur 30./31.12.2026 (Straßen 15/20/21, 0020),
  ohne `v` = noch älter (23 Felder, ab 84, `kniffel6_score`). Offene v2–v5-Zettel: Knopf „umrechnen“ (`upgrade` / `zettel_upgrade`).
  Alte Regeln nie ändern oder löschen, gespeicherte Spiele brauchen sie. Neue Regeländerung = neue Version.
- Weiterer Kniffel: `rules.xb` Punkte extra (klassisch 50, 6er auf Wunsch 75 und nur für 6 Gleiche, Standard aus; Migration 0032). Ohne `xb` = Partie von vor dem 01.01.2027: +100. Schalter in `match/rulesStore.tsx`
- Zettel (am Tisch würfeln, am Handy eintragen; nur als Auswahl im Kniffel- und 6er-Fenster, kein eigener Menüpunkt, offene stehen auf der Startseite): `src/pages/zettel/` (`ZettelPage` Übersicht, `Setup`, `Board` Eintragen, `parts` Filter/Tastenfeld/Tabelle, in der Tabelle kann man direkt eintragen),
  Logik `lib/zettel.ts`, Speicher + Abgleich `lib/zettelStore.ts`. Mehrere gleichzeitig. Nur mit Gästen: bleibt auf dem Handy, Wertung per `paper_submit`.
  Mit Accounts: geteilt über Tabelle `zettel` (Migration 0021), Änderungen feldweise per `zettel_ops` (`applyOp` = Spiegel in TS), offline gesammelt in `pending`,
  Abschluss per `zettel_finish`, bestätigt wird wie immer mit `paper_answer`
- Feldarten auf dem Zettel: Reihenfolge und Farben in `pages/zettel/groups.ts` (Zettel + Tabelle). Streichen nur per Doppeltippen oder langem Drücken (`lib/press.ts`), immer mit Rückfrage
- Einstellungen fürs Handy (`components/ZettelSettings.tsx`, im Profil und im Zettel-Menü, `localStorage`): Eingabe oben/unten getrennt (`loadInput(part)`),
  „Spannend bis zum Schluss“ (`lib/secret.ts`): Punktestände als `?`, bis alle fertig sind (Zettel, `GameView`, Startseite)
  Für alle in der Runde: `rules.secret` (Migration 0046), stellt nur der Ersteller ein, beim Start oder mittendrin (`game_secret` / `zettel_secret`, Schalter `RoundSecret`); `useSecret(rules)` = eigene Einstellung oder die der Runde
- ⋯ oben rechts im Kniffel = `components/GameMenu.tsx`: beim 6er Felder filtern Alle/Offen (`lib/gameFilter.ts`, auf dem Handy gemerkt), Punktestand verstecken, Aufgeben. Chat nur noch über 💬 unten
- Push: Trigger auf `games`/`matches` → `push_notify` → pg_net → Edge Function `supabase/functions/push` (Migration 0019; Texte in `push_say`),
  Handy-Seite `src/lib/push.ts`, `components/PushSettings.tsx`, `public/sw.js`. Wer online ist (`seen_ping`), bekommt nichts; `push_tick` (pg_cron, jede Minute) holt nach.
  Die Edge Function wird **nicht** von GitHub Actions ausgerollt: `POST /v1/projects/{ref}/functions/deploy?slug=push` (Management-API, `verify_jwt: false`).
  Geheimes nur bei Supabase: Function-Secrets `PUSH_KEY`, `VAPID_PUBLIC`, `VAPID_PRIVATE`, Vault `push_key`, `push_url`
- **Kniffel-Song**: `lib/song.ts` (Abspielen, Superbass, eigene Datei in IndexedDB), `components/Song.tsx` (Lichter, 🔇, Einstellungen im Profil), Dateien `src/assets/song/`, Datei tauschen: `scripts/kniffel-song/README.md`.
  „Oh Oh Tirol“ ist ein **verstecktes Extra**: läuft nur, wenn wer den Kniffel würfelt gerade Becher, Würfel, Hintergrund oder Filz `soelden` trägt (`hasSoelden`), dann für alle am Tisch; beim Zettel zählt der Besitzer des Handys.
  Sonst kurze Fanfare. `revealSong` spielt es beim ersten Ausrüsten einmal vor. Sonst nirgends verraten
  Läuft auf jedem Handy, das die Partie offen hat; im 6er nur bei sechs Gleichen, fünf Gleiche = kurze Fanfare. Auslösen immer über `kniffelParty(six)`. Testspiel: `/local/bot?test=1` (Knöpfe im Profil), nur lokal, zählt nirgends
- Live-Updates: **ein** privater Kanal pro Person (`src/lib/live.ts`, `onLive`), beschickt von Triggern (Migration 0025). Kein `postgres_changes` mehr verwenden:
  das prüft jede Änderung für jedes offene Handy. Neue Tabelle live = Trigger mit `live_send`. Presence/Emojis/Chat laufen über den Spielkanal. Nachfragen per Timer nur als Sicherheitsnetz
- Tempo auf dem Handy: kein `backdrop-filter`, keine Dauer-Animation im App-Hintergrund (Ausnahme: das Meer bei Schiffe versenken, ein Bild per `transform`), nur `transform`/`opacity` animieren
- Partie abbrechen: `components/Quit.tsx` (✕ in Listen und im Spiel, immer mit Rückfrage), Server `forfeit_game` bzw. `match_cancel` (Migration 0030): allein gegen Bots ohne Einsatz = gelöscht, sonst Aufgeben.
  Eine Woche unberührt = `cleanup_stale` (0029) löscht stündlich alle offenen Partien samt Zetteln, Einsätze zurück
- Eigene Chat-Nachricht: `profiles.phrase` über `set_phrase` (Migration 0035), im Profil einstellbar, steht in `PhraseRow` (`components/GameChat.tsx`) immer vorne
- Profilbild: Tabelle `avatars` + `avatar_set` (Migration 0044, JPEG 256×256 als data-URL), `lib/avatars.ts` (holt nur Geändertes, merkt es auf dem Handy), Ausschnitt `lib/crop.ts`.
  Spieler-Kreise immer mit `Portrait`/`FaceDot` aus `components/Avatar.tsx` statt Anfangsbuchstabe
- 5er-Kniffel passt ohne Scrollen auf eine Seite (`GameView`: Reihen teilen sich den Platz; `short:` = niedriger als 700 px, dann unten 3 Spalten), der 6er scrollt
- Coins fürs Kniffeln: `kniffel_reward` (Migration 0036), Beträge in `coin_rules()` (zuletzt 0037) = `src/lib/rewards.json` (run.sh vergleicht), Einzelposten in `reward.parts`, Anzeige `components/Reward.tsx`
- **Spiele gegen Bots bringen Coins** (Migration 0045). Kniffel gegen Kalle: `kniffel_bot_create` / `kniffel_bot_step`, läuft auf dem Server als `mode = 'solo'` mit Bot am Tisch (Statistik wie Solo), in `OnlineGame.tsx` gespielt;
  Beträge `botPlay`/`botWin` in `coin_rules()`. Saal gegen Bots: Sieg 20, verloren 5 (`match_finish`), mit Einsatz nur der Pott. Ohne Coins bleibt nur, was allein auf dem Handy läuft (Pass & Play, `LocalGame`), das steht dort dran
- Jackpot (0036, 0041): Start 0, höchstens 5.000 (Rest behält die Bank), pro Person einmal am Tag, Chance Einsatz/300.000, gefüllt vom Trigger `jackpot_feed` auf `coin_log` mit den Verlusten; pro Person und Tag wird vorheriges Plus gegengerechnet (`casino_day`), sonst entstünden Coins aus dem Nichts. Testaccounts zählen nicht
- **Gruppenchat** (Startseite bei den Kumpels, `/chat/:id`): Server Migration 0047, Seite `src/pages/Chat.tsx`, Bausteine `components/chat/` (`Home` Karten, Start-Fenster, Einblendung; `parts` Spiel-/Ergebniskarte, Foto, `ShareResult`),
  Speicher `lib/chats.ts` (senden mit `nonce`, gelesen, Live), reine Logik `lib/chatText.ts`. Regeln: nur eigene Kumpels reinholen, Nachzügler sehen alles, nur der Ersteller wirft raus/beendet (geht er, rückt der Nächste nach).
  Lebt, solange ein Mitglied online ist, plus 1 Stunde (`chat_cleanup`, pg_cron jede Minute, `user_seen.seen_at`). Push nur beim Reinholen und bei @Name/@alle. In Partien keine Einblendung (`quietPath`), nur der Zähler.
  Spiele aus dem Chat: normales Spiel mit Code + Karte (`chat_game`), die Karte zählt per Trigger `chat_card_touch` selbst mit. Start-Fenster bekommen dafür `chat={FromChat}`. Neues Saal-Spiel: Punkte in `chat_result` prüfen
- Kumpels: `src/lib/friends.ts`, `components/Friends.tsx`, Tabelle `friendships` + `friend_add`/`friend_remove`/`friends_list`
- Spiel starten: `src/pages/match/NewKniffel.tsx` (Kacheln, Spielauswahl, Kniffel-Fenster), `NewMatch.tsx` (Saal-Spiele)
- Spielesaal: `src/pages/match/` (`types.ts` = Spiel-Registry `GAMES`, `NewMatch.tsx`, `MatchPage.tsx`, je Spiel eine Komponente),
  Fundament in `supabase/migrations/0011_matches_ships.sql`
- Schiffe versenken: `match/Ships.tsx` + `match/ships/` (`SeaBoard` Feld, Zielen, Einschläge; `effects` Partikel; `art` Bilder). Bilder sind gerenderte 3D-Modelle, neu erzeugen: `scripts/schiffe/README.md`.
  Am Ende immer erst die Karte mit allen Flotten (`state.fleets`, Trigger `ships_reveal`, auch beim Aufgeben), weiter zum Ergebnis per Knopf (`done` in `GameProps`).
  **Seeschlacht** = 3 bis 6 Leute (`settings.multi`, Migration 0039, `match/ships/Seeschlacht.tsx`; nicht in Pass & Play): alle laden gleichzeitig eine Salve (`ships_salvo`, geheim in `match_private.salvo`), `ships_resolve` lässt alles auf einmal
  einschlagen. Zustand `fields/sunk/out/round/locked/away/last`, Schüsse pro Runde `ships_salvo_size` = `salvoSize` (3, ab Runde 5 vier, ab 9 fünf, Versenkte als Geist 1). Kein `turn`, das Duell (`shots/left/last`) bleibt getrennt
  Zwei Modi beim Start: Klassisch / Mit Extras (`settings.specials`, Migration 0026): `ships_special` mit radar/bomb/torpedo je einmal, Spiegel in `src/games/ships/rules.ts`, letzter Zug für die Animation in `state.last`
- Shop-Designs: `ptable`/`deck` = Pokertisch/Kartenblatt; jeder Artikel in `shop_items` braucht ein Design in `lib/cosmetics.ts`, `Cup.tsx` (`SCENES`) oder `index.css` (`src/lib/shop.test.ts` prüft das). Helle Hintergründe in `HELL` eintragen. Sölden-Edition = Artikel mit `:soelden`, eine pro Kategorie
- Poker (Texas Hold'em, im Casino): `src/pages/poker/` (`PokerLobby`, `Setup` Einstellungen, `Poker` Tisch + Knöpfe, `Table` Filz/Plätze, `logic` Zustand lesen, `Recap`, `Board` Rangliste), Regeln `src/games/poker/rules.ts`
  (Vektoren `vectors.json`), Server `0028_poker.sql`, läuft als `matches.game = 'poker'`. Handkarten nur in `match_private`, Board in `match_hidden`. Einsatz höchstens 1.000, auch gegen Bots: das Haus zahlt für sie ein, sie spielen dann
  immer Stufe 3 (`poker_pro`). Unter 5 Händen keine Coins/XP. Steckbrief: `docs/spiele/poker.md`
  Poker-Tisch darf nicht wackeln: Textzeile (52) + Knopfreihe (64) in `Poker.tsx` sind in jedem Zustand gleich hoch, Fold/Call/Raise feste Spalten
- Elfmeterschießen (Casino, `/casino/penalty`): Seite `casino/Elfmeter.tsx` (wird erst beim Öffnen geladen, three.js steckt nur dort), 3D in `casino/elfmeter/`: `engine` Ablauf/Kameras/Zeitlupe, `figure` Skelett, `keeper` Torwart, `stadium` Ränge/Netz,
  `looks` Trikots/Bälle/Jubel (ohne three, nutzt auch der Shop), `sound`. Quoten in `rules.json` = `penalty_rules()` (Migration 0038, run.sh vergleicht). Der Server würfelt nur Tor ja/nein + Art des Fehlschusses, die Engine spielt es passend ab.
  `penalty_shoot` mit Schussnummer: Wiederholung nach Netzausfall würfelt nicht neu. Figuren neu erzeugen: `scripts/elfmeter/README.md`
- Schocken: „Zwei Fünfen bringen Glück!“ (`match/lucky.tsx`): nur bei genau zwei Fünfen, läuft über den Spielkanal; Bots antworten auf jedem Handy von selbst, Mitspieler per Knopf
- **Gehaltene Würfel behalten Platz und Zahl**, in jedem Spiel (Würfelpoker rutschte bis 0042). `supabase/tests/halten_test.sql` prüft alle Würfelspiele, neue dort eintragen
- Schocken-Gleichstand: weniger Würfe gewinnt, bei gleich vielen ist **nachgelegt besser** (Migration 0040, `settle` in `games/schocken/rules.ts`)
- Schocken-Tempo: Anzeige läuft über `match/paced.ts` (jeder Wurf bleibt 1,5 s, der letzte 2,6 s, nach „Stehen“ noch 1,9 s liegen), Bots warten serverseitig gleich lang (`match_bot_step`, Migration 0033). Beides zusammen ändern
- Stadt, Land, Fluss: eigene Kategorien (`match/SlfCats.tsx`, `lib/slfCats.ts`, auf dem Handy gespeichert), aufgeräumt in `slf_cats` (0043) = `cleanCats`, 3 bis 8, höchstens 24 Zeichen.
  Punkte mit Begründung je Antwort, Legende und Rundentabelle: `match/SlfPoints.tsx` (Vorschau rechnet `slfScore`, gewertet wird in `slf_score`)
- Mau-Mau: Dicke der Stapel kommt aus `state.pile`/`state.stock` (Trigger `mm_pile`, Migration 0031)
- Casino: `src/pages/casino/`, Shop: `src/pages/Shop.tsx` + Tabelle `shop_items`, Statistik: `src/pages/Stats.tsx`
- Pläne: `PLAN.md`, `docs/PLAN-neue-spiele.md`, `docs/VORSCHLAG-turniermodus.md` (zurückgestellt, 31.12.2026), Steckbriefe neuer Spiele in `docs/spiele/`

## Neue Spiele
Immer über den Skill **`/neues-spiel`** (`.claude/skills/neues-spiel/`).
