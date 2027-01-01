import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { fx } from '../../lib/fx'
import type { GameProps } from './types'
import { useGear } from '../../lib/gear'
import { TILES } from '../../lib/cosmetics'

const norm = (t: string) => t.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '')
const first = (t: string) => t.trim().charAt(0).toLowerCase().replace('ä', 'a').replace('ö', 'o').replace('ü', 'u')

export function Slf({ m, players, me, priv, act, rpc, top }: GameProps) {
  const st = m.state
  const cats: string[] = (m.settings.cats as string[]) ?? []
  const phase = st.phase as 'answer' | 'review' | 'scored'
  const letter: string = st.letter ?? '?'
  const tile = useGear('tiles')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [left, setLeft] = useState(0)
  const [start, setStart] = useState<number | null>(null)
  const [summary, setSummary] = useState<null | { round: number; letter: string; mine: number }>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout>>()
  const roundRef = useRef<number>(0)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const tickRef = useRef<() => number>()
  const done = !!st.done?.[me]
  const nameOf = (id: string) => (id === me ? 'Du' : players.find((p) => p.user_id === id)?.profiles?.display_name ?? '?')
  const active = players.filter((p) => !p.forfeited)

  // Neue Runde: Felder leeren, Zusammenfassung der letzten Runde zeigen
  useEffect(() => {
    if (st.round !== roundRef.current) {
      const prev = roundRef.current
      roundRef.current = st.round
      setAnswers((priv.answers as Record<string, string>) ?? {})
      setStart(null)
      if (prev) {
        const h = (st.history ?? [])[st.history.length - 1]
        if (h) {
          const mine = Object.values((h.points?.[me] ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0)
          setSummary({ round: h.round, letter: h.letter, mine })
          fx.score()
          setTimeout(() => setSummary(null), 4500)
        }
      } else fx.shake()
      setTimeout(() => { if (!(document.activeElement instanceof HTMLInputElement)) inputs.current[0]?.focus() }, 400)
    }
  }, [st.round]) // eslint-disable-line react-hooks/exhaustive-deps

  // Nebenbei: eigene Uhr starten
  useEffect(() => {
    if (m.mode === 'async' && phase === 'answer' && !done && start === null) {
      rpc<string>('slf_begin', { p_id: m.id }).then((data) => { if (data) setStart(new Date(data).getTime()) })
    }
  }, [m.mode, phase, done, start, m.id])

  // Countdown
  useEffect(() => {
    const tick = () => {
      const end = m.mode === 'async' && phase === 'answer' ? (start ?? Date.now()) + Number(m.settings.time) * 1000 : m.deadline ? new Date(m.deadline).getTime() : 0
      const l = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(l)
      // Nebenbei: bei Ablauf automatisch abgeben
      if (m.mode === 'async' && phase === 'answer' && !done && start && l === 0) submit(true)
      return l
    }
    tickRef.current = tick
  })
  useEffect(() => {
    tickRef.current?.()
    const t = setInterval(() => { const l = tickRef.current?.() ?? 0; if (phase === 'answer' && l <= 5 && l > 0) fx.tick() }, 1000)
    return () => clearInterval(t)
  }, [m.deadline, phase, start]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = (a: Record<string, string>) => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { rpc('slf_save', { p_id: m.id, p_answers: a, p_done: false }) }, 700)
  }
  const submit = async (stop: boolean) => {
    clearTimeout(saveTimer.current)
    await act('slf_save', { p_id: m.id, p_answers: answers, p_done: stop })
    if (stop) fx.win()
  }

  // Offene Stimmen erst abschicken, dann „fertig“ – sonst wertet der Server evtl. ohne die Stimme
  const pendingVotes = useRef<Promise<unknown>[]>([])
  const vote = (target: string, cat: string, bad: boolean) => { pendingVotes.current.push(act('slf_vote', { p_id: m.id, p_target: target, p_cat: cat, p_bad: bad })); fx.hold() }
  const ready = async () => { await Promise.all(pendingVotes.current); pendingVotes.current = []; await act('slf_ready', { p_id: m.id }) }

  const totals = (st.totals ?? {}) as Record<string, number>
  const reveal = (st.reveal ?? {}) as Record<string, Record<string, string>>
  const votes = (st.votes ?? {}) as Record<string, Record<string, string[]>>
  const pct = phase === 'answer' ? left / Number(m.settings.time) : left / 60

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      {top}
      <div className="px-3 flex flex-col gap-3 pb-safe" data-testid="slf" data-phase={phase} data-round={st.round}>
        {/* Punktestand */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {active.sort((a, b) => (totals[b.user_id] ?? 0) - (totals[a.user_id] ?? 0)).map((p) => (
            <div key={p.user_id} className={`shrink-0 rounded-xl px-2.5 py-1 text-xs font-bold ${p.user_id === me ? 'bg-hertha' : 'bg-white/10'}`}>
              {nameOf(p.user_id)} <span className="font-mono">{totals[p.user_id] ?? 0}</span>{phase === 'answer' && st.done?.[p.user_id] ? ' ✓' : ''}{phase === 'review' && st.ready?.[p.user_id] ? ' ✓' : ''}
            </div>
          ))}
        </div>

        {/* Buchstabe + Uhr */}
        <div className="glass rounded-3xl p-4 flex items-center gap-4">
          <motion.div key={letter} initial={{ rotateY: 720, scale: 0.3 }} animate={{ rotateY: 0, scale: 1 }} transition={{ duration: 0.9, ease: 'easeOut' }}
            className={`w-20 h-20 rounded-2xl ${TILES[tile]} grid place-items-center text-5xl font-black shadow-xl`} data-testid="slf-letter">{letter}</motion.div>
          <div className="flex-1">
            <div className="font-black text-lg">Runde {st.round}/{String(m.settings.rounds)}</div>
            <div className="text-xs text-muted">{phase === 'answer' ? (st.stopper ? `🛑 ${nameOf(st.stopper)} hat Stopp gerufen!` : 'Alles mit diesem Buchstaben') : 'Antworten prüfen – 👎 bei Quatsch'}</div>
            <div className="h-2 rounded-full bg-white/10 mt-2 overflow-hidden">
              <motion.div animate={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%` }} className={`h-full rounded-full ${left <= 10 ? 'bg-loss' : 'bg-cyan'}`} />
            </div>
          </div>
          <div className={`font-mono font-black text-2xl w-12 text-right ${left <= 10 ? 'text-loss' : ''}`}>{left}</div>
        </div>

        <AnimatePresence>
          {summary && (
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-2xl bg-gold/15 border border-gold/40 p-3 text-center font-bold" data-testid="slf-summary">
              Runde {summary.round} ({summary.letter}): du holst <span className="text-gold">+{summary.mine}</span> Punkte
            </motion.div>
          )}
        </AnimatePresence>

        {phase === 'answer' && (
          done ? (
            <div className="glass rounded-3xl p-6 text-center">
              <div className="text-4xl mb-2">✅</div>
              <div className="font-black">Abgegeben!</div>
              <div className="text-sm text-muted mt-1">Warte auf {active.filter((p) => !st.done?.[p.user_id]).map((p) => nameOf(p.user_id)).join(', ') || 'die Auflösung'} …</div>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                {cats.map((c, i) => {
                  const v = answers[c] ?? ''
                  const wrong = v.trim() !== '' && first(v) !== letter.toLowerCase()
                  return (
                    <label key={c} className="glass rounded-2xl px-3 py-2 flex items-center gap-3">
                      <span className="w-24 shrink-0 text-xs font-bold text-muted break-words hyphens-auto" lang="de">{c}</span>
                      <input ref={(el) => { inputs.current[i] = el }} value={v} maxLength={40} enterKeyHint={i === cats.length - 1 ? 'done' : 'next'}
                        data-testid={`slf-in-${i}`} autoCapitalize="words" autoCorrect="off"
                        onChange={(e) => { const a = { ...answers, [c]: e.target.value }; setAnswers(a); save(a) }}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); inputs.current[i + 1]?.focus() } }}
                        placeholder={`${letter}…`}
                        className={`flex-1 min-w-0 bg-transparent font-bold text-lg outline-none placeholder:text-white/20 ${wrong ? 'text-loss' : ''}`} />
                    </label>
                  )
                })}
              </div>
              <motion.button whileTap={{ scale: 0.96 }} onClick={() => submit(true)} data-testid="slf-stop"
                className="h-16 rounded-2xl btn-gold font-black text-xl">🛑 STOPP! Fertig</motion.button>
              <div className="text-[11px] text-muted text-center">Wer zuerst Stopp ruft, lässt den anderen noch 10 Sekunden.</div>
            </>
          )
        )}

        {phase === 'review' && (
          <>
            <div className="flex flex-col gap-2" data-testid="slf-review">
              {cats.map((c) => {
                const entries = Object.entries(reveal).map(([u, a]) => [u, (a?.[c] ?? '').trim()] as const)
                const counts = new Map<string, number>()
                entries.forEach(([, a]) => { if (a) counts.set(norm(a), (counts.get(norm(a)) ?? 0) + 1) })
                return (
                  <div key={c} className="glass rounded-2xl p-3">
                    <div className="text-xs font-black text-muted mb-1.5 break-words">{c}</div>
                    {entries.map(([u, a]) => {
                      const v = votes[u]?.[c] ?? []
                      const mine = v.includes(me)
                      const wrong = !a || first(a) !== letter.toLowerCase()
                      const dup = a && (counts.get(norm(a)) ?? 0) > 1
                      return (
                        <div key={u} className="flex items-center gap-2 py-0.5">
                          <span className="w-16 text-xs text-muted truncate">{nameOf(u)}</span>
                          <span className={`flex-1 font-bold truncate ${wrong ? 'text-loss line-through' : v.length ? 'text-loss/80' : ''}`}>{a || '—'}{dup ? <span className="text-[10px] text-gold ml-1">doppelt</span> : null}</span>
                          {u !== me && a && !wrong && (
                            <button type="button" onClick={() => vote(u, c, !mine)} data-testid={`slf-vote-${c}-${u}`}
                              className={`h-8 px-2 rounded-lg text-sm font-black ${mine ? 'bg-loss text-white' : 'bg-white/10'}`}>👎{v.length ? ` ${v.length}` : ''}</button>
                          )}
                          {u === me && v.length > 0 && <span className="text-xs text-loss font-bold">👎 {v.length}</span>}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
            <motion.button whileTap={{ scale: 0.96 }} disabled={!!st.ready?.[me]} onClick={ready} data-testid="slf-ready"
              className="h-14 rounded-2xl btn-primary font-black text-lg disabled:opacity-40 mb-4">{st.ready?.[me] ? 'Warte auf die anderen …' : 'Fertig geprüft ✓'}</motion.button>
          </>
        )}
      </div>
    </div>
  )
}
