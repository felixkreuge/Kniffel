# 🎲 Kniffel Berlin – Plan

Online-Kniffel 1 gegen 1, live, **nur fürs Handy gebaut**, im blau-weißen Hertha-Look.

## 0. Was du vorher machen musst (Supabase)

Dein bisheriger Supabase-Account hat schon 2 aktive Free-Projekte (Limit erreicht).
Ein zweiter Account muss von dir selbst angelegt werden (E-Mail-Bestätigung):

1. Auf supabase.com mit einer **anderen E-Mail-Adresse** registrieren und bestätigen.
2. Dort ein Projekt `kniffel` anlegen, Region **Frankfurt (eu-central-1)**.
3. Mir Zugriff geben – eine von zwei Varianten:
   - **A (einfachste):** Den Supabase-Connector in Claude auf den neuen Account umstellen (neu verbinden).
   - **B:** Im neuen Account unter *Account → Access Tokens* einen Token erzeugen. Ich frage ihn dann
     über das sichere Formular ab (nicht in den Chat kopieren!).

Alternative ohne neuen Account: ein bestehendes Projekt pausieren (Daten bleiben erhalten).

## 1. Tech-Stack

| Teil | Wahl | Warum |
|---|---|---|
| Frontend | React + TypeScript + Vite | schnell, modern |
| Styling | Tailwind CSS + Framer Motion | geile Animationen, schnelle Entwicklung |
| Backend | Supabase (Postgres, Auth, Realtime) | Live-Sync ohne eigenen Server |
| Hosting | GitHub Pages über GitHub Actions | kostenlos, Deploy bei jedem Push |
| Handy-App | PWA („Zum Home-Bildschirm“) | Vollbild, App-Icon, ohne App Store |
| Tests | Vitest (Regeln) + Playwright (2 Handys spielen gegeneinander) | echte End-to-End-Prüfung |

## 2. Mobile First – UX-Prinzipien

- Ausgelegt auf **390 × 844** (iPhone/Android), Hochformat; Desktop zeigt einfach die Handy-Ansicht zentriert.
- **Daumenzone:** Würfeln-Button und Würfel unten, Punktetabelle oben scrollbar.
- **Schütteln zum Würfeln** (Bewegungssensor), alternativ großer Button. Haptisches Feedback (Vibration).
- Würfel **antippen = halten** (Würfel springt in eine „Halten“-Reihe).
- Punktetabelle zeigt **live die möglichen Punkte** für jede Kategorie – ein Tipp zum Eintragen, zweiter Tipp bestätigt (kein Verklicken).
- Safe-Area (Notch), keine Hover-Effekte, Touch-Ziele ≥ 48 px, Dark Mode als Standard.
- PWA: Vollbild, eigenes Icon, Splash-Screen in Hertha-Blau.

## 3. Look & Feel („Hertha-Look“)

- Farben: Hertha-Blau `#005CA9`, Nachtblau `#001E3C`, Weiß, Akzent Neon-Cyan + Gold für Kniffel-Momente.
- Blau-weiße Streifen als Hintergrund-Motiv, Glassmorphism-Karten, große fette Schrift.
- Konfetti + Bildschirmwackeln bei Kniffel, Glow-Effekte, flüssige Übergänge.
- Hinweis: Nur Farben und Stil, **kein offizielles Vereinslogo** (Markenrecht).

## 4. Funktionen

### 4.1 Login
- Registrieren/Einloggen nur mit **Benutzername + Passwort** (min. 6 Zeichen – Supabase-Minimum).
- Technisch: Benutzername wird intern auf eine Platzhalter-Mail abgebildet; Konto wird ohne Mailbestätigung angelegt (Edge Function).
- Bleibt eingeloggt (Session auf dem Handy gespeichert).

### 4.2 Spielen
- **Online-Duell live:** Spiel erstellen → 4-stelliger Code / Link per WhatsApp teilen → Kumpel tritt bei.
- **Direkt herausfordern:** Freundesliste, „Revanche“-Button nach dem Spiel.
- **Solo-Training** (zählt in die Statistik).
- **Pass & Play** auf einem Handy (zu zweit am Tisch).
- Live sehen, was der Gegner würfelt und hält (animiert), Emoji-Reaktionen (🔥😂😤).
- Wiederverbinden nach Verbindungsabbruch, Spiel läuft weiter.

### 4.3 Regeln (alle Möglichkeiten)
- Klassisch: Einser–Sechser, Bonus +35 ab 63, Dreierpasch, Viererpasch, Full House 25,
  kleine Straße 30, große Straße 40, Kniffel 50, Chance.
- Optional pro Spiel einstellbar: Extra-Kniffel-Bonus (+100) und Joker-Regel.
- **Würfeln passiert auf dem Server** (Postgres-Funktion) → niemand kann schummeln, jeder Wurf wird gespeichert.

### 4.4 Würfelbecher & Würfel
- Mehrere Becher zur Auswahl (z. B. Leder klassisch, Blau-Weiß gestreift, Neon, Gold, Carbon, Holz) mit Schüttel-Animation.
- Würfel-Designer: Würfelfarbe, Augenfarbe, Material (matt/glänzend/Glas/Metall), Augen-Stil (Punkte, Zahlen, Symbole).
- Der Gegner sieht deine Würfel in deinem Design.

### 4.5 Statistiken
- Über **alle Würfe**: Verteilung der Augenzahlen (Glücks-Check: Wie oft eine 6?), Würfe pro Zug.
- Anzahl Kniffel, Straßen, Full Houses; Quote pro Kategorie, wie oft gestrichen.
- Durchschnitts- und Höchstpunktzahl, Verlauf über die Zeit, Bonus-Quote.
- Siege/Niederlagen gesamt und **direkter Vergleich gegen deinen Kumpel**.
- Spielverlauf: jedes vergangene Spiel mit kompletter Tabelle ansehen.

## 5. Datenbank (Supabase)

| Tabelle | Inhalt |
|---|---|
| `profiles` | Benutzername, gewählter Becher, Würfel-Design |
| `games` | Status, Code, Regeln, aktueller Spieler, Wurf-Nr., aktuelle/gehaltene Würfel |
| `game_players` | Spieler pro Spiel, Punktetabelle (JSON), Endstand |
| `rolls` | **jeder einzelne Wurf**: Spieler, Spiel, Würfel, gehalten, Wurf-Nr. |
| `friends` | Freundesliste |

- Spielzüge nur über Server-Funktionen (`create_game`, `join_game`, `roll_dice`, `score_category`), die Regeln und Reihenfolge prüfen.
- Row Level Security: Jeder sieht nur seine eigenen Spiele/Würfe.
- Realtime auf `games` / `game_players` für das Live-Spiel.

## 6. Tests

1. **Regel-Tests (Vitest):** alle Kategorien inkl. Grenzfälle (z. B. Full House mit Kniffel, Straße mit Doppelten).
2. **Server-Tests (SQL):** Würfeln außer der Reihe, 4. Wurf, doppelt eintragen → muss abgelehnt werden.
3. **End-to-End (Playwright, Handy-Viewport):** Zwei Handys registrieren sich, erstellen/joinen ein Spiel,
   spielen **ein komplettes Spiel durch**, Ergebnis + Statistik werden geprüft.
4. Screenshots auf iPhone- und Android-Größe zur Sichtprüfung.

## 7. Ablauf / Meilensteine

1. ✅ Plan
2. ⏳ Supabase-Projekt (wartet auf dich, siehe Abschnitt 0)
3. Grundgerüst + Design-System + PWA *(kann ich schon ohne Datenbank bauen)*
4. Regel-Engine + Tests *(ohne Datenbank möglich)*
5. Datenbank-Schema, Server-Funktionen, Login
6. Online-Duell live
7. Becher & Würfel-Designer
8. Statistiken
9. E2E-Tests, Feinschliff, Deploy auf GitHub Pages → Link für dich & deinen Kumpel
