// Schocken: jeder Wurf bleibt lange genug liegen. Der letzte erlaubte Wurf beendet den Zug auf dem Server sofort,
// ohne das hier wären die Würfel weg, bevor man sie sieht. Die Anzeige läuft dem echten Stand deshalb kurz hinterher.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Match } from './types'

/** So lange liegt ein Wurf, nach dem derselbe Spieler weiterwürfelt, bzw. sein letzter (Server: match_bot_step, 0033) */
export const MID_MS = 1500
export const LAST_MS = 2600
/** Nach „Stehen“: der Wurf war schon zu sehen, bleibt aber noch liegen, bevor der Nächste kommt */
export const DONE_MS = 1900

type Res = { dice: number[]; rolls: number; held?: boolean[] }
const rnd = (m: Match) => m.state.round ?? {}
const throwKey = (m: Match) => `${m.turn}|${m.state.progress ?? 0}|${rnd(m).rollNo ?? 0}|${(rnd(m).dice ?? []).join('')}`

/** Zwischenbilder von einem Stand zum nächsten: alle Würfe, die der Server schon abgeräumt hat, dann der neue Stand */
export function steps(prev: Match, next: Match): Match[] {
  const pr = rnd(prev); const nr = rnd(next)
  const jump = (next.state.progress ?? 0) - (prev.state.progress ?? 0)
  const res: Record<string, Res> | undefined = jump === 0 ? nr.results : jump === 1 ? next.state.last?.results : undefined
  if (!res || prev.status !== 'playing') return [next]
  const out: Match[] = []
  const done: Record<string, Res> = { ...pr.results }
  let lim = pr.maxRolls ?? null
  for (const u of (pr.order ?? []) as string[]) {
    const r = res[u]
    if (!r || done[u]) continue
    const seen = prev.turn === u && pr.rollNo === r.rolls && (pr.dice ?? []).join() === r.dice.join()
    if (seen) out.push({ ...prev, state: { ...prev.state, done: DONE_MS } })
    else {
      out.push({ ...prev, turn: u, state: { ...prev.state, done: LAST_MS, round: { ...pr, maxRolls: lim, results: { ...done }, dice: r.dice, rollNo: r.rolls, held: r.held ?? null, mustRoll: false } } })
    }
    done[u] = r
    lim ??= r.rolls
  }
  return [...out, next]
}

/** Wie lange der gezeigte Stand mindestens stehen bleibt, bevor der nächste kommt */
export function dwell(cur: Match, next: Match, me: string, local: boolean): number {
  if (!rnd(cur).rollNo || (throwKey(cur) === throwKey(next) && !cur.state.done)) return 0
  if (cur.state.done) return cur.state.done
  if ((local || cur.turn === me)) return 0 // selbst weitergetippt
  return cur.turn === next.turn && cur.state.progress === next.state.progress ? MID_MS : LAST_MS
}

/** Gezeigter Stand + ob er noch hinterherläuft (dann sind die Knöpfe gesperrt) */
export function usePaced(m: Match, me: string, local = false): { view: Match; lag: boolean } {
  const [view, setView] = useState(m)
  const cur = useRef(m); const latest = useRef(m); const since = useRef(Date.now())
  const queue = useRef<Match[]>([]); const timer = useRef<ReturnType<typeof setTimeout>>()
  const who = useRef(me); who.current = me
  const run = useCallback(() => {
    clearTimeout(timer.current)
    while (queue.current.length) {
      const next = queue.current[0]
      const wait = dwell(cur.current, next, who.current, local) - (Date.now() - since.current)
      if (wait > 0) { timer.current = setTimeout(run, wait); return }
      queue.current.shift()
      if (throwKey(cur.current) !== throwKey(next) || next.state.done) since.current = Date.now()
      cur.current = next
      setView(next)
    }
  }, [local])
  useEffect(() => {
    if (m === latest.current) return
    // Zu weit hinten (Handy war weg): nur noch das Letzte zeigen
    queue.current = [...queue.current, ...steps(latest.current, m)].slice(-5)
    latest.current = m
    run()
  }, [m, run])
  useEffect(() => () => clearTimeout(timer.current), [])
  return { view, lag: view !== m }
}
