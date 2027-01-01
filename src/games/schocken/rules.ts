// 🍺 Schocken – TS-Gegenstück zu 0012_schocken.sql
import { Ctx, LocalRules, fail, finish, randInt, seatOrder } from '../engine'

export interface Hand { score: number; deckel: number; name: string }

export function schockenHand(d: number[]): Hand {
  const [a, b, c] = [...d].sort((x, y) => y - x)
  if (a === 1 && b === 1 && c === 1) return { score: 10000, deckel: 13, name: 'Schock aus' }
  if (a === 4 && b === 2 && c === 1) return { score: 9000, deckel: 7, name: 'Jule' }
  if (b === 1 && c === 1) {
    if (a === 2) return { score: 8002, deckel: 2, name: 'Schock doof' }
    return { score: 8000 + a, deckel: a, name: `Schock ${a}` }
  }
  if (a === b && b === c) return { score: 7000 + a, deckel: 3, name: 'General' }
  if (a === b + 1 && b === c + 1) return { score: 6000 + a, deckel: 2, name: 'Straße' }
  return { score: a * 100 + b * 10 + c, deckel: 1, name: `${a}-${b}-${c}` }
}

const seat = (c: Ctx, u: string) => c.players.find((p) => p.user_id === u)!.seat

function newRound(c: Ctx, starter: string) {
  const act: string[] = c.m.state.active
  const st = seat(c, starter)
  const order = c.players.filter((p) => act.includes(p.user_id))
    .sort((x, y) => (x.seat >= st ? x.seat : x.seat + 100) - (y.seat >= st ? y.seat : y.seat + 100)).map((p) => p.user_id)
  c.m.state.round = { order, idx: 0, maxRolls: null, dice: [0, 0, 0], held: [false, false, false], rollNo: 0, mustRoll: false, results: {} }
  c.m.turn = order[0]
}

function newHalf(c: Ctx, players: string[], starter: string, half: number) {
  Object.assign(c.m.state, { half, pot: 13, deckel: Object.fromEntries(players.map((p) => [p, 0])), active: [...players] })
  newRound(c, starter)
}

/** Gleicher Wurf: weniger Würfe gewinnt, bei gleich vielen ist nachgelegt besser (Migration 0040) */
function settle(c: Ctx) {
  const st = c.m.state
  const r = st.round
  let best: string | null = null; let worst: string | null = null; let bs = 0; let ws = 0
  for (const u of r.order as string[]) {
    const res = r.results[u]
    if (best === null || res.score > bs || (res.score === bs && res.rolls <= r.results[best].rolls)) { best = u; bs = res.score }
    if (worst === null || res.score < ws || (res.score === ws && res.rolls > r.results[worst].rolls)) { worst = u; ws = res.score }
  }
  const b = best!; const w = worst!
  const amount: number = r.results[b].deckel
  let pot: number = st.pot; let dk: Record<string, number> = { ...st.deckel }; let active: string[] = st.active; let give: number
  if (amount === 13) { dk = Object.fromEntries(Object.keys(dk).map((k) => [k, k === w ? 13 : 0])); pot = 0; give = 13 }
  else if (pot > 0) { give = Math.min(amount, pot); pot -= give; dk[w] += give }
  else { give = Math.min(amount, dk[b]); dk[b] -= give; dk[w] += give }
  const pw = c.players.find((p) => p.user_id === w)!; pw.public = { ...pw.public, lost: (pw.public.lost ?? 0) + 1 }
  const pb = c.players.find((p) => p.user_id === b)!
  pb.public = { ...pb.public, schockaus: (pb.public.schockaus ?? 0) + (r.results[b].name === 'Schock aus' ? 1 : 0), jule: (pb.public.jule ?? 0) + (r.results[b].name === 'Jule' ? 1 : 0) }
  if (pot === 0) active = active.filter((a) => dk[a] > 0)
  Object.assign(st, { pot, deckel: dk, active, progress: (st.progress ?? 0) + 1, last: { winner: b, loser: w, amount: give, hand: r.results[b].name, results: r.results } })
  c.players.forEach((p) => { p.score = dk[p.user_id] ?? 0 })

  if (pot === 0 && active.length <= 1) {
    const halfLoser = active[0] ?? w
    const losers: string[] = [...st.halfLosers, halfLoser]
    st.halfLosers = losers
    const ph = c.players.find((p) => p.user_id === halfLoser)!; ph.public = { ...ph.public, halves: (ph.public.halves ?? 0) + 1 }
    const players = seatOrder(c).filter((p) => !p.forfeited).map((p) => p.user_id)
    let loser: string | null = null
    if (c.m.settings.halves === 1 || st.half === 3) loser = halfLoser
    else if (st.half === 1) { newHalf(c, players, halfLoser, 2); return }
    else if (losers[0] === losers[1]) loser = halfLoser
    else { newHalf(c, [losers[0], losers[1]], halfLoser, 3); return }
    st.phase = 'over'; st.loser = loser
    finish(c, c.players.filter((p) => !p.forfeited && p.user_id !== loser).map((p) => p.user_id))
    return
  }
  newRound(c, active.includes(w) ? w : active[0])
}

function finishTurn(c: Ctx) {
  const r = c.m.state.round
  const u: string = r.order[r.idx]
  r.results[u] = { ...schockenHand(r.dice), dice: [...r.dice], rolls: r.rollNo, held: [...r.held] }
  if (r.idx === 0) r.maxRolls = r.rollNo
  const n = r.idx + 1
  if (n >= r.order.length) { settle(c); return }
  Object.assign(r, { idx: n, dice: [0, 0, 0], held: [false, false, false], rollNo: 0, mustRoll: false })
  c.m.turn = r.order[n]
}

function doRoll(c: Ctx, held: boolean[] | null) {
  const r = c.m.state.round
  const lim = r.maxRolls ?? 3
  if (r.rollNo >= lim) fail('Keine Würfe mehr')
  let h = r.rollNo === 0 ? [false, false, false] : held ?? [false, false, false]
  if (r.mustRoll) h = [...r.held]
  if (h.length !== 3) fail('Ungültig')
  if (r.rollNo > 0 && h.every(Boolean)) fail('Alle Würfel gehalten – dann lieber stehen bleiben')
  const d = [...r.dice]
  for (let i = 0; i < 3; i++) if (!h[i]) d[i] = 1 + randInt(c, 6)
  Object.assign(r, { dice: d, held: h, rollNo: r.rollNo + 1, mustRoll: false })
  if (r.rollNo >= lim) finishTurn(c)
}

function check(c: Ctx, me: string) {
  if (c.m.status !== 'playing') fail('Spiel läuft nicht')
  if (c.m.turn !== me) fail('Du bist nicht dran')
}

export const schockenRules: LocalRules = {
  init(c) {
    const s = c.m.settings
    c.m.settings = { halves: s.halves === 1 ? 1 : 2, flip6: s.flip6 === undefined ? true : !!s.flip6 }
    c.m.state = { halfLosers: [], log: [], progress: 0 }
    const ps = seatOrder(c).map((p) => p.user_id)
    newHalf(c, ps, ps[randInt(c, ps.length)], 1)
  },
  rpc: {
    schocken_roll(c, me, { p_held }) { check(c, me); doRoll(c, p_held ?? null) },
    schocken_stand(c, me) {
      check(c, me)
      const r = c.m.state.round
      if (r.rollNo === 0) fail('Erst würfeln')
      if (r.mustRoll) fail('Nach dem Drehen musst du die andere Sechs nochmal würfeln')
      finishTurn(c)
    },
    schocken_flip(c, me) {
      check(c, me)
      if (!c.m.settings.flip6) fail('Sechsen drehen ist aus')
      const r = c.m.state.round
      if (r.rollNo === 0 || r.rollNo >= (r.maxRolls ?? 3)) fail('Drehen nur, wenn du noch würfeln darfst')
      const d = [...r.dice]; const h = [...r.held]
      const six = d.map((v, i) => (v === 6 ? i : -1)).filter((i) => i >= 0)
      if (six.length < 2) fail('Dafür brauchst du zwei Sechsen')
      d[six[0]] = 1; h[six[0]] = true; h[six[1]] = false
      Object.assign(r, { dice: d, held: h, mustRoll: true })
    },
  },
  actor: (c) => (c.m.status === 'playing' ? c.m.turn : null),
  secret: () => false,
}
