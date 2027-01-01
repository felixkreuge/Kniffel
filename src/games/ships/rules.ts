// ⚓ Schiffe versenken – TS-Gegenstück zu ships_* aus 0011_matches_ships.sql und 0026_ships_extras.sql
import { Ctx, LocalRules, fail, finish, randInt } from '../engine'

/** Schüsse pro Runde in der Seeschlacht (Spiegel: ships_salvo_size, Migration 0039) */
export const salvoSize = (round: number, ghost: boolean) => (ghost ? 1 : round >= 9 ? 5 : round >= 5 ? 4 : 3)
/** Versenktes Schiff aus state.sunk, z. B. „3:4:1:h“ */
export const parseShip = (s: string): Ship => { const [len, x, y, d] = s.split(':'); return { len: +len, x: +x, y: +y, dir: d as 'h' | 'v' } }

export interface Ship { len: number; x: number; y: number; dir: 'h' | 'v' }
export const FLEET = [5, 4, 3, 3, 2]

export const cells = (s: Ship) => Array.from({ length: s.len }, (_, i) => (s.y + (s.dir === 'v' ? i : 0)) * 10 + s.x + (s.dir === 'h' ? i : 0))

export function neighbours(c: number) {
  const r: number[] = [c - 10, c + 10]
  if (c % 10 > 0) r.push(c - 1, c - 11, c + 9)
  if (c % 10 < 9) r.push(c + 1, c - 9, c + 11)
  return r
}

export function validate(ships: Ship[], touch: boolean) {
  if (!Array.isArray(ships) || ships.length !== 5) fail('Genau 5 Schiffe')
  const lens = ships.map((s) => s.len).sort((a, b) => b - a)
  if (lens.join() !== FLEET.join()) fail('Flotte muss 5, 4, 3, 3, 2 sein')
  const used = new Set<number>()
  for (const s of ships) {
    if (!['h', 'v'].includes(s.dir) || s.x < 0 || s.y < 0 || s.x > 9 || s.y > 9 || (s.dir === 'h' && s.x + s.len > 10) || (s.dir === 'v' && s.y + s.len > 10)) fail('Schiff ragt aus dem Feld')
    const cs = cells(s)
    if (cs.some((c) => used.has(c))) fail('Schiffe überlappen')
    if (!touch && cs.some((c) => neighbours(c).some((n) => used.has(n)))) fail('Schiffe dürfen sich nicht berühren')
    cs.forEach((c) => used.add(c))
  }
}

/** Passt das Schiff zu den anderen? (Platzieren im Client) */
export function fits(s: Ship, others: Ship[], touch: boolean) {
  if (s.x < 0 || s.y < 0 || s.x + (s.dir === 'h' ? s.len : 1) > 10 || s.y + (s.dir === 'v' ? s.len : 1) > 10) return false
  const taken = new Set(others.flatMap(cells))
  return cells(s).every((c) => !taken.has(c) && (touch || !neighbours(c).some((n) => taken.has(n))))
}

export function randomFleet(c: Ctx, touch: boolean): Ship[] {
  for (let t = 0; t < 2000; t++) {
    const f = FLEET.map((len) => {
      const dir: Ship['dir'] = c.rand() < 0.5 ? 'h' : 'v'
      const x = Math.min(randInt(c, 10), dir === 'h' ? 10 - len : 9)
      const y = Math.min(randInt(c, 10), dir === 'v' ? 10 - len : 9)
      return { len, dir, x, y }
    })
    try { validate(f, touch); return f } catch { /* nochmal */ }
  }
  return fail('Keine Flotte gefunden')
}

const opp = (c: Ctx, u: string) => c.players.find((p) => p.user_id !== u)!.user_id
const shotsOf = (c: Ctx, u: string): [number, string][] => c.m.state.shots?.[u] ?? []

function refreshLeft(c: Ctx) {
  c.m.state.left = c.m.settings.salvo ? 5 - (c.m.state.sunk?.[c.m.turn!]?.length ?? 0) : 1
}

export type Special = 'radar' | 'bomb' | 'torpedo'
/** Felder eines Extras: radar = 3×3, bomb = Kreuz, torpedo = ganze Reihe von links */
export function area(kind: Special | 'shot', cell: number): number[] {
  const x = cell % 10, y = Math.floor(cell / 10)
  return Array.from({ length: 100 }, (_, c) => c).filter((c) => {
    const dx = Math.abs((c % 10) - x), dy = Math.abs(Math.floor(c / 10) - y)
    return kind === 'radar' ? dx <= 1 && dy <= 1 : kind === 'bomb' ? dx + dy <= 1 : kind === 'torpedo' ? dy === 0 : c === cell
  })
}

/** Ein Feld beschießen, ohne den Zug zu beenden */
function hit(c: Ctx, user: string, cell: number) {
  const st = c.m.state
  const o = opp(c, user)
  const ships: Ship[] = c.priv[o].ships
  const mine = shotsOf(c, user)
  if (mine.some((e) => e[0] === cell)) fail('Da hast du schon hingeschossen')
  let res = 'miss'; let sunk: string | null = null
  for (const s of ships) {
    const cs = cells(s)
    if (cs.includes(cell)) {
      res = 'hit'
      if (cs.every((z) => z === cell || mine.some((e) => e[0] === z && e[1] !== 'miss'))) { res = 'sunk'; sunk = `${s.len}:${s.x}:${s.y}:${s.dir}` }
    }
  }
  st.shots = { ...(st.shots ?? {}), [user]: [...mine, [cell, res]] }
  if (sunk) st.sunk = { ...(st.sunk ?? {}), [o]: [...(st.sunk?.[o] ?? []), sunk] }
  const p = c.players.find((x) => x.user_id === user)!
  p.public = { ...p.public, shots: (p.public.shots ?? 0) + 1, hits: (p.public.hits ?? 0) + (res === 'miss' ? 0 : 1) }
  return { res, sunk }
}

/** Zug abschließen: gewonnen? Sonst Salve/Nochmal/Wechsel */
function end(c: Ctx, user: string, kind: string, cs: number[], any: boolean) {
  const st = c.m.state
  const o = opp(c, user)
  st.progress = (st.progress ?? 0) + 1
  st.last = { n: (st.last?.n ?? 0) + 1, by: user, kind, cells: cs }
  if ((st.sunk?.[o]?.length ?? 0) === 5) {
    st.phase = 'over'
    st.fleets = Object.fromEntries(c.players.map((x) => [x.user_id, c.priv[x.user_id].ships]))
    finish(c, [user])
    return true
  }
  if (c.m.settings.salvo) {
    if (st.left > 1) st.left -= 1
    else { c.m.turn = o; refreshLeft(c) }
  } else if (!(c.m.settings.again && any)) c.m.turn = o
  return false
}

export function fire(c: Ctx, user: string, cell: number) {
  const r = hit(c, user, cell)
  const won = end(c, user, 'shot', [cell], r.res !== 'miss')
  return { result: r.res, sunk: r.sunk, ...(won ? { won } : {}) }
}

export function special(c: Ctx, user: string, kind: Special, cell: number) {
  const st = c.m.state
  if (!c.m.settings.specials) fail('Extras sind in dieser Partie aus')
  if (!['radar', 'bomb', 'torpedo'].includes(kind)) fail('Unbekanntes Extra')
  if (st.used?.[user]?.[kind]) fail('Das hast du schon benutzt')
  const shot = new Set(shotsOf(c, user).map((e) => e[0]))
  const todo = area(kind, cell).filter((x) => !shot.has(x))
  if (!todo.length) fail('Da hast du schon alles beschossen')
  st.used = { ...(st.used ?? {}), [user]: { ...(st.used?.[user] ?? {}), [kind]: true } }
  if (kind === 'radar') {
    const all = new Set((c.priv[opp(c, user)].ships as Ship[]).flatMap(cells))
    const found = todo.filter((x) => all.has(x)).length
    st.scans = { ...(st.scans ?? {}), [user]: [...(st.scans?.[user] ?? []), [cell, found]] }
    st.last = { n: (st.last?.n ?? 0) + 1, by: user, kind, cells: [cell], found }
    return { found }
  }
  const done: number[] = []; let hits = 0; let best = 'miss'
  for (const x of todo) {
    const r = hit(c, user, x); done.push(x)
    if (r.res !== 'miss') hits++
    if (r.res === 'sunk') best = 'sunk'; else if (r.res === 'hit' && best === 'miss') best = 'hit'
    if (kind === 'torpedo' && hits) break // läuft von links bis zum ersten Schiff
  }
  const won = end(c, user, kind, done, hits > 0)
  return { result: best, cells: done, hits, ...(won ? { won } : {}) }
}

export const shipsRules: LocalRules = {
  init(c) {
    const s = c.m.settings
    c.m.settings = { touch: !!s.touch, again: s.again === undefined ? true : !!s.again, salvo: !!s.salvo, specials: !!s.specials }
    c.m.state = { phase: 'place', ready: {}, shots: {}, sunk: {}, left: 0 }
    c.m.turn = null
  },
  rpc: {
    ships_place(c, me, { p_ships }) {
      if (c.m.state.phase !== 'place') fail('Platzieren nicht möglich')
      validate(p_ships, !!c.m.settings.touch)
      c.priv[me] = { ships: p_ships }
      c.m.state.ready = { ...c.m.state.ready, [me]: true }
      if (Object.keys(c.m.state.ready).length === 2) {
        c.m.state.phase = 'battle'; c.m.state.left = 1
        c.m.turn = c.players[randInt(c, 2)].user_id
        refreshLeft(c)
      }
    },
    ships_shoot(c, me, { p_cell }) {
      if (c.m.status !== 'playing' || c.m.state.phase !== 'battle') fail('Gerade kein Schießen möglich')
      if (c.m.turn !== me) fail('Du bist nicht dran')
      if (!(p_cell >= 0 && p_cell <= 99)) fail('Ungültiges Feld')
      return fire(c, me, p_cell)
    },
    ships_special(c, me, { p_kind, p_cell }) {
      if (c.m.status !== 'playing' || c.m.state.phase !== 'battle') fail('Gerade kein Schießen möglich')
      if (c.m.turn !== me) fail('Du bist nicht dran')
      if (!(p_cell >= 0 && p_cell <= 99)) fail('Ungültiges Feld')
      return special(c, me, p_kind, p_cell)
    },
  },
  actor(c) {
    if (c.m.status !== 'playing') return null
    if (c.m.state.phase === 'place') return c.players.find((p) => !c.m.state.ready?.[p.user_id])?.user_id ?? null
    return c.m.turn
  },
  secret: () => true,
}
