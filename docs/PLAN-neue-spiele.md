# Plan: Mau-Mau, Stadt-Land-Fluss, Schiffe versenken, Schocken

Status: **alle vier Spiele live** (Dezember 2026) · Fundament 2.0 fertig: Bots, Pass & Play, Statistik pro Spiel, Saal-Designs im Shop, Not-Aus

## 1. Gemeinsames Fundament („Spielesaal“)

Alle vier Spiele laufen über eine gemeinsame Basis, damit Einladen, Live-Sync, Chat, Coins und Statistik nur einmal gebaut werden.

| Baustein | Inhalt |
|---|---|
| Einladen | Wie bei Kniffel: Code/Link (WhatsApp) oder Kumpels aus der Liste antippen, Warteraum mit Start-Knopf |
| Spieleranzahl | Mau-Mau 2–6 · Stadt-Land-Fluss 2–6 · Schocken 2–6 · Schiffe versenken 2 |
| Spielweise | **Live** (alle gleichzeitig) oder **Nebenbei** (Zug um Zug, wann man will, mit „Du bist dran“ auf der Startseite) |
| Geheimes | Kartenhände, Schiffspositionen, SLF-Antworten vor der Auflösung und der Kartenstapel liegen nur auf dem Server – niemand kann spicken |
| Chat & Emojis | Wie im Kniffel-Spiel (flüchtig, nichts gespeichert) |
| Robustheit | Wie Live-Kniffel: Zeitlimits, automatisches Nachladen bei Funkloch |
| Belohnung | Sieg: Coins + XP (mehr bei größeren Runden), Teilnahme: kleine Belohnung, kein Coin-Farming durch frühes Aufgeben |
| Statistik | Pro Spiel eigener Bereich in „Stats“ + Rangliste |
| Revanche | Ein Knopf, alle wieder drin |
| Optional | **Um Coins spielen**: jeder zahlt einen Einsatz in den Pott, Sieger nimmt alles (kein Hausanteil) |

**Startseite:** Der „Spielen“-Tab wird zum Spielesaal – Kniffel bleibt oben groß, darunter Karten für die vier neuen Spiele. „Laufende Spiele“ zeigt alle Spiele gemischt.

## 2. Schiffe versenken (2 Spieler)

**Regeln (Standard, einstellbar):**
- Feld 10×10, Flotte: Schlachtschiff (5), Kreuzer (4), 2 Zerstörer (3), U-Boot (2)
- Schiffe dürfen sich nicht berühren (Einstellung: an/aus)
- Treffer = nochmal schießen (Einstellung: an/aus)
- Variante „Salve“: so viele Schüsse pro Zug wie eigene Schiffe noch schwimmen

**Ablauf:** Schiffe platzieren (ziehen, antippen zum Drehen, „Zufällig“-Knopf) → beide „Bereit“ → abwechselnd schießen → wer zuerst alle Schiffe des Gegners versenkt, gewinnt.

**Bildschirm:** Großes Gegnerfeld zum Antippen, eigenes Feld klein darüber. Wasserspritzer bei Fehlschuss, Explosion bei Treffer, „Versenkt!“-Animation, Vibration. Anzeige, welche gegnerischen Schiffe noch schwimmen.

**Statistik:** Siege, Trefferquote, schnellster Sieg (wenigste Schüsse), versenkte Schiffe.

## 3. Schocken (2–6 Spieler)

**Wertung (höchste zuerst):**

| Wurf | Deckel |
|---|---|
| Schock aus (1-1-1) | alle 13 – Halbzeit sofort verloren |
| Schock 6…2 (1-1-6 … 1-1-2) | 6…2 |
| General (drei gleiche, z. B. 4-4-4) | 3 |
| Straße (z. B. 3-4-5) | 2 |
| Sonst (höchste Zahl, z. B. 6-5-3 > 6-5-2) | 1 |

**Ablauf:**
- 3 Würfel, bis zu 3 Würfe. Der Erste einer Runde legt fest, wie oft gewürfelt werden darf – die anderen dürfen höchstens so oft.
- Würfel kann man rauslegen (wie bei Kniffel, gleiche Würfelschale und Becher-Animation).
- **Sechsen drehen:** Zwei Sechsen dürfen zu einer Eins gedreht werden (Einstellung: an/aus).
- Gleichstand: Wer mit weniger Würfen auskam, gewinnt; bei gleich vielen Würfen der, der nachgelegt hat (seit 01.01.2027).
- Wer die Runde verliert, bekommt so viele Deckel, wie der Sieger-Wurf wert ist, und fängt die nächste Runde an.
- **Halbzeit 1:** Erst werden die 13 Deckel aus der Mitte verteilt, danach wandern sie vom Sieger zum Verlierer. Wer alle 13 hat, verliert die Halbzeit.
- **Halbzeit 2** genauso. Verliert derselbe beide → er verliert das Spiel. Sonst **Finale** zwischen den beiden Halbzeit-Verlierern.
- Kurzvariante (Einstellung): nur eine Halbzeit.

**Bildschirm:** Bierdeckel-Stapel in der Mitte und bei jedem Spieler, wandernde Deckel-Animation, Becher wie bei Kniffel, „SCHOCK AUS!“-Großanzeige.

**Statistik:** Siege, Halbzeit-Niederlagen, Anzahl Schock aus, Lieblings-Schock.

## 4. Mau-Mau (2–6 Spieler)

**Karten:** 32er-Blatt (7 bis Ass), französische Farben ♥ ♦ ♠ ♣. 5 Karten pro Spieler.

**Regeln (Standard, alles einzeln abschaltbar):**

| Karte | Wirkung |
|---|---|
| 7 | Nächster zieht 2 – kann mit eigener 7 weitergeben (stapeln: 4, 6, …) |
| 8 | Nächster setzt aus |
| Bube | Auf alles legbar, man wünscht sich eine Farbe |
| Ass | Nochmal legen (Einstellung, Standard aus) |

- Keine passende Karte → eine ziehen; passt sie, darf man sie sofort legen.
- **„Mau!“-Knopf:** Bei der vorletzten Karte drücken. Vergessen → 2 Strafkarten. Letzte Karte = „Mau-Mau!“, Runde gewonnen.
- **Spiel:** Mehrere Runden; Verlierer bekommen Minuspunkte für Restkarten (Ass 11, Bube 2, Dame 3, König 4, Zahl = Wert). Wer 100 Minuspunkte erreicht, scheidet aus / das Spiel endet; Sieger = wenigste Punkte. Kurzvariante: eine Runde.
- Live mit Zug-Zeitlimit (Standard 30 s, danach automatisch ziehen), Nebenbei ohne Zeitlimit.

**Bildschirm:** Eigene Hand als Fächer unten (antippen = legen, passende Karten leuchten), Ablage- und Ziehstapel in der Mitte, Gegner rundherum mit Kartenanzahl, Farbwahl als Fenster beim Buben, Richtungs-/Aussetzen-Animation.

**Statistik:** Siege, Mau-Mau in Folge, gezogene Strafkarten, vergessene „Mau“s 😄.

## 5. Stadt-Land-Fluss (2–6 Spieler)

**Kategorien:** Standard Stadt · Land · Fluss · Name · Tier · Beruf. Zuschaltbar: Marke, Fußballverein, Essen & Trinken, Promi, Berliner Kiez/Ort, Film/Serie, Sportart. 5–8 Kategorien pro Spiel.

**Ablauf einer Runde:**
1. Server zieht einen Buchstaben (ohne Q, X, Y; schon gespielte nicht nochmal).
2. Alle tippen gleichzeitig. Wer fertig ist, drückt **„Stopp!“** → alle anderen haben noch 10 Sekunden. Spätestens nach 90 s ist Schluss (einstellbar).
3. **Auflösung:** Alle Antworten werden gleichzeitig gezeigt. Falscher Anfangsbuchstabe = automatisch 0.
4. **Abstimmen:** Jeder kann fremde Antworten mit 👎 anzweifeln. Mehrheit dagegen = 0 Punkte.
5. **Punkte:** einzige gültige Antwort in der Kategorie 20 · eigene, einzigartige Antwort 10 · gleiche Antwort wie jemand anders 5 · leer/ungültig 0. Gleichheit wird großzügig erkannt (Groß/Klein, Leerzeichen, Umlaute).

**Spiel:** 5 Runden (einstellbar 3–10), Sieger = meiste Punkte.
**Nebenbei-Modus:** Jeder spielt die Runde mit eigener Uhr, wann er will; Auflösung und Abstimmung, sobald alle fertig sind.

**Bildschirm:** Großer Buchstabe mit Dreh-Animation, Eingabefelder untereinander (Tastatur-freundlich, „Weiter“ springt ins nächste Feld), Countdown-Leiste, Auflösung als Tabelle Kategorie × Spieler mit Punkten und Abstimm-Daumen.

**Statistik:** Siege, Ø Punkte pro Runde, meiste 20er, häufigster Buchstabe.

## 6. Technik

- **Datenbank:** Gemeinsame Tabellen `matches` (Spiel, Status, Spieler, Einstellungen, öffentlicher Stand) und `match_players`. Geheimes in eigenen, abgesperrten Tabellen: was nur ein Spieler sehen darf (seine Hand, seine Schiffe), sieht nur er; was niemand sehen darf (Stapel, Antworten vor der Auflösung), liegt nur auf dem Server.
- **Server-Funktionen pro Spiel** (z. B. Karte legen, ziehen, Schiff platzieren, schießen, würfeln, Antworten abgeben, abstimmen). Der Server prüft jede Regel – falsche Züge sind unmöglich.
- **Zeitlimits** werden auf dem Server durchgesetzt (abgelaufene Züge werden beim nächsten Abruf automatisch gespielt), damit niemand hängen bleibt, wenn einer das Handy weglegt.
- **Tests:** Server-Tests für jede Regel und komplette simulierte Spiele; Browser-Tests mit 2–3 Handys pro Spiel; Screenshots zur Sichtkontrolle.

## 7. Reihenfolge

Jedes Spiel geht einzeln live, sobald es getestet ist:

1. **Fundament + Schiffe versenken** (2 Spieler, prüft geheime Daten und Nebenbei-Modus)
2. **Schocken** (nutzt Würfel, Becher und Schale von Kniffel)
3. **Mau-Mau** (Karten, geheime Hände, bis 6 Spieler)
4. **Stadt-Land-Fluss** (Zeitlimits, Abstimmen)

## 8. Bitte entscheiden

1. **Um Coins spielen** als Option einbauen? (Vorschlag: ja, optional)
2. **Schocken:** volle Version mit 2 Halbzeiten + Finale als Standard und Kurzvariante wählbar? Sechsen drehen an?
3. **Mau-Mau:** Regeln wie oben (7 ziehen + stapeln, 8 aussetzen, Bube wünscht, Ass aus)? Mehrere Runden bis 100 Punkte oder Standard nur eine Runde?
4. **Stadt-Land-Fluss:** Abstimmen per 👎 mit Mehrheit ok? Standard-Kategorien ok, welche Extras sollen rein?
5. **Schiffe versenken:** Flotte 5-4-3-3-2, Schiffe dürfen sich nicht berühren, Treffer = nochmal schießen?
6. **Reihenfolge** wie in Abschnitt 7 ok?
