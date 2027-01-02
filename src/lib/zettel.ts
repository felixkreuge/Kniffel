// Zettel: am Tisch würfeln, am Handy eintragen. Reine Logik – Speichern und Teilen macht zettelStore.ts.
import { Category, FIXED3, Rules, Scores, extraBase, extraPts, isComplete, kit, newRules, pointsFor } from './scoring'
import { withSecret } from './secret'

export interface ZPlayer { id: string; name: string; guest: boolean; scores: Scores; bonus: number }
/** Eine Änderung. Immer mit fertigen Werten, damit doppeltes Anwenden nichts kaputt macht (Server: zettel_ops) */
export interface Op { p: string; /** Gast umbenennen */ n?: string; c?: Category; v?: number | null; b?: number; cur?: number }
/** Rückgängig: was stand vorher drin? (`players` = Schnappschuss aus alten App-Versionen) */
interface Back { p: string; c?: Category; from: number | null; to: number | null; b: number; cur: number }
type Undo = Back | { players: ZPlayer[]; cur: number }
export interface Zettel {
  id: string; rules: Rules; players: ZPlayer[]; cur: number; undo: Undo[]; startedAt: string; name?: string
  /** Mit Kumpels geteilt: Stand liegt auf dem Server, pending = noch nicht angekommen, fresh = dort noch nicht angelegt */
  shared?: boolean; fresh?: boolean; owner?: string; rev?: number; pending?: Op[]
}

export const newZettel = (six: boolean, extraBonus: boolean, players: Pick<ZPlayer, 'id' | 'name' | 'guest'>[], name = '', secret = false): Zettel => ({
  id: crypto.randomUUID(), rules: withSecret(newRules(six, extraBonus), secret), startedAt: new Date().toISOString(),
  players: players.map(({ id, name, guest }) => ({ id, name, guest, scores: {}, bonus: 0 })), cur: 0, undo: [], name: name.trim() || undefined,
  ...(players.filter((p) => !p.guest).length > 1 ? { shared: true, fresh: true, pending: [] } : {}),
})

/** Woran erkennt man den Zettel? Eigener Name, sonst die Mitspieler */
export const zettelTitle = (z: Pick<Zettel, 'name' | 'players'>, me: string) =>
  z.name || z.players.filter((p) => p.id !== me).map((p) => p.name).join(', ') || 'Nur du'

/** Alle Punktzahlen > 0, die in einem Feld überhaupt möglich sind – aus der Regel berechnet (Server prüft dasselbe: kniffel_values) */
const cache = new Map<string, number[]>()
export function possible(cat: Category, rules: Rules): number[] {
  const n = kit(rules).dice
  const key = `${n}-${rules.v ?? 1}-${cat}`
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
/** „6 bis 36“, „12 bis 72 in 2er-Schritten“ … als Hilfe beim Tastenfeld */
export function rangeText(vals: number[]): string {
  if (vals.length < 4) return vals.join(' oder ')
  const step = vals[1] - vals[0]
  const [a, b] = [vals[0], vals[vals.length - 1]]
  if (vals.every((v, i) => v === a + i * step)) return `${a} bis ${b}${step > 1 ? ` in ${step}er-Schritten` : ''}`
  return vals.length <= 8 ? vals.join(', ') : `${a} bis ${b}`
}

const done = (p: ZPlayer, rules: Rules) => isComplete(p.scores, rules)
export const allDone = (z: Zettel) => z.players.every((p) => done(p, z.rules))
/** Nächster mit offenen Feldern nach Platz i */
const nextOpen = (z: Zettel, i: number) => {
  for (let k = 1; k <= z.players.length; k++) {
    const j = (i + k) % z.players.length
    if (!done(z.players[j], z.rules)) return j
  }
  return i
}

/** Eine Änderung anwenden (Spiegel von zettel_ops in SQL). Neuer Eintrag → der Nächste mit offenen Feldern ist dran. */
export function applyOp(z: Zettel, op: Op): Zettel {
  const i = z.players.findIndex((p) => p.id === op.p)
  if (i < 0) return z
  const p = z.players[i]
  const scores = { ...p.scores }
  let isNew = false
  if (op.c) {
    if (op.v === null || op.v === undefined) delete scores[op.c]
    else { isNew = scores[op.c] === undefined; scores[op.c] = op.v }
  }
  // Extra-Kniffel gibt es nur mit gültigem Kniffel
  const bonus = z.rules.extraBonus && scores.kniffel === extraBase(z.rules) ? op.b ?? p.bonus : 0
  const n = { ...z, players: z.players.map((x, j) => (j === i ? { ...x, scores, bonus, ...(op.n?.trim() && x.guest ? { name: op.n.trim().slice(0, 14) } : {}) } : x)) }
  return { ...n, cur: op.cur ?? (isNew ? nextOpen(n, i) : z.cur) }
}

const act = (z: Zettel, op: Op): Zettel => {
  const p = z.players.find((x) => x.id === op.p)
  if (!p) return z
  const back: Back = { p: op.p, c: op.c, from: op.c ? p.scores[op.c] ?? null : null, to: op.v ?? null, b: p.bonus, cur: z.cur }
  return push({ ...applyOp(z, op), undo: [...z.undo.slice(-29), back] }, op)
}
const push = (z: Zettel, op: Op): Zettel => (z.shared ? { ...z, pending: [...(z.pending ?? []), op] } : z)

/** Feld von Spieler `at` eintragen (pts = null leert es) */
export const enter = (z: Zettel, c: Category, pts: number | null, at = z.cur): Zettel => act(z, { p: z.players[at].id, c, v: pts })
export const rename = (z: Zettel, id: string, name: string): Zettel => { const op: Op = { p: id, n: name }; return push(applyOp(z, op), op) }
/** Zettel mit den Regeln vom 30./31.12.2026 (v2, v3) und vom 01./02.01.2027 (v4, v5) auf die aktuellen umrechnen. Gestrichen bleibt gestrichen. Server: zettel_upgrade */
export const outdated = (z: Zettel) => z.rules.variant === 'six' && [2, 3, 4, 5].includes(z.rules.v ?? 0)
export const upgrade = (z: Zettel): Zettel => (!outdated(z) ? z : {
  ...z, rules: withSecret(newRules(true, z.rules.extraBonus), !!z.rules.secret), undo: [],
  players: z.players.map((p) => ({ ...p, scores: Object.fromEntries((Object.entries(p.scores) as [Category, number][]).map(([c, v]) => [c, v > 0 ? FIXED3[c] ?? v : 0])) })),
})
export const canExtra = (z: Zettel, at = z.cur) => {
  const p = z.players[at]
  return z.rules.extraBonus && p.scores.kniffel === extraBase(z.rules) && p.bonus < extraPts(z.rules) * (kit(z.rules).cats.length - 1)
}
export const extra = (z: Zettel, at = z.cur): Zettel => act(z, { p: z.players[at].id, b: z.players[at].bonus + extraPts(z.rules) })

export function undo(z: Zettel): Zettel {
  const stack = [...z.undo]
  for (let last = stack.pop(); last; last = stack.pop()) {
    if ('players' in last) {
      if (z.shared) continue // Schnappschuss würde Einträge vom Kumpel überschreiben
      return { ...z, ...last, undo: stack }
    }
    const { p, c, from, to, b, cur } = last
    const x = z.players.find((q) => q.id === p)
    if (!x || (c && (x.scores[c] ?? null) !== to)) continue // hat inzwischen jemand anders geändert
    const op: Op = { p, ...(c ? { c, v: from } : {}), b, cur }
    return push({ ...applyOp(z, op), undo: stack }, op)
  }
  return { ...z, undo: [] }
}

export const payload = (z: Zettel) => ({
  p_id: z.id, p_rules: z.rules,
  p_players: z.players.map((p) => ({ user: p.guest ? null : p.id, name: p.name, scores: p.scores, bonus: p.bonus })),
})

/** Zeile aus der Tabelle `zettel` */
export interface ZRow { id: string; owner: string; name: string; rules: Rules; players: ZPlayer[]; cur: number; status: string; rev: number; started_at: string }
/** Server-Stand übernehmen, noch nicht gesendete eigene Einträge bleiben obendrauf */
export function mergeRow(z: Zettel | undefined, r: ZRow): Zettel {
  if (z?.shared && !z.fresh && (z.rev ?? 0) > r.rev) return z
  // Gab es lokal nur ungeteilt (Antwort beim Teilen verloren): eigene Einträge nochmal schicken
  const pending = !z ? [] : z.shared ? z.pending ?? [] : z.players.flatMap((p) =>
    (Object.entries(p.scores) as [Category, number][]).map(([c, v]): Op => ({ p: p.id, c, v })).concat(p.bonus ? [{ p: p.id, b: p.bonus }] : []))
  const base: Zettel = {
    id: r.id, rules: r.rules, players: r.players, cur: r.cur, undo: z?.rules.v === r.rules.v ? z?.undo ?? [] : [], startedAt: r.started_at, name: r.name || undefined,
    shared: true, owner: r.owner, rev: r.rev, pending,
  }
  return pending.reduce(applyOp, base)
}

// ── Einstellung: Knöpfe oder Tastenfeld, oben und unten getrennt ──
export type InputMode = 'buttons' | 'keypad'
export type InputPart = 'upper' | 'lower'
const INPUT_KEY = 'kniffel-zettel-eingabe' // bis 31.12.2026 eine Einstellung für alles, gilt weiter, solange nichts Neues gewählt ist
export const loadInput = (part: InputPart): InputMode => { try { return (localStorage.getItem(`${INPUT_KEY}-${part}`) ?? localStorage.getItem(INPUT_KEY)) === 'keypad' ? 'keypad' : 'buttons' } catch { return 'buttons' } }
export const saveInput = (part: InputPart, m: InputMode) => { try { localStorage.setItem(`${INPUT_KEY}-${part}`, m) } catch { /* egal */ } }

// ── Filter für Zettel und Tabelle ──
export type Filter = 'all' | 'open'
export const inFilter = (f: Filter, filled: boolean) => f === 'all' || !filled
