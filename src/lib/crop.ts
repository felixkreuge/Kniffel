// Bildausschnitt fürs Profilbild. z = Zoom ab „füllt gerade so“, x/y = Verschiebung in Bildschirm-Pixeln
export interface View { z: number; x: number; y: number }
export const MAX_ZOOM = 5
export const cover = (w: number, h: number, box: number) => box / Math.min(w, h)

/** Zoom begrenzen und so schieben, dass nie ein leerer Rand entsteht */
export function fit(v: View, w: number, h: number, box: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(1, v.z)), k = cover(w, h, box) * z
  const mx = Math.max(0, (w * k - box) / 2), my = Math.max(0, (h * k - box) / 2)
  return { z, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) }
}
/** Zoomen um einen festen Punkt (px/py ab Mitte) */
export function zoomAt(v: View, z: number, px: number, py: number): View {
  const n = Math.min(MAX_ZOOM, Math.max(1, z)), f = n / v.z
  return { z: n, x: px - (px - v.x) * f, y: py - (py - v.y) * f }
}
/** Quadrat im Originalbild, das gerade zu sehen ist */
export function source(v: View, w: number, h: number, box: number) {
  const k = cover(w, h, box) * v.z, size = box / k
  return { sx: (w - size) / 2 - v.x / k, sy: (h - size) / 2 - v.y / k, size }
}
