# Kniffel-Song

`kracher.mp3` (Kniffel) und `kracher6.mp3` (6er-Kniffel, mehr Bass): „Oh Oh Tirol“ von De Bouwers, Sekunde 12 bis 24. Datei vom Betreiber der App, Nutzungsrecht laut ihm vorhanden (02.01.2027).

Anderes Lied oder andere Stelle: `scripts/kniffel-song/schnitt.sh lied.mp4 12` (Startsekunde) ersetzt beide Dateien, mit Superbass.
Danach Titel in `components/Song.tsx` und das Tempo anpassen (jetzt 140 BPM, erster Schlag bei 0,24 s): `BEAT`/`FIRST` in `Song.tsx`, `.song-*` in `index.css`, Vibration in `fx.kniffel`.
Fremde Lieder nur mit Lizenz, App und Code sind öffentlich.
