// Rechnerei fürs Drehen mit dem Finger. Wo das Rad landet, entscheidet immer der Server – der Schwung bestimmt nur, wie es dorthin läuft.
export const MIN_FLING = 200 // Grad pro Sekunde, darunter war es nur Schieben
const norm = (x: number) => ((x % 360) + 360) % 360

/** Kürzester Weg zwischen zwei Winkeln (−180 … 180) */
export const turn = (from: number, to: number) => norm(to - from + 180) - 180

/** Schwung aus den letzten Fingerpositionen (Grad pro Sekunde, Vorzeichen = Richtung) */
export function flingSpeed(trail: { t: number; r: number }[], now: number): number {
  const last = trail.filter((p) => now - p.t <= 120)
  if (last.length < 2) return 0
  const [a, b] = [last[0], last[last.length - 1]]
  return b.t - a.t < 8 ? 0 : ((b.r - a.r) / (b.t - a.t)) * 1000
}
/** Nicht zu lahm und nicht zu wild */
export const clampSpeed = (v: number) => Math.sign(v) * Math.min(1800, Math.max(450, Math.abs(v)))

/** Von `cur` in `dur` Sekunden bis zum Winkel `target` auslaufen. Mit Schwung `v` passt das Tempo am Anfang genau dazu. */
export function landing(cur: number, target: number, dur: number, v: number | null) {
  if (v === null) return { to: cur + 5 * 360 + norm(target - cur), ease: [0.12, 0.8, 0.18, 1] as [number, number, number, number] }
  const dir = Math.sign(v), way = Math.abs(v) * dur
  const rest = norm(dir * (target - cur))
  const dist = rest + 360 * Math.max(1, Math.round((way / 3 - rest) / 360))
  const p = way / dist
  return { to: cur + dir * dist, ease: (t: number) => 1 - Math.pow(1 - t, p) }
}
