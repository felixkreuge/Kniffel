---
name: neues-spiel
description: Neues Spiel für den Spielesaal durchdenken, kurz abstimmen und nach "Go" komplett bauen, testen, live einspielen, committen und pushen. Nutzen, wenn der Nutzer ein neues Saal-Spiel (Karten-, Würfel-, Brett-, Quizspiel o. ä.) haben will oder nach Ideen für neue Spiele fragt. Nicht für Kniffel-Varianten oder Casino-Spiele.
argument-hint: "[Spielname oder Idee – leer für Vorschläge]"
---

# /neues-spiel – Spiel für den Spielesaal

Du baust ein neues Spiel für den Spielesaal der App. Ziel: Es fühlt sich an, als wäre es schon immer Teil der App
gewesen – gleiche Bedienung, gleicher Look, volle Statistik, Coins, Modi. Arbeite gründlich, frag aber nur **einmal**.

Lies zuerst `CLAUDE.md` und **`checkliste.md` in diesem Ordner komplett** (Steckbrief-Vorlage, Pflicht-Module,
Statistik-Vorgaben, Design-Regeln, Lessons learned). Die Checkliste ist verbindlich.

Argument: `$ARGUMENTS`

---

## Phase 0 – Ideen-Modus (nur wenn kein Spiel genannt wurde)
- Lies `docs/PLAN-neue-spiele.md` (Backlog) und `src/pages/match/types.ts` (was schon existiert).
- Schlag **3 Spiele** vor: offene aus dem Backlog zuerst, dann eigene Ideen, passend für 2–6 Kumpels am Handy,
  3–15 Minuten. Je Spiel: 2 Sätze + Aufwand (klein/mittel/groß). Nur Gattungsspiele oder eigene Ideen,
  keine Markenspiele nachbauen. Warte auf die Wahl.

## Phase A – Durchdenken (nur lesen, nichts ändern)
1. Lies: `docs/PLAN-neue-spiele.md`, `src/pages/match/types.ts`, `NewMatch.tsx`, `MatchPage.tsx`, das zuletzt gebaute
   Saal-Spiel (Komponente, Migration, `supabase/tests/*`, `e2e/*.spec.ts`) und `src/pages/Stats.tsx`.
2. **Fundament prüfen:** Gibt es schon `match_games` (Registry), `match_moves` (Zug-Log), `match_stats()`, Bot-Plätze
   (`match_players.is_bot`), Pass & Play für Saal-Spiele, das Regeln-Sheet und den Spielesaal-Tab in der Statistik?
   Fehlt etwas → in der Zusammenfassung als **Schritt 0 „Fundament 2.0“** einplanen (Details in `checkliste.md` §2).
   Das Fundament wird einmal gebaut und als eigener Commit vor dem Spiel ausgeliefert.
3. Fülle den **Steckbrief** komplett aus (Vorlage `checkliste.md` §1) und speichere ihn als `docs/spiele/<id>.md`.
4. **Balancing im Kopf:** Startspieler-Vorteil? Kann ein Spiel ewig dauern? Gibt es Patt-Situationen? Coins pro Minute
   im Rahmen von Kniffel? Wenn etwas hakt: Regel anpassen und begründen.

## Phase B – EINE kurze Rückfrage
Antworte mit höchstens ~15 Zeilen:
- Spiel in 3 Sätzen, Spieleranzahl, Dauer
- Modi: Live · Nebenbei · Bot · Pass & Play · Einsatz (je ✅/⚠️/❌)
- 3 Statistik-Highlights, der eine Design-Großmoment
- ggf. „Schritt 0: Fundament 2.0 wird zuerst gebaut“
- Offene Fragen (max. 5), **jede mit deinem Vorschlag**, damit ein bloßes „Go“ reicht
- Link/Pfad zum ausführlichen Steckbrief

Dann warten. **„Go“ (oder „passt“, „mach“, …) deckt alles Weitere ab**: bauen, testen, Migration live einspielen,
committen, pushen. Antwortet der Nutzer mit Änderungen, Steckbrief anpassen und direkt loslegen, ohne erneut zu fragen.

## Phase C – Bauen (feste Reihenfolge)
Lege dir eine Aufgabenliste an und arbeite sie ab.
1. **Migration** `supabase/migrations/<nächste Nummer>_<id>.sql` (idempotent):
   Registry-Eintrag, Name in `push_match` (Push-Texte, 0019), `<id>_init`, Zug-Funktionen (jeder Zug → `match_moves`), `<id>_on_leave`, `<id>_bot_move`,
   Zeitlimit über `match_tick` (abgelaufener Zug = Bot-Zug), Ende über `match_finish`, `state.progress` hochzählen,
   spielspezifische Statistik-Funktion, `revoke`/`grant execute … to authenticated`.
2. **Regeln in TS** `src/games/<id>/rules.ts` (Anzeige, Pass & Play, Bot) + Vitest `rules.test.ts`.
   Wertungen, die TS und SQL beide rechnen, über eine Vektor-Datei absichern (wie `src/lib/vectors.json` + `run.sh`).
3. **UI** `src/pages/match/<Spiel>.tsx` in `COMPONENTS` (`MatchPage.tsx`) einhängen; Eintrag in `GAMES` (`types.ts`),
   `DEFAULTS` + Regel-Toggles (`NewMatch.tsx`), „Du bist dran“-Regel für die Startseite, Regeltext fürs „?“-Sheet,
   Pass-&-Play-Ansicht mit Übergabe-Bildschirm, falls das Spiel Geheimes hat.
4. **Statistik**: Kennzahlen aus dem Steckbrief im Spielesaal-Tab von `Stats.tsx`, Rangliste pro Spiel.
5. **Extras laut Steckbrief**: Shop-Items, Sounds in `fx`. Keine „NEU“-Schilder und kein „Was ist neu“-Text (Wunsch vom 01.01.2027).

## Phase D – Prüfen (alles muss grün sein)
1. `npm test` · `npm run test:sql` (neue `supabase/tests/<id>_test.sql` in `run.sh` eintragen) · `npm run build`
2. SQL-Tests decken ab: illegale Züge (außer der Reihe, doppelt, falsche Daten), komplettes simuliertes Spiel,
   Aufgeben (früh = keine Siegprämie), Zeitlimit, Bot spielt allein zu Ende, Einsatz/Pott, Statistik-Zahlen stimmen,
   Geheimes ist für Mitspieler nicht lesbar. **Balancing:** Bot gegen Bot viele Partien → Startspieler-Siegquote und
   Ø Länge ausgeben; Ausreißer korrigieren.
3. Playwright `e2e/<id>.spec.ts` (Vorlage `e2e/ships.spec.ts`, Helfer `e2e/helpers.ts`): 2 Handys live mit Einsatz,
   Nebenbei-Partie, gegen Bot, Pass & Play, danach Statistik-Tab zeigt die Partie. E2E läuft gegen das echte Supabase –
   also erst **nach** dem Einspielen der Migration (Phase E Schritt 1). Nur mit den drei festen
   Testaccounts (`tester()` + `login()`), ein Worker, nicht während Leute spielen. Schlägt E2E wegen fehlendem Netz/Zugang fehl,
   im Bericht sagen, nicht verschweigen.
4. Screenshots 390×844 (Lobby, Spiel, Großmoment, Ergebnis, Statistik) mit Playwright, deviceScaleFactor 2, ansehen und
   gegen `checkliste.md` §5 (Design) prüfen; Abweichungen beheben.
5. Rot nach 3 ernsthaften Reparaturversuchen → **Stopp: nichts einspielen, nichts pushen**, Bericht mit Fehlerausgabe.

## Phase E – Ausrollen (durch „Go“ abgedeckt)
1. Migration(en) über den Supabase-Connector (`apply_migration`) live einspielen – **vor** dem Push, denn jeder Push
   auf `claude/**` veröffentlicht die App sofort. Danach `get_advisors` (Sicherheit) prüfen.
2. E2E-Tests laufen lassen (Phase D Schritt 3).
3. README-Featureliste, Status in `docs/PLAN-neue-spiele.md`, Steckbrief auf „gebaut“ setzen.
4. **Lessons learned**: Stolperfallen dieses Spiels unten in `checkliste.md` ergänzen (kurz, konkret).
5. Commit (Deutsch, beschreibend) und `git push -u origin <aktueller Branch>`; CI-Lauf im Blick behalten.
6. Abschlussbericht: was gebaut wurde, Testergebnisse (ehrlich, auch Übersprungenes), Balancing-Zahlen,
   Screenshots, offene Punkte/Ideen für später.
