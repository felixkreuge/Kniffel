// ✍️ Stadt-Land-Fluss – TS-Gegenstück zu 0014_slf.sql (Pass & Play: jede:r tippt nacheinander mit eigener Uhr)
import { Ctx, LocalRules, active, fail, finish, randInt } from '../engine'

export const LETTERS = 'A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,R,S,T,U,V,W,Z'.split(',')
export const DEFAULT_CATS = ['Stadt', 'Land', 'Fluss', 'Name', 'Tier', 'Beruf']
export const MIN_CATS = 3, MAX_CATS = 8, CAT_LEN = 24
/** Kategorien aufräumen: Leerzeichen, leere, doppelte, zu lange (Spiegel: slf_cats, Migration 0043) */
export function cleanCats(list: unknown[], max = MAX_CATS): string[] {
  const out: string[] = []
  for (const x of list) {
    if (typeof x !== 'string') continue
    const c = x.replace(/\s+/g, ' ').trim().slice(0, CAT_LEN).trim()
    if (c && !out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c)
  }
  return out.slice(0, max)
}

export const slfNorm = (t: string | null | undefined) =>
  (t ?? '').trim().replace(/[ÄÖÜ]/g, (x) => x.toLowerCase()).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '')
export const slfFirst = (t: string | null | undefined) =>
  (t ?? '').trim().slice(0, 1).replace(/[Ää]/, 'a').replace(/[Öö]/, 'o').replace(/[Üü]/, 'u').toLowerCase()

/** Ab so vielen 👎 ist eine Antwort abgelehnt: mehr als die Hälfte der anderen (n = alle Mitspieler) */
export const slfVotesNeeded = (n: number) => Math.max(1, Math.floor((n - 1) / 2) + 1)

/** Punkte einer Runde: reveal[user][cat] = Antwort, votes[user][cat] = Liste der Zweifler */
export function slfScore(cats: string[], letter: string, reveal: Record<string, Record<string, string>>, votes: Record<string, Record<string, string[]>>, n: number) {
  const pts: Record<string, Record<string, number>> = Object.fromEntries(Object.keys(reveal).map((u) => [u, {}]))
  const l = letter.toLowerCase()
  for (const cat of cats) {
    const valid: Record<string, string> = {}
    for (const [u, a] of Object.entries(reveal)) {
      const v = votes[u]?.[cat]?.length ?? 0
      const ans = a?.[cat] ?? ''
      if (slfNorm(ans) !== '' && slfFirst(ans) === l && v < slfVotesNeeded(n)) valid[u] = slfNorm(ans)
    }
    const cnt = Object.keys(valid).length
    for (const u of Object.keys(reveal)) {
      let p = 0
      if (u in valid) {
        const dup = Object.entries(valid).filter(([k, v]) => k !== u && v === valid[u]).length
        p = cnt === 1 ? 20 : dup > 0 ? 5 : 10
      }
      pts[u][cat] = p
    }
  }
  return pts
}

function newRound(c: Ctx) {
  const st = c.m.state
  const used: string[] = st.used ?? []
  const free = LETTERS.filter((x) => !used.includes(x))
  const letter = free[randInt(c, free.length)]
  Object.assign(st, { round: (st.round ?? 0) + 1, letter, used: [...used, letter], phase: 'answer', done: {}, stopper: null, reveal: null, votes: {}, ready: {} })
  c.m.turn = null
  for (const p of c.players) c.priv[p.user_id] = { answers: {}, started: null }
}

function reveal(c: Ctx) {
  Object.assign(c.m.state, { phase: 'review', reveal: Object.fromEntries(active(c).map((p) => [p.user_id, c.priv[p.user_id]?.answers ?? {}])) })
}

function score(c: Ctx) {
  const st = c.m.state
  const n = active(c).length
  const pts = slfScore(c.m.settings.cats as string[], st.letter, st.reveal, st.votes ?? {}, n)
  const totals: Record<string, number> = { ...st.totals }
  for (const [u, byCat] of Object.entries(pts)) {
    for (const p of Object.values(byCat)) {
      totals[u] = (totals[u] ?? 0) + p
      if (p === 20) { const pl = c.players.find((x) => x.user_id === u)!; pl.public = { ...pl.public, twenty: (pl.public.twenty ?? 0) + 1 } }
    }
  }
  Object.assign(st, { totals, phase: 'scored', history: [...st.history, { round: st.round, letter: st.letter, answers: st.reveal, points: pts, votes: st.votes }], progress: (st.progress ?? 0) + 10 })
  c.players.forEach((p) => { p.score = totals[p.user_id] ?? 0 })
  if (st.round >= Number(c.m.settings.rounds)) {
    const live = active(c).map((p) => p.user_id)
    const best = Math.max(...live.map((u) => totals[u] ?? 0))
    finish(c, live.filter((u) => (totals[u] ?? 0) === best))
    return
  }
  newRound(c)
}

export const slfRules: LocalRules = {
  init(c) {
    const s = c.m.settings
    let cats = cleanCats(Array.isArray(s.cats) ? s.cats : [])
    if (cats.length < MIN_CATS) cats = DEFAULT_CATS
    const r = Number(s.rounds ?? 5)
    c.m.settings = { cats, rounds: Math.min(10, Math.max(3, Number.isFinite(r) ? r : 5)), time: [60, 90, 120].includes(Number(s.time)) ? Number(s.time) : 90 }
    c.m.state = { round: 0, used: [], totals: Object.fromEntries(c.players.map((p) => [p.user_id, 0])), history: [], progress: 0 }
    newRound(c)
  },
  rpc: {
    slf_begin(c, me) {
      if (!c.priv[me].started) c.priv[me] = { ...c.priv[me], started: new Date().toISOString() }
      return c.priv[me].started
    },
    slf_save(c, me, { p_answers, p_done }) {
      const st = c.m.state
      if (c.m.status !== 'playing' || st.phase !== 'answer') fail('Gerade keine Antworten möglich')
      if (st.done?.[me]) fail('Du bist schon fertig')
      const clean: Record<string, string> = {}
      for (const cat of c.m.settings.cats as string[]) clean[cat] = String(p_answers?.[cat] ?? c.priv[me]?.answers?.[cat] ?? '').trim().slice(0, 40)
      c.priv[me] = { ...c.priv[me], answers: clean }
      if (p_done) {
        st.done = { ...st.done, [me]: true }
        if (!st.stopper) st.stopper = me
        if (active(c).every((p) => st.done[p.user_id])) reveal(c)
      }
    },
    slf_vote(c, me, { p_target, p_cat, p_bad }) {
      const st = c.m.state
      if (st.phase !== 'review') fail('Abstimmen gerade nicht möglich')
      if (p_target === me) fail('Eigene Antworten kannst du nicht anzweifeln')
      const cur = (st.votes?.[p_target]?.[p_cat] ?? []).filter((x: string) => x !== me)
      if (p_bad) cur.push(me)
      st.votes = { ...st.votes, [p_target]: { ...(st.votes?.[p_target] ?? {}), [p_cat]: cur } }
    },
    slf_ready(c, me) {
      const st = c.m.state
      if (st.phase !== 'review') fail('Gerade nicht möglich')
      st.ready = { ...st.ready, [me]: true }
      if (active(c).every((p) => st.ready[p.user_id])) score(c)
    },
  },
  actor(c) {
    if (c.m.status !== 'playing') return null
    const st = c.m.state
    if (st.phase === 'answer') return active(c).find((p) => !st.done?.[p.user_id])?.user_id ?? null
    if (st.phase === 'review') return active(c).find((p) => !st.ready?.[p.user_id])?.user_id ?? null
    return null
  },
  secret: (c) => c.m.state.phase === 'answer',
}
