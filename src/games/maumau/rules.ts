// 🃏 Mau-Mau – TS-Gegenstück zu 0013_maumau.sql. Karte c: Farbe c/8 (♥ ♦ ♠ ♣), Rang c%8 (7,8,9,10,B,D,K,A)
import { Ctx, LocalRules, fail, finish, randInt, seatOrder, shuffle } from '../engine'

export const suit = (c: number) => Math.floor(c / 8)
export const rank = (c: number) => c % 8
export const POINTS = [7, 8, 9, 10, 2, 3, 4, 11]
export const mmPoints = (c: number) => POINTS[c % 8]

const hand = (c: Ctx, u: string): number[] => c.priv[u]?.hand ?? []

function syncCounts(c: Ctx) {
  c.m.state.counts = Object.fromEntries(c.players.map((p) => [p.user_id, hand(c, p.user_id).length]))
}

function drawCards(c: Ctx, u: string, n: number) {
  let deck: number[] = c.hidden.deck; let disc: number[] = c.hidden.discard ?? []
  let got = 0
  for (let i = 0; i < n; i++) {
    if (deck.length === 0) {
      if (disc.length === 0) break
      deck = shuffle(c, disc); disc = []
    }
    c.priv[u] = { ...c.priv[u], hand: [...hand(c, u), deck[0]] }
    deck = deck.slice(1); got++
  }
  c.hidden = { deck, discard: disc }
  syncCounts(c)
  const p = c.players.find((x) => x.user_id === u)!; p.public = { ...p.public, drawn: (p.public.drawn ?? 0) + got }
  return got
}

function next(c: Ctx, from: string, steps: number): string {
  const ord: string[] = c.m.state.order
  const i = Math.max(0, ord.indexOf(from))
  return ord[(((i + steps) % ord.length) + ord.length) % ord.length]
}

function deal(c: Ctx, starter: string) {
  const deck = shuffle(c, Array.from({ length: 32 }, (_, i) => i))
  let k = 0
  for (const p of seatOrder(c).filter((x) => !x.forfeited && c.m.state.order.includes(x.user_id))) {
    c.priv[p.user_id] = { hand: deck.slice(k, k + 5) }; k += 5
  }
  const top = deck[k]
  c.hidden = { deck: deck.slice(k + 1), discard: [] }
  Object.assign(c.m.state, { top, wish: null, pending7: 0, drew: false, phase: 'play', starter })
  c.m.turn = starter
  syncCounts(c)
}

function advance(c: Ctx, from: string, steps: number) {
  c.m.turn = next(c, from, steps)
  c.m.state.drew = false
  c.m.state.progress = (c.m.state.progress ?? 0) + 1
}

function roundEnd(c: Ctx, winner: string) {
  const st = c.m.state
  const pts: Record<string, number> = { ...st.points }
  const hands: Record<string, number[]> = {}
  for (const p of c.players) {
    const h = hand(c, p.user_id)
    if (p.user_id in pts) pts[p.user_id] += h.reduce((a, x) => a + mmPoints(x), 0)
    hands[p.user_id] = h
  }
  const pw = c.players.find((x) => x.user_id === winner)!; pw.public = { ...pw.public, rounds: (pw.public.rounds ?? 0) + 1 }
  c.players.forEach((p) => { p.score = pts[p.user_id] ?? 0 })
  Object.assign(st, { points: pts, lastRound: { winner, hands, round: st.round } })
  if (c.m.settings.rounds === 'single') { finish(c, [winner]); return }
  if (Object.values(pts).some((v) => v >= 100)) {
    const live = Object.entries(pts).filter(([k]) => st.order.includes(k))
    const best = Math.min(...live.map(([, v]) => v))
    st.phase = 'over'
    finish(c, live.filter(([, v]) => v === best).map(([k]) => k))
    return
  }
  st.round += 1
  deal(c, next(c, st.starter, 1))
}

function check(c: Ctx, me: string) {
  if (c.m.status !== 'playing' || c.m.state.phase !== 'play') fail('Spiel läuft nicht')
  if (c.m.turn !== me) fail('Du bist nicht dran')
}

export function playable(st: { pending7: number; top: number; wish: number | null }, s: Record<string, unknown>, card: number) {
  if (st.pending7 > 0) return rank(card) === 0 && !!s.stack7
  if (rank(card) === 4 && s.jack) return true
  if (st.wish !== null && st.wish !== undefined) return suit(card) === st.wish
  return suit(card) === suit(st.top) || rank(card) === rank(st.top)
}

export const maumauRules: LocalRules = {
  init(c) {
    const s = c.m.settings
    const d = (k: string, v: boolean) => (s[k] === undefined ? v : !!s[k])
    c.m.settings = { seven: d('seven', true), stack7: d('stack7', true), eight: d('eight', true), jack: d('jack', true), ace: d('ace', false), rounds: s.rounds ?? 'multi' }
    const order = seatOrder(c).map((p) => p.user_id)
    c.m.state = { order, round: 1, points: Object.fromEntries(order.map((u) => [u, 0])), progress: 0 }
    deal(c, order[randInt(c, order.length)])
  },
  rpc: {
    maumau_play(c, me, { p_card, p_wish, p_mau }) {
      check(c, me)
      const s = c.m.settings; const st = c.m.state
      const h = hand(c, me)
      if (!h.includes(p_card)) fail('Die Karte hast du nicht')
      const rk = rank(p_card)
      if (st.pending7 > 0 && !(rk === 0 && s.stack7)) fail(`Du musst ${st.pending7} Karten ziehen – oder eine 7 drauflegen`)
      if (!playable(st as { pending7: number; top: number; wish: number | null }, s, p_card)) fail('Passt nicht')
      if (rk === 4 && s.jack && !(typeof p_wish === 'number' && p_wish >= 0 && p_wish <= 3)) fail('Welche Farbe wünschst du dir?')
      const nh = [...h]; nh.splice(nh.indexOf(p_card), 1)
      c.priv[me] = { ...c.priv[me], hand: nh }
      c.hidden.discard = [...(c.hidden.discard ?? []), st.top]
      Object.assign(st, { top: p_card, wish: rk === 4 && s.jack ? p_wish : null, pending7: rk === 0 && s.seven ? st.pending7 + 2 : 0, last: { by: me, card: p_card, wish: p_wish ?? null } })
      let penalty = false
      if (nh.length === 1 && !p_mau) {
        drawCards(c, me, 2); penalty = true
        const p = c.players.find((x) => x.user_id === me)!; p.public = { ...p.public, maumiss: (p.public.maumiss ?? 0) + 1 }
        st.last = { ...st.last, penalty: true }
      }
      syncCounts(c)
      if (nh.length === 0) { roundEnd(c, me); return { roundWon: true } }
      if (rk === 7 && s.ace) { st.drew = false; return { again: true, penalty } }
      advance(c, me, rk === 1 && s.eight ? 2 : 1)
      return { penalty }
    },
    maumau_draw(c, me) {
      check(c, me)
      const st = c.m.state
      if (st.pending7 > 0) {
        const n = drawCards(c, me, st.pending7)
        Object.assign(st, { pending7: 0, last: { by: me, drew: n } })
        advance(c, me, 1)
        return { drew: n, passed: true }
      }
      if (st.drew) fail('Schon gezogen – leg eine Karte oder passe')
      const n = drawCards(c, me, 1)
      Object.assign(st, { drew: true, last: { by: me, drew: n } })
      return { drew: n }
    },
    maumau_pass(c, me) {
      check(c, me)
      if (!c.m.state.drew) fail('Erst ziehen')
      advance(c, me, 1)
    },
  },
  actor: (c) => (c.m.status === 'playing' ? c.m.turn : null),
  secret: () => true,
}
