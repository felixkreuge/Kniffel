// Anzeige-Logik am Pokertisch: Spielstand lesen, was darf ich gerade, Töpfe, Texte
import { useEffect, useRef, useState } from 'react'
import { catOf, chances, handName, type PokerSettings } from '../../games/poker/rules'
import { fx } from '../../lib/fx'
import type { Match } from '../match/types'
import { fmt } from './parts'

export interface Seat {
  stack: number; bet: number; in: number; buys: number; more?: number; bot?: boolean; time?: number
  dealt?: boolean; folded?: boolean; allin?: boolean; acted?: boolean; out?: boolean; left?: boolean; away?: boolean; ready?: boolean; shown?: boolean
  start?: number; place?: number; prize?: number; net?: number; cash?: number; last?: [string, number] | null; cards?: number[]
}
export interface HandResult {
  pots: { amt: number; w: string[]; el: string[] }[]; won: Record<string, number>; score: Record<string, number>; net: Record<string, number>
  showdown: boolean; run: number | null; refund?: { id: string; amt: number }
}
export interface PState {
  phase: 'bet' | 'show' | 'over'; hand: number; nr: number; street: number; board: number[]; order: string[]; p: Record<string, Seat>
  /** wer dran ist (aus matches.turn) */
  turnOf?: string | null
  btn: number; sbi: number; bbi: number; sb: number; bb: number; level: number; next?: { sb: number; hands?: number; at?: string } | null
  cur: number; min: number; dead: number; raises: number
  last?: { by: string; type: string; to: number; allin?: boolean }; log: [string, string, number, number][]
  result?: HandResult; prev?: { hand: number; board: number[]; result: HandResult; log: [string, string, number, number][]; cards: Record<string, number[]> }
}
export const cfgOf = (m: Pick<Match, 'settings'>) => m.settings as unknown as PokerSettings
export const potTotal = (st: PState) => st.order.reduce((a, u) => a + (st.p[u].in ?? 0), 0) + (st.dead ?? 0)

/** Haupt- und Nebenpötte, sobald jemand all-in ist */
export function livePots(st: PState): number[] {
  const inHand = st.order.filter((u) => st.p[u].dealt && !st.p[u].folded)
  const caps = [...new Set(inHand.filter((u) => st.p[u].allin).map((u) => st.p[u].in))].sort((a, b) => a - b)
  if (!caps.length) return [potTotal(st)]
  const out: number[] = []; let prev = 0
  for (const c of [...caps, Infinity]) {
    const amt = st.order.reduce((a, u) => a + Math.max(0, Math.min(st.p[u].in, c) - prev), 0) + (prev === 0 ? st.dead ?? 0 : 0)
    if (amt > 0) out.push(amt)
    prev = c
  }
  return out
}

/** Was darf ich? (gleiche Regeln wie poker_do auf dem Server) */
export function options(st: PState, cfg: PokerSettings, me: string) {
  const p = st.p[me], toCall = Math.max(0, Math.min(st.cur - p.bet, p.stack)), all = p.bet + p.stack
  const act = st.order.filter((u) => st.p[u].dealt && !st.p[u].folded && !st.p[u].allin).length
  const cap = cfg.limit === 'pl' ? Math.min(all, st.cur + potTotal(st) + Math.max(st.cur - p.bet, 0)) : all
  const canRaise = (!p.acted || st.cur - p.bet >= st.min) && act > 1 && all > st.cur
  const minTo = Math.min(st.cur + st.min, all)
  return { toCall, callAllin: toCall > 0 && toCall >= p.stack, canRaise, minTo, maxTo: Math.max(cap, minTo), all, pot: potTotal(st) }
}

export function actionText(type: string, to: number, allin?: boolean): string {
  if (allin || type === 'allin') return `All-in ${fmt(to)}`
  switch (type) {
    case 'fold': return 'Fold'
    case 'check': return 'Check'
    case 'call': return `Call ${fmt(to)}`
    case 'bet': return `Bet ${fmt(to)}`
    case 'raise': return `Raise ${fmt(to)}`
    default: return 'Steht auf'
  }
}
export const STREETS = ['Vor dem Flop', 'Flop', 'Turn', 'River']

/** Wer gewinnt womit: eine Zeile pro Pott */
export function resultLines(r: HandResult, name: (id: string) => string, me: string): { text: string; sub?: string; mine: boolean }[] {
  return r.pots.map((p, i) => {
    const who = p.w.map(name).join(' & '), many = p.w.length > 1, mine = p.w.includes(me)
    const s = r.score[p.w[0]]
    const verb = many ? 'teilen sich' : p.w[0] === me ? 'gewinnst' : 'gewinnt'
    return { text: `${who} ${verb} ${fmt(p.amt)}`, sub: [r.pots.length > 1 ? (i ? `Nebenpott ${i}` : 'Hauptpott') : '', r.showdown && s !== undefined ? handName(s) : 'Alle anderen haben gepasst'].filter(Boolean).join(' · '), mine }
  }).filter((l, i, a) => i === 0 || l.text !== a[i - 1].text)
}

/** Zeigt neue Karten nacheinander und das Ergebnis erst, wenn alle liegen. Beim ersten Laden steht alles sofort */
export function useStage(st: PState) {
  const [shown, setShown] = useState(st.board.length)
  const [settled, setSettled] = useState(st.phase !== 'bet')
  const cur = useRef({ hand: st.hand, shown: st.board.length, nr: st.nr })
  useEffect(() => {
    const c = cur.current
    if (c.nr === st.nr && c.hand === st.hand && c.shown === st.board.length) return
    if (c.hand !== st.hand) { c.hand = st.hand; c.shown = 0; setShown(0); setSettled(false); if (st.phase === 'bet') fx.deal(st.order.filter((u) => st.p[u].dealt).length * 2) }
    if (c.nr !== st.nr) {
      const l = st.last
      if (l && st.phase !== 'over' && st.log.length) {
        if (l.allin) fx.allin(); else if (l.type === 'fold') fx.muck(); else if (l.type === 'check') fx.knock(); else fx.chips()
      }
      c.nr = st.nr
    }
    if (st.phase === 'bet') setSettled(false)
    const ts: ReturnType<typeof setTimeout>[] = []
    let t = 350, n = c.shown
    const slow = st.result?.run !== null && st.result?.run !== undefined
    if (n < st.board.length) setSettled(false)
    while (n < st.board.length) {
      n = n < 3 ? 3 : n + 1
      const k = n
      ts.push(setTimeout(() => { c.shown = k; setShown(k); fx.card() }, t))
      t += slow ? 1500 : 500
    }
    if (st.phase !== 'bet') ts.push(setTimeout(() => setSettled(true), t + (st.result?.showdown ? 300 : 0)))
    return () => ts.forEach(clearTimeout)
  }, [st.nr, st.hand, st.phase]) // eslint-disable-line react-hooks/exhaustive-deps
  return { shown: Math.min(shown, st.board.length), settled: st.phase !== 'bet' && settled }
}

/** Gewinnchancen beim All-in, wenn alle Karten offen liegen */
export function useChances(st: PState, shown: number, on: boolean): Record<string, number> | null {
  const [v, setV] = useState<Record<string, number> | null>(null)
  useEffect(() => {
    if (!on) { setV(null); return }
    const ids = st.order.filter((u) => st.p[u].dealt && !st.p[u].folded && st.p[u].cards)
    if (ids.length < 2) { setV(null); return }
    const c = chances(ids.map((u) => st.p[u].cards!), st.board.slice(0, shown))
    setV(Object.fromEntries(ids.map((u, i) => [u, c[i]])))
  }, [st.nr, shown, on]) // eslint-disable-line react-hooks/exhaustive-deps
  return v
}
export { catOf }

const HELP = 'poker-help'
export const loadHelp = () => { try { return localStorage.getItem(HELP) !== '0' } catch { return true } }
export const saveHelp = (on: boolean) => { try { localStorage.setItem(HELP, on ? '1' : '0') } catch { /* egal */ } }
