# Figuren und Bewegungen fürs Elfmeterschießen

Erzeugt `src/assets/elfmeter/*.bin` (Schütze, Torwart, Bewegungen) und `fans.webp` (Kurve).

**Quellen (frei nutzbar):** Körper von [MakeHuman](https://github.com/makehumancommunity/makehuman) (Modelldaten CC0),
Bewegungen aus der CMU Motion Capture Database ([Spiegel](https://github.com/una-dinosauria/cmu-mocap)).
Trikots, Bälle, Stadion, Netz, Ton entstehen im Code (`src/pages/casino/elfmeter/`).

```bash
pip install bpy numpy scipy pillow
export MH=/pfad/makehuman CMU=/pfad/cmu-mocap
cd scripts/elfmeter
python build.py schuetze s.npz      # Körper, Trikot per Stoffsimulation, Haare, Schuhe
python build.py torwart t.npz
python pack.py s.npz t.npz ../../src/assets/elfmeter
python crowd.py s.npz fans.png      # danach als webp 1024×512, q84
```

- `body.py` Körperform + Skelett (29 Knochen), `mocap.py` Bewegungen aufs Skelett, `pack.py` packt alles klein
- `kachel.webp` (Casino) ist ein Bild aus dem Spiel selbst
