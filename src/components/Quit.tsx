import { ReactNode, useState } from 'react'
import { motion } from 'framer-motion'
import { errText, supabase } from '../lib/supabase'
import { Sheet, useToast } from './ui'
import type { Game } from '../lib/types'
import type { Match } from '../pages/match/types'

export interface QuitInfo { kind: 'game' | 'match'; id: string; text: string }

type Seat = { user_id: string; forfeited?: boolean; is_bot?: boolean }
const rest = (ps: Seat[], me: string) => ps.filter((p) => p.user_id !== me && !p.forfeited)
const WAITING = 'Die Partie hat noch nicht angefangen.'
const versus = (n: number) => (n > 1 ? 'Die anderen spielen ohne dich weiter. Für dich zählt es als aufgegeben.' : 'Das zählt als aufgegeben, dein Gegner gewinnt.')

/** Was passiert beim Abbrechen? (Kniffel) */
export const quitGame = (g: Game, ps: Seat[], me: string): QuitInfo => ({
  kind: 'game', id: g.id,
  text: g.status === 'waiting' ? WAITING : g.mode === 'solo' ? 'Die Partie ist dann weg und zählt nirgends.' : versus(rest(ps, me).length),
})
/** Was passiert beim Abbrechen? (Spielesaal und Poker, Spiegel von match_cancel) */
export const quitMatch = (m: Match, ps: Seat[], me: string): QuitInfo => {
  const others = rest(ps, me), coins = m.stake > 0 || m.pot > 0
  const alone = !others.some((p) => !p.is_bot)
  const seat = m.game === 'poker' ? m.state.p?.[me] : null
  const text = m.status === 'waiting' ? `${WAITING}${coins ? ' Einsätze gibt’s zurück.' : ''}`
    : alone && !coins ? 'Die Partie wird gelöscht und zählt nirgends.'
    : seat?.out ? 'Du bist schon raus und verlässt nur den Tisch.'
    : seat && m.settings.format === 'cash' ? `Du stehst auf${coins ? ' und bekommst deine Chips als Coins zurück' : ''}. Was schon im Pott liegt, bleibt drin.`
    : `${alone ? 'Das zählt als aufgegeben.' : versus(others.length)}${coins ? ' Dein Einsatz ist weg.' : ''}`
  return { kind: 'match', id: m.id, text }
}

/** Rückfrage vor dem Abbrechen. onDone(true) = Partie gibt es nicht mehr */
export function QuitSheet({ info, onClose, onDone }: { info: QuitInfo | null; onClose: () => void; onDone: (gone: boolean) => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (!info || busy) return
    setBusy(true)
    const { data, error } = info.kind === 'game' ? await supabase.rpc('forfeit_game', { p_game: info.id }) : await supabase.rpc('match_cancel', { p_id: info.id })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    onClose()
    onDone(data === true)
  }
  return (
    <Sheet open={!!info} onClose={onClose} title="Partie abbrechen?">
      <p className="text-base text-muted mb-4" data-testid="quit-text">{info?.text}</p>
      <div className="flex gap-2 pb-2">
        <button type="button" onClick={onClose} className="flex-1 h-14 rounded-2xl bg-white/10 font-black">Weiterspielen</button>
        <button type="button" disabled={busy} onClick={go} data-testid="quit-go" className="flex-1 h-14 rounded-2xl bg-loss text-white font-black disabled:opacity-50">Abbrechen</button>
      </div>
    </Sheet>
  )
}

/** Laufende Partie in einer Liste: antippen = öffnen, ✕ = abbrechen */
export function GameRowCard({ id, turn, onOpen, onQuit, children }: { id: string; turn: boolean; onOpen: () => void; onQuit: () => void; children: ReactNode }) {
  return (
    <div className={`glass rounded-2xl flex items-stretch ${turn ? 'ring-2 ring-cyan' : ''}`}>
      <motion.button type="button" whileTap={{ scale: 0.98 }} onClick={onOpen} className="flex-1 min-w-0 p-3 pr-1 flex items-center gap-3 text-left">{children}</motion.button>
      <button type="button" aria-label="Partie abbrechen" data-testid={`quit-${id}`} onClick={onQuit} className="w-12 min-h-12 shrink-0 grid place-items-center text-muted font-black">✕</button>
    </div>
  )
}

export const QuitButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" aria-label="Partie abbrechen" data-testid="quit" onClick={onClick} className="w-10 h-10 rounded-full glass font-black text-loss">✕</button>
)
