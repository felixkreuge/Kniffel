// Schocken: „Zwei Fünfen bringen Glück!“ – steht groß in der Mitte. Bots antworten von selbst, Mitspieler per Knopf.
// Läuft nur über den Spielkanal, nichts wird gespeichert und nichts zählt fürs Spiel.
import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { fx } from '../../lib/fx'
import type { Match, MatchPlayer } from './types'

export const CALL = 'Zwei Fünfen bringen Glück!'
export const REPLY = 'Aber nur, wenn man dran glaubt!'

const two5 = (d?: number[]) => !!d && d.filter((x) => x === 5).length === 2

/** Kennung des Wurfs, wenn der jüngste Wurf dieses Spielers genau zwei Fünfen hat (einmal pro Runde), sonst null.
 *  Der letzte erlaubte Wurf beendet den Zug sofort: dann zählt das Ergebnis dieser Runde bzw. kurz danach das der vorigen */
export function fivesKey(m: Pick<Match, 'state' | 'turn'>, u: string): string | null {
  const st = m.state; const r = st.round ?? {}; const nr: number = st.progress ?? 0
  if (m.turn === u && r.rollNo > 0) return two5(r.dice) ? `${u}:${nr}` : null
  if (r.results?.[u]) return two5(r.results[u].dice) ? `${u}:${nr}` : null
  if (!Object.keys(r.results ?? {}).length && two5(st.last?.results?.[u]?.dice)) return `${u}:${nr - 1}`
  return null
}

interface Show { key: string; by: string; replies: string[]; answered: boolean }

export function useLucky(ch: RealtimeChannel | null, me: string, players: MatchPlayer[], local = false) {
  const [show, setShow] = useState<Show | null>(null)
  const [big, setBig] = useState(false)
  const [sent, setSent] = useState<string[]>([])
  const ps = useRef(players); ps.current = players
  const mine = useRef(me); mine.current = me
  const seen = useRef(new Set<string>())
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const bigT = useRef<ReturnType<typeof setTimeout>>()
  const stop = () => { timers.current.forEach(clearTimeout); timers.current = []; clearTimeout(bigT.current) }
  useEffect(() => stop, [])

  const grow = useCallback((ms: number) => { setBig(true); clearTimeout(bigT.current); bigT.current = setTimeout(() => setBig(false), ms) }, [])
  const addReply = useCallback((key: string, u: string) => {
    setShow((s) => (s && s.key === key && !s.replies.includes(u) ? { ...s, replies: [...s.replies, u] } : s))
    grow(3500); fx.hold()
  }, [grow])
  const open = useCallback((key: string, by: string) => {
    if (seen.current.has(key)) return
    seen.current.add(key)
    stop()
    setShow({ key, by, replies: [], answered: !local && by === mine.current })
    grow(4500); fx.score()
    const bots = ps.current.filter((p) => p.is_bot && !p.forfeited && p.user_id !== by)
    bots.forEach((b, i) => timers.current.push(setTimeout(() => addReply(key, b.user_id), 1500 + i * 600)))
    timers.current.push(setTimeout(() => setShow((s) => (s?.key === key ? null : s)), 15_000))
  }, [addReply, grow, local])

  /** Vor subscribe aufrufen */
  const bind = useCallback((c: RealtimeChannel) => {
    const player = (u: unknown) => ps.current.find((p) => p.user_id === u && u !== mine.current)
    return c
      .on('broadcast', { event: 'lucky' }, ({ payload }) => { if (player(payload.by) && String(payload.key).startsWith(`${payload.by}:`)) open(payload.key, payload.by) })
      .on('broadcast', { event: 'lucky-re' }, ({ payload }) => { if (player(payload.by)) addReply(String(payload.key), payload.by) })
  }, [open, addReply])

  const call = (key: string) => {
    const by = key.split(':')[0]
    setSent((s) => [...s, key])
    ch?.send({ type: 'broadcast', event: 'lucky', payload: { key, by } })
    open(key, by)
  }
  const reply = () => {
    if (!show) return
    ch?.send({ type: 'broadcast', event: 'lucky-re', payload: { key: show.key, by: me } })
    setShow({ ...show, answered: true })
    addReply(show.key, local ? 'alle' : me)
  }
  const nameOf = (u: string) => (u === 'alle' ? 'Alle' : !local && u === me ? 'Du' : players.find((p) => p.user_id === u)?.profiles?.display_name ?? '?')

  const answer = show && !show.answered
  const layer = (
    <>
      <div className="fixed inset-0 z-[46] pointer-events-none grid place-items-center px-5">
        <AnimatePresence>
          {show && big && (
            <motion.div key={show.key} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', damping: 14, stiffness: 220 }}
              className="w-full max-w-sm rounded-[28px] border-2 border-gold bg-navy p-5 text-center shadow-2xl" data-testid="lucky">
              <div className="text-sm font-bold text-muted">{nameOf(show.by)}</div>
              <div className="text-3xl font-black italic leading-tight text-gold mt-1">{CALL}</div>
              {show.replies.map((u) => (
                <motion.div key={u} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-3 rounded-2xl bg-white/10 px-3 py-2" data-testid="lucky-reply">
                  <div className="text-xs font-bold text-muted">{nameOf(u)}</div>
                  <div className="font-black italic">{REPLY}</div>
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {/* Oben, damit die Würfel-Knöpfe unten frei bleiben */}
      <AnimatePresence>
        {answer && (
          <motion.div initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="fixed inset-x-0 z-[47] px-3 max-w-md mx-auto" style={{ top: 'calc(var(--safe-top) + 62px)' }}>
            <button type="button" onClick={reply} data-testid="lucky-answer" className="w-full min-h-14 rounded-2xl btn-gold px-3 py-1.5 shadow-2xl leading-tight">
              <span className="block text-xs font-bold opacity-80">Jetzt antworten 👇</span>
              <span className="block font-black">„{REPLY}“</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
  return { bind, call, sent, layer }
}
