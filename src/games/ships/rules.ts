// ⚓ Schiffe versenken – TS-Gegenstück zu ships_* aus 0011_matches_ships.sql
import { Ctx, LocalRules, fail, finish, randInt } from '../engine'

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

export function fire(c: Ctx, user: string, cell: number) {
  const st = c.m.state
  const o = opp(c, user)
  const ships: Ship[] = c.priv[o].ships
  const mine = shotsOf(c, user)
  if (mine.some((e) => e[0] === cell)) fail('Da hast du schon hingeschossen')
  let res = 'miss'; let hit = false; let sunk: string | null = null
  for (const s of ships) {
    const cs = cells(s)
    if (cs.includes(cell)) {
      hit = true; res = 'hit'
      if (cs.every((z) => z === cell || mine.some((e) => e[0] === z && e[1] !== 'miss'))) { res = 'sunk'; sunk = `${s.len}:${s.x}:${s.y}:${s.dir}` }
    }
  }
  st.shots = { ...(st.shots ?? {}), [user]: [...mine, [cell, res]] }
  if (sunk) st.sunk = { ...(st.sunk ?? {}), [o]: [...(st.sunk?.[o] ?? []), sunk] }
  st.progress = (st.progress ?? 0) + 1
  const p = c.players.find((x) => x.user_id === user)!
  p.public = { ...p.public, shots: (p.public.shots ?? 0) + 1, hits: (p.public.hits ?? 0) + (hit ? 1 : 0) }
  if ((st.sunk?.[o]?.length ?? 0) === 5) {
    st.phase = 'over'
    st.fleets = Object.fromEntries(c.players.map((x) => [x.user_id, c.priv[x.user_id].ships]))
    finish(c, [user])
    return { result: res, sunk, won: true }
  }
  const again = !!c.m.settings.again && hit
  if (c.m.settings.salvo) {
    if (st.left > 1) st.left -= 1
    else { c.m.turn = o; refreshLeft(c) }
  } else if (!again) c.m.turn = o
  return { result: res, sunk }
}

export const shipsRules: LocalRules = {
  init(c) {
    const s = c.m.settings
    c.m.settings = { touch: !!s.touch, again: s.again === undefined ? true : !!s.again, salvo: !!s.salvo }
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
  },
  actor(c) {
    if (c.m.status !== 'playing') return null
    if (c.m.state.phase === 'place') return c.players.find((p) => !c.m.state.ready?.[p.user_id])?.user_id ?? null
    return c.m.turn
  },
  secret: () => true,
}
