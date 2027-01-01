// Regeln für Elfmeter. Spiegel von penalty_rules() in supabase/migrations/0038_elfmeter.sql (supabase/tests/run.sh vergleicht mit rules.json)
import R from './rules.json'

export type Kind = 0 | 1 | 2
export type Result = 'goal' | 'save' | 'post' | 'over' | 'wide'
export const RULES = R
export const KINDS = [
  { name: 'Platziert', hint: 'ruhig wischen', kmh: [78, 92], text: 'text-win', bg: 'bg-win', hex: '#2ee6a6' },
  { name: 'Fest', hint: 'zügig wischen', kmh: [96, 110], text: 'text-gold', bg: 'bg-gold', hex: '#ffc83d' },
  { name: 'Vollspann', hint: 'durchziehen', kmh: [116, 131], text: 'text-loss', bg: 'bg-loss', hex: '#ff4d6d' },
] as const
/** Faktor pro Tor; das eine Prozent fürs Haus steckt nur im ersten Tor */
export const factor = (k: Kind) => 1 / R.chance[k]
export const nextMult = (mult: number, goals: number, k: Kind) => (goals ? mult : R.rtp) * factor(k)
export const payout = (bet: number, mult: number) => Math.floor(bet * mult + 1e-9)

export interface Pt { x: number; y: number; t: number }
/** Wisch-Tempo in Bildschirmhöhen pro Sekunde → Schusshärte */
export const LIMITS = [1.15, 2.3]
export const MIN_LEN = .1
export function swipe(pts: Pt[], height: number): { kind: Kind; speed: number; len: number; bend: number } {
  const a = pts[0], b = pts[pts.length - 1]
  if (!a || !b || height <= 0) return { kind: 0, speed: 0, len: 0, bend: 0 }
  // Bewegung zählt erst ab dem Losziehen: wer den Finger erst ruhen lässt, schießt nicht automatisch schwach
  const go = pts.find((p) => Math.hypot(p.x - a.x, p.y - a.y) > height * .012) ?? a
  let path = 0, bend = 0
  for (let i = 1; i < pts.length; i++) path += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1
  for (const p of pts) { const d = ((p.x - a.x) * dy - (p.y - a.y) * dx) / L / L; if (Math.abs(d) > Math.abs(bend)) bend = d }
  const speed = path / height / Math.max(.03, (b.t - go.t) / 1000)
  return { kind: speed < LIMITS[0] ? 0 : speed < LIMITS[1] ? 1 : 2, speed, len: L / height, bend: Math.max(-.3, Math.min(.3, -bend)) }
}
