// Abrechnung: Platzierung im Turnier, Gewinn und Verlust im Cash Game
import { motion } from 'framer-motion'
import { ShareResult } from '../../components/chat/parts'
import { fmt as coins } from '../../lib/levels'
import type { Match, MatchPlayer } from '../match/types'
import type { PState } from './logic'
import { fmt } from './parts'
import { Recap } from './Recap'

export function PokerResult({ m, players, me, onRematch, onHome }: { m: Match; players: MatchPlayer[]; me: string; onRematch: () => void; onHome: () => void }) {
  const st = m.state as unknown as PState, tour = m.settings.format === 'tour', real = m.stake > 0
  const mine = players.find((p) => p.user_id === me), r = mine?.reward as (NonNullable<MatchPlayer['reward']> & { net?: number }) | null | undefined
  const net = (u: string) => st.p[u]?.net ?? 0
  const list = [...players].sort((a, b) => (tour ? (st.p[a.user_id]?.place ?? 9) - (st.p[b.user_id]?.place ?? 9) : net(b.user_id) - net(a.user_id)))
  const place = st.p[me]?.place ?? 0, won = !!m.winners?.includes(me)
  const title = tour ? (won ? 'TURNIERSIEG! 🏆' : `${place}. Platz`) : net(me) > 0 ? 'Im Plus! 💰' : net(me) < 0 ? 'Im Minus' : 'Plus minus null'
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/92 grid place-items-center px-6 overflow-y-auto">
      <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 15 }} className="w-full max-w-sm glass rounded-[28px] p-5 text-center my-6" data-testid="poker-over">
        <div className={`${tour && won ? 'text-3xl' : 'text-4xl'} font-black italic whitespace-nowrap ${won || net(me) > 0 ? 'text-gold' : ''}`} data-testid="result-title">{title}</div>
        <div className="text-sm text-muted mt-1">{st.hand} {st.hand === 1 ? 'Hand' : 'Hände'} gespielt</div>
        <div className="flex flex-col gap-1.5 mt-4">
          {list.map((p, i) => {
            const s = st.p[p.user_id], n = net(p.user_id)
            return (
              <div key={p.user_id} className={`rounded-2xl px-3 py-2.5 flex items-center gap-3 ${m.winners?.includes(p.user_id) ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
                <span className="w-7 text-lg font-black">{tour ? ['🥇', '🥈', '🥉'][(s?.place ?? 9) - 1] ?? `${s?.place ?? i + 1}.` : `${i + 1}.`}</span>
                <span className="flex-1 text-left font-bold truncate">{p.user_id === me ? 'Du' : p.profiles?.display_name}</span>
                {tour ? (s?.prize ? <span className="font-mono font-black text-gold">+{fmt(s.prize)}</span> : null) : <span className={`font-mono font-black ${n > 0 ? 'text-win' : n < 0 ? 'text-loss' : ''}`}>{n > 0 ? '+' : ''}{fmt(n)}</span>}
              </div>
            )
          })}
        </div>
        {r && (
          <div className="mt-4 rounded-2xl bg-white/5 p-3 flex justify-center gap-5" data-testid="reward">
            {real && r.net !== undefined && <div><div className={`text-2xl font-black ${r.net >= 0 ? 'text-gold' : 'text-loss'}`}>{r.net > 0 ? '+' : ''}{coins(r.net)}</div><div className="text-xs text-muted font-bold">vom Tisch</div></div>}
            <div><div className="text-2xl font-black text-gold">+{coins(r.coins)}</div><div className="text-xs text-muted font-bold">{real ? 'Prämie' : 'Coins'}</div></div>
            <div><div className="text-2xl font-black text-cyan">+{coins(r.xp)}</div><div className="text-xs text-muted font-bold">XP</div></div>
          </div>
        )}
        {r?.note && <div className="text-xs text-muted mt-2">Keine Siegprämie: {r.note}</div>}
        <div className="mt-4"><Recap id={m.id} /></div>
        <div className="flex flex-col gap-2 mt-5">
          <motion.button whileTap={{ scale: 0.97 }} onClick={onRematch} data-testid="rematch" className="h-14 rounded-2xl btn-primary font-black text-lg">{m.rematch_id ? 'Zum neuen Tisch ➜' : 'Nochmal, gleicher Tisch'}</motion.button>
          <ShareResult src="match" id={m.id} />
          <button type="button" onClick={onHome} data-testid="poker-home" className="h-12 rounded-2xl bg-white/10 font-bold">Zum Poker</button>
        </div>
      </motion.div>
    </motion.div>
  )
}
