// Zettel: am Tisch würfeln, am Handy eintragen. Stand liegt nur auf diesem Handy (geht auch ohne Netz).
import { CATEGORIES, Category, DEFAULT_RULES, Rules, Scores, SIX_RULES, isComplete, kit, pointsFor } from './scoring'

export interface ZPlayer { id: string; name: string; guest: boolean; scores: Scores; bonus: number }
export interface Zettel { id: string; rules: Rules; players: ZPlayer[]; cur: number; undo: { players: ZPlayer[]; cur: number }[]; startedAt: string }

const KEY = 'kniffel-zettel'
export const loadZettel = (me: string): Zettel | null => {
  try {
    const z = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Zettel | null
    return z && z.players?.some((p) => p.id === me) ? z : null
  } catch { return null }
}
export const saveZettel = (z: Zettel | null) => {
  try { if (z) localStorage.setItem(KEY, JSON.stringify(z)); else localStorage.removeItem(KEY) } catch { /* egal */ }
}
export const newZettel = (six: boolean, extraBonus: boolean, players: Pick<ZPlayer, 'id' | 'name' | 'guest'>[]): Zettel => ({
  id: crypto.randomUUID(), rules: six ? SIX_RULES : { ...DEFAULT_RULES, extraBonus }, startedAt: new Date().toISOString(),
  players: players.map((p) => ({ ...p, scores: {}, bonus: 0 })), cur: 0, undo: [],
})

/** Alle Punktzahlen > 0, die in einem Feld überhaupt möglich sind (Server prüft dasselbe: kniffel_values) */
const cache = new Map<string, number[]>()
export function possible(cat: Category, rules: Rules): number[] {
  const n = kit(rules).dice
  const key = `${n}-${cat}`
  const hit = cache.get(key)
  if (hit) return hit
  const out = new Set<number>()
  const walk = (d: number[], from: number) => {
    if (d.length === n) { out.add(pointsFor(d, cat, rules)); return }
    for (let v = from; v <= 6; v++) walk([...d, v], v)
  }
  walk([], 1)
  out.delete(0)
  const list = [...out].sort((a, b) => a - b)
  cache.set(key, list)
  return list
}

const done = (p: ZPlayer, rules: Rules) => isComplete(p.scores, rules)
export const allDone = (z: Zettel) => z.players.every((p) => done(p, z.rules))

const step = (z: Zettel, players: ZPlayer[], cur: number): Zettel =>
  ({ ...z, players, cur, undo: [...z.undo.slice(-29), { players: z.players, cur: z.cur }] })

/** Feld eintragen (pts = null leert es). Neuer Eintrag → nächster Spieler mit offenen Feldern ist dran. */
export function enter(z: Zettel, cat: Category, pts: number | null): Zettel {
  const p = z.players[z.cur]
  const isNew = p.scores[cat] === undefined && pts !== null
  const scores = { ...p.scores }
  if (pts === null) delete scores[cat]
  else scores[cat] = pts
  // Extra-Kniffel gibt es nur mit gültigem Kniffel
  const bonus = z.rules.extraBonus && scores.kniffel === 50 ? p.bonus : 0
  const players = z.players.map((x, i) => (i === z.cur ? { ...x, scores, bonus } : x))
  let cur = z.cur
  if (isNew) {
    for (let i = 1; i <= players.length; i++) {
      const j = (z.cur + i) % players.length
      if (!done(players[j], z.rules)) { cur = j; break }
    }
  }
  return step(z, players, cur)
}
export const canExtra = (z: Zettel) => {
  const p = z.players[z.cur]
  return z.rules.extraBonus && p.scores.kniffel === 50 && p.bonus < 100 * (CATEGORIES.length - 1)
}
export const extra = (z: Zettel): Zettel => step(z, z.players.map((x, i) => (i === z.cur ? { ...x, bonus: x.bonus + 100 } : x)), z.cur)
export const undo = (z: Zettel): Zettel => {
  const last = z.undo[z.undo.length - 1]
  return last ? { ...z, ...last, undo: z.undo.slice(0, -1) } : z
}
export const payload = (z: Zettel) => ({
  p_id: z.id, p_rules: z.rules,
  p_players: z.players.map((p) => ({ user: p.guest ? null : p.id, name: p.name, scores: p.scores, bonus: p.bonus })),
})
