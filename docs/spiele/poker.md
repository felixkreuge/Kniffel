# Poker ♠️ (Texas Hold'em)
Status: gebaut · id: `poker` · Spieler: 2–6 (Menschen, Bots oder gemischt) · Zuhause: Casino (`/casino/poker`)

## Regeln (wie am echten Tisch)
- 52 Karten, jeder 2 verdeckte Karten, 5 offene in der Mitte (Flop 3, Turn 1, River 1). Vor jeder Straße wird eine Karte verbrannt. Bestes Blatt aus 5 von 7.
- Plätze und erster Dealer werden ausgelost. Der Big Blind wandert immer einen Platz weiter, Small Blind und Dealer-Button folgen („Dead Button“:
  fliegt jemand raus, zahlt niemand doppelt). Zu zweit ist der Dealer der Small Blind: vor dem Flop zuerst dran, danach zuletzt.
- Fold, Check, Call, Bet, Raise, All-in. Mindesterhöhung = letzte Erhöhung (mindestens ein Big Blind). Ein zu kleines All-in öffnet das Erhöhen nicht neu.
- Side-Pots, ungecallte Einsätze gehen zurück, bei Gleichstand wird geteilt, der überzählige Chip geht an den Ersten links vom Dealer.
- Kann höchstens einer noch setzen, werden die Karten aufgedeckt und das Board läuft durch.
- Wer ohne Showdown gewinnt, muss nichts zeigen. Nach der Hand darf jeder freiwillig zeigen.

## Spielarten
| Spielart | Einsatz | Ende |
|---|---|---|
| **Turnier** | alle zahlen dasselbe Buy-in, gleiche Startchips, Blinds steigen | nur noch einer hat Chips |
| **Cash Game** | 1 Chip = 1 Coin, nachkaufen und jederzeit mit seinen Chips aufstehen | alle weg oder Handlimit |

## Einstellungen
Startchips · Start-Blinds · Erhöhung nie / alle x Hände / alle x Minuten · Sprung sanft, normal, doppelt oder jede Stufe selbst · Big-Blind-Ante ·
Bedenkzeit (keine/15/30/60 s) · Nachkaufen (0–3 oder unbegrenzt, bis Stufe x) · Auszahlung (Sieger, Top 2, Top 3) · No-Limit / Pot-Limit ·
Showdown (alle zeigen / Verlierer dürfen wegwerfen) · Bots auffüllen und Bot-Stärke · Handlimit (Cash Game). Schnellwahl: Turbo, Klassisch, Lang.

## Modi
| Live | Nebenbei | Gegen Bots | Kumpels + Bots | Pass & Play |
|---|---|---|---|---|
| ✅ Bedenkzeit + Zeitbank | ✅ Blinds nur nach Händen | ✅ ohne Zeitlimit | ✅ ohne Einsatz | ❌ verdeckte Karten an einem Handy machen keinen Spaß |

## Daten & Geheimnisse
- `matches.state`: Plätze, Chips, Einsätze, Board bis zur aktuellen Straße, Verlauf der Hand, letztes Ergebnis
- `match_private.hand`: eigene zwei Karten · `match_hidden.board`: kommende Karten (liest niemand)
- `match_moves` Typ `hand`: eine Zeile pro Hand (Karten, Board, Netto) für Statistik und Nachprüfen
- RPCs: `poker_act(id, type, amount, nr)` (`nr` = Schrittnummer gegen Doppeltipper), `poker_next`, `poker_rebuy`, `poker_show`, `poker_time`, `poker_back`;
  intern `poker_deal`, `poker_do`, `poker_advance`, `poker_end`, `poker_finish`

## Bots
Sehen nur die eigenen Karten. Gewinnchance per Zufallssimulation, daraus mit Pot Odds Fold/Call/Raise. Jeder hat einen Stil: Kalle spielt viel und mutig,
Uschi wartet auf gute Karten, Atze blufft gern, Moni spielt solide, Dieter geht fast immer mit. Stärke leicht / normal / stark.

## Fairness & Wirtschaft
- Mischen mit `gen_random_uuid()`. Coins bleiben erhalten: Summe Auszahlung = Summe Einkäufe (Test).
- Belohnung über `match_finish`; Siegprämie erst ab 5 Händen. Mit Bots am Tisch: kein Einsatz, keine Coins, halbe XP.
- Wer zweimal hintereinander die Zeit verpasst, gilt als „weg“: Check/Fold nach 4 s, bis er zurück ist.

## Design & Shop
Ovaler Tisch, eigene Karten groß unten, Fold / Check-Call / Raise in der Daumenzone. Großmoment: All-in-Showdown mit offenen Karten und Gewinnchancen.
Shop: `ptable` Pokertisch, `deck` Kartenblatt, Rückseiten teilen sich Mau-Mau und Poker (`cards`). Je ein Sölden-Stück.
Rangfolge der Blätter: Knopf direkt am Tisch, eigenes Blatt markiert.

## Tests
Vektoren Blattwertung TS = SQL · Side-Pots, Dead Button, Heads-up, Mindesterhöhung, kurzes All-in, Rebuy, Aufstehen, Abbruch · Geheimhaltung ·
Bots gegen Bots mit Chip-Erhaltung nach jedem Zug · E2E mit den Testaccounts

## Nachtrag 31.12.2026 (Antworten vom Nutzer)
- Einsatz höchstens 1.000 Coins, auch gegen Bots. Um Coins spielen Bots immer Stufe 3 (`poker_pro`: Position, Handbereiche aus den Einsätzen, Pot Odds, Bluffs in Maßen). Das Haus zahlt für sie ein, Bot-Gewinne verfallen.
- Blatt-Hilfe ist an, abschaltbar im Verlauf.
- Rangliste (`poker_board`) auf der Poker-Seite. Rückblick (`poker_recap`) am Ende und beim Rausgehen: bestes Blatt, schlechteste Karten, größter Gewinn, teuerste Hand, Zahlen.
- Unter 5 Händen gibt es weder Coins noch XP.
