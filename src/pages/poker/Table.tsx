// Der Tisch: ovaler Filz, Plätze im Kreis, Board, Pott. Ich sitze unten
import { Portrait } from '../../components/Avatar'
import { AnimatePresence, motion } from 'framer-motion'
import { PTABLES } from '../../lib/cosmetics'
import { useGear } from '../../lib/gear'
import type { MatchPlayer } from '../match/types'
import { ChipStack, FlipCard, PCard, fmt } from './parts'
import { actionText, livePots, potTotal, type PState } from './logic'

/** Plätze der anderen im Uhrzeigersinn ab links unten, in Prozent des Tischs */
const SPOTS: Record<number, [number, number][]> = {
  1: [[50, 9]], 2: [[17, 19], [83, 19]], 3: [[13, 27], [50, 9], [87, 27]],
  4: [[13, 70], [18, 17], [82, 17], [87, 70]], 5: [[13, 71], [13, 27], [50, 9], [87, 27], [87, 71]],
}
const MID: [number, number] = [50, 48]
const toMid = ([x, y]: [number, number], f: number): [number, number] => [x + (MID[0] - x) * f, y + (MID[1] - y) * f]
const AVATAR = ['from-hertha-light to-hertha', 'from-[#e0457f] to-[#7a0c3a]', 'from-[#1fbf7a] to-[#04553a]', 'from-[#ff9350] to-[#a33d05]', 'from-[#a96bff] to-[#43219a]', 'from-[#5b6b85] to-[#222b3a]']

export function Table({ st, players, me, shown, settled, hot, odds, deadline, secs }: {
  st: PState; players: MatchPlayer[]; me: string; shown: number; settled: boolean; hot: Set<number> | null; odds: Record<string, number> | null; deadline: string | null; secs: number
}) {
  const t = PTABLES[useGear('ptable')]
  const n = st.order.length, mi = Math.max(0, st.order.indexOf(me))
  const others = Array.from({ length: n - 1 }, (_, i) => st.order[(mi + 1 + i) % n])
  const spot = (u: string): [number, number] => (u === me ? [50, 98] : SPOTS[n - 1][others.indexOf(u)])
  const betAt = (u: string): [number, number] => (u === me ? [50, 80] : spot(u)[0] === 50 ? [33, 21] : toMid(spot(u), 0.4)) // oben in der Mitte daneben, sonst liegt er auf der Blase
  const btnAt = (u: string): [number, number] => {
    if (u === me) return [30, 88]
    const [x, y] = spot(u)
    return x === 50 ? [68, 14] : [x < 50 ? x + 16 : x - 16, y + (y > 50 ? 3 : -4)]
  }
  const over = st.phase !== 'bet', res = st.result
  const stackOf = (u: string) => (over && !settled && res ? st.p[u].stack - (res.won[u] ?? 0) : st.p[u].stack)
  const pot = potTotal(st), pots = livePots(st)
  const btn = st.order[st.btn]
  const pct = ([x, y]: [number, number]) => ({ left: `${x}%`, top: `${y}%` })

  return (
    <div className="relative flex-1 min-h-[300px]" data-testid="poker-table">
      {/* Rand und Filz */}
      <div className="absolute inset-x-1 top-[7%] bottom-[1%] rounded-[46%/34%] shadow-[0_18px_40px_-10px_#000c]" style={{ background: t.rail }} />
      <div className="absolute inset-x-[15px] top-[calc(7%+11px)] bottom-[calc(1%+11px)] rounded-[45%/33%] shadow-[inset_0_6px_24px_#0008]" style={{ background: t.felt }} />
      <div className="absolute inset-x-[34px] top-[calc(7%+30px)] bottom-[calc(1%+30px)] rounded-[44%/32%] border-2 pointer-events-none" style={{ borderColor: t.line }} />

      {/* Pott + Board */}
      <div className="absolute inset-x-0 flex flex-col items-center gap-1.5 -translate-y-1/2" style={{ top: `${MID[1]}%` }}>
        <div className="h-9 flex items-center gap-2 rounded-full bg-black/45 px-3" data-testid="poker-pot" data-pot={settled ? 0 : pot}>
          {!settled && pot > 0 && <ChipStack n={pot} size={16} max={4} />}
          <span className="font-mono font-black text-white">{settled && res ? `Hand ${st.hand}` : `Pott ${fmt(pot)}`}</span>
          {!settled && pots.length > 1 && <span className="text-[11px] text-white/80 font-bold">{pots.map((x, i) => `${i ? 'Neben' : 'Haupt'} ${fmt(x)}`).join(' · ')}</span>}
        </div>
        <div className="flex gap-1 h-[76px]" data-testid="poker-board" data-n={shown}>
          {Array.from({ length: 5 }, (_, i) => (i < shown
            ? <FlipCard key={`${st.hand}-${st.board[i]}`} c={st.board[i]} w={52} delay={i < 3 ? i * 0.12 : 0} dim={settled && !!hot && !hot.has(st.board[i])} glow={settled && !!hot && hot.has(st.board[i])} />
            : <div key={`x${i}`} className="rounded-md border border-dashed" style={{ width: 52, height: 74, borderColor: t.line }} />))}
        </div>
      </div>

      {/* Plätze */}
      {others.map((u) => {
        const p = st.p[u], pl = players.find((x) => x.user_id === u), turn = st.turnOf === u, gone = p.left || p.out
        const open = p.cards && (settled || (res?.run !== null && res?.run !== undefined) || p.shown), i = st.order.indexOf(u)
        const act = st.last?.by === u && !over ? actionText(st.last.type, st.last.to, st.last.allin) : p.last ? actionText(p.last[0], p.last[1]) : null
        const won = settled ? res?.won[u] ?? 0 : 0
        return (
          <div key={u} className="absolute -translate-x-1/2 -translate-y-1/2 w-[96px] flex flex-col items-center" style={{ ...pct(spot(u)), zIndex: open ? 12 : 10 }} data-testid={`seat-${i}`} data-turn={turn ? '1' : '0'}>
            <div className={`relative h-[52px] w-[96px] flex items-end justify-center ${gone || (!p.dealt && !over) ? 'opacity-40' : p.folded ? 'opacity-55' : ''}`}>
              {open ? (
                <div className="flex gap-0.5">{p.cards!.map((c, k) => <FlipCard key={c} c={c} w={37} delay={k * 0.1} dim={settled && !!hot && !hot.has(c)} glow={settled && !!hot && hot.has(c)} />)}</div>
              ) : (
                <>
                  <span className={`relative w-12 h-12 rounded-full bg-gradient-to-br ${AVATAR[i % 6]} grid place-items-center text-xl font-black text-white border-2 ${turn ? 'border-cyan' : won ? 'border-gold' : 'border-black/40'}`}>
                    {gone ? (p.left ? '👋' : '💀') : p.away ? '💤' : <Portrait id={u} name={pl?.profiles?.display_name} />}
                  </span>
                  <AnimatePresence>
                    {p.dealt && !p.folded && !gone && (
                      <motion.div key={st.hand} initial={{ opacity: 0, x: (50 - spot(u)[0]) * 2.4, y: (50 - spot(u)[1]) * 2.6, scale: 0.6 }} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} exit={{ opacity: 0, x: (50 - spot(u)[0]) * 2, y: (50 - spot(u)[1]) * 2 }}
                        transition={{ duration: 0.35, delay: 0.05 * i }} className="absolute right-1 bottom-0 flex"><PCard w={22} /><div className="-ml-3 rotate-12"><PCard w={22} /></div></motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}
            </div>
            <div className={`relative -mt-1 w-full rounded-xl px-1.5 py-1 text-center border overflow-hidden ${turn ? 'bg-[#06335f] border-cyan' : won ? 'bg-[#4a3300] border-gold' : 'bg-[#061427] border-white/20'} ${gone ? 'opacity-60' : ''}`}>
              <div className="text-xs font-bold truncate leading-tight">{pl?.profiles?.display_name}</div>
              <div className="font-mono text-[13px] font-black leading-tight text-gold" data-testid={`stack-${i}`}>{p.left ? 'weg' : p.out ? `${p.place}. Platz` : stackOf(u) === 0 && p.allin && !settled ? 'ALL-IN' : fmt(stackOf(u))}</div>
              {turn && deadline && secs > 0 && <TimeBar deadline={deadline} secs={p.away ? 4 : secs} />}
            </div>
            {/* fester Platz, sonst hüpft der Sitz, wenn die Blase kommt und geht */}
            <div className="h-[22px] shrink-0">{won > 0 ? <Tag cls="bg-gold text-night">+{fmt(won)}</Tag>
              : odds?.[u] !== undefined ? <Tag cls="bg-white text-navy">{Math.round(odds[u] * 100)} %</Tag>
              : act && !settled && !gone ? <Tag cls={act.startsWith('All') ? 'bg-loss text-white' : act === 'Fold' ? 'bg-black/70 text-white/70' : 'bg-white text-navy'}>{act}</Tag>
              : turn ? <Tag cls="bg-cyan text-night">überlegt …</Tag> : null}</div>
          </div>
        )
      })}

      {/* Dealer-Knopf */}
      {btn && <motion.div animate={{ left: `${btnAt(btn)[0]}%`, top: `${btnAt(btn)[1]}%` }} initial={false} transition={{ duration: 0.5 }} data-testid="dealer" aria-label="Dealer"
        className="absolute z-[9] -ml-3 -mt-3 w-6 h-6 rounded-full bg-white text-navy text-xs font-black grid place-items-center shadow-md border border-black/30">D</motion.div>}

      {/* Einsätze vor den Spielern */}
      <AnimatePresence>
        {st.order.filter((u) => st.p[u].bet > 0 && !settled).map((u) => {
          const [x, y] = betAt(u)
          return (
            <motion.div key={`${st.hand}-${st.street}-${u}`} className="absolute z-[11] flex items-center gap-1 rounded-full bg-black/55 pl-1.5 pr-2 h-6 -translate-x-1/2 -translate-y-1/2" style={{ left: `${x}%`, top: `${y}%` }}
              initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, x: (50 - x) * 3, y: (42 - y) * 4 }} transition={{ duration: 0.3 }}>
              <ChipStack n={st.p[u].bet} size={14} max={3} /><span className="font-mono text-xs font-black text-white">{fmt(st.p[u].bet)}</span>
            </motion.div>
          )
        })}
      </AnimatePresence>
      {/* Pott wandert zum Gewinner */}
      {settled && res && Object.keys(res.won).map((u) => {
        const [x, y] = spot(u)
        return <motion.div key={`${st.hand}-${u}`} className="absolute z-[13] left-1/2 pointer-events-none" style={{ top: '40%' }} initial={{ x: 0, y: 0, opacity: 1 }} animate={{ x: (x - 50) * 3.6, y: (y - 40) * 4.4, opacity: [1, 1, 0] }} transition={{ duration: 0.8 }}><ChipStack n={res.won[u]} size={22} /></motion.div>
      })}
    </div>
  )
}

const Tag = ({ cls, children }: { cls: string; children: React.ReactNode }) => (
  <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={`mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-black whitespace-nowrap shadow ${cls}`}>{children}</motion.div>
)

export function TimeBar({ deadline, secs }: { deadline: string; secs: number }) {
  const left = Math.max(0, (new Date(deadline).getTime() - Date.now()) / 1000)
  return <motion.span key={deadline} className="absolute left-0 bottom-0 h-1 w-full origin-left bg-cyan" initial={{ scaleX: Math.min(1, left / secs) }} animate={{ scaleX: 0 }} transition={{ duration: left, ease: 'linear' }} />
}
