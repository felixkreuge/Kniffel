# Bilder für Schiffe versenken

Meer und Schiffe sind 3D-Modelle aus Python-Code, gerendert mit Blender (`pip install bpy pillow numpy`).

```bash
S=40 python ship.py out 112 grau,spree,rost,gold   # Felder à 112 px, waagerecht (h) und senkrecht (v, Licht bleibt links oben)
S=48 python sea.py out/sea.png 800                 # nahtlos kachelbar
python post.py out ../../src/assets/ships          # Gischt + webp (sea.png selbst als webp speichern, Qualität 72)
```

Neues Flotten-Design: Farben in `SKINS` ergänzen, rendern, Eintrag in `src/lib/cosmetics.ts` und `shop_items`.
