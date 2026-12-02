import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { supabase } from '../../lib/supabase'
import { BigButton, CasinoPage, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

interface Race { id: number; starts_at: string; status: string; weights: number[]; odds: number[]; finish: number[] | null }
interface Bet { bear: number; amount: number; name: string; mine: boolean; payout?: number }
interface State { race: Race; serverNow: string; bets: Bet[]; last: (Race & { bets: Bet[] }) | null }

export const BEARS = [
  { name: 'Bruno', c: '#ff4d6d' }, { name: 'Knut', c: '#3fd0ff' }, { name: 'Ursel', c: '#ffc83d' },
  { name: 'Brummi', c: '#39ff88' }, { name: 'Paule', c: '#c77dff' }, { name: 'Tatze', c: '#ff8a00' },
]
const AMOUNTS = [10, 50, 100, 250, 500]

export function BearRace() {
  const { coins, call, setCoins, holdCoins, me } = useCasinoApi()
  const [s, setS] = useState<State | null>(null)
  const [left, setLeft] = useState(0)
  const [bear, setBear] = useState(0)
  const [amount, setAmount] = useState(50)
  const [racing, setRacing] = useState<(Race & { bets: Bet[] }) | null>(null)
  const [done, setDone] = useState(false)
  const offset = useRef(0)
  const shownRace = useRef<number | null>(null)

  const load = useCallback(async () => {
    const r = await call<State>('race_current', {})
    if (!r) return
    offset.current = new Date(r.serverNow).getTime() - Date.now()
    setS(r)
    // Neu abgeschlossenes Rennen? → animieren
    if (r.last && shownRace.current !== null && r.last.id === shownRace.current && r.race.id !== shownRace.current) {
      setRacing(r.last); setDone(false); fx.shake()
      holdCoins(true)
      setTimeout(() => {
        setDone(true)
        const mine = r.last!.bets.filter((b) => b.mine)
        if (mine.some((b) => (b.payout ?? 0) > 0)) fx.win(); else if (mine.length) fx.zero()
        holdCoins(false)
        supabase.from('profiles').select('coins').eq('id', me.id).single().then(({ data }) => { if (data) setCoins((data as { coins: number }).coins) })
      }, 8200)
    }
    shownRace.current = r.race.id
  }, [call, holdCoins, me.id, setCoins])

  useEffect(() => {
    load()
    const ch = supabase.channel('bears')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bear_bets' }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  useEffect(() => {
    const t = setInterval(() => {
      if (!s) return
      const ms = new Date(s.race.starts_at).getTime() - (Date.now() + offset.current)
      setLeft(Math.max(0, Math.ceil(ms / 1000)))
      if (ms < -300 && !racing) load()
    }, 250)
    return () => clearInterval(t)
  }, [s, racing, load])

  const place = async () => {
    const r = await call<{ coins: number }>('race_bet', { p_race: s!.race.id, p_bear: bear, p_amount: amount })
    if (r) { setCoins(r.coins); fx.score(); load() }
  }

  const race = s?.race
  return (
    <CasinoPage title="Bärenrennen">
      {/* Rennbahn */}
      <div className="relative rounded-[24px] overflow-hidden bg-gradient-to-b from-[#1f6b2c] to-[#0f3d18] border-4 border-white/20 p-2" data-testid="track">
        <div className="absolute right-6 top-0 bottom-0 w-2 bg-[repeating-linear-gradient(0deg,#fff_0_8px,#000_8px_16px)] opacity-80" />
        {BEARS.map((b, i) => {
          const pos = racing?.finish?.indexOf(i) ?? -1
          const dur = 6.5 + pos * 0.35
          return (
            <div key={i} className="relative h-10 border-b border-white/10 last:border-0">
              <span className="absolute left-0 top-1/2 -translate-y-1/2 text-[10px] font-black text-white/50 w-4">{i + 1}</span>
              <motion.div
                key={racing ? `r${racing.id}` : 'idle'}
                className="absolute top-1/2 -translate-y-1/2 flex items-center"
                initial={{ left: '6%' }}
                animate={racing ? { left: ['6%', `${30 + ((i * 17) % 20)}%`, `${55 - ((i * 13) % 15)}%`, `${84 - pos * 2.5}%`] } : { left: '6%' }}
                transition={racing ? { duration: dur, times: [0, 0.35, 0.7, 1], ease: 'easeInOut' } : { duration: 0.3 }}>
                <motion.span animate={racing && !done ? { y: [0, -3, 0] } : {}} transition={{ repeat: Infinity, duration: 0.3 }} className="text-2xl">🐻</motion.span>
                <span className="ml-0.5 w-3 h-3 rounded-full border border-white" style={{ background: b.c }} />
                {done && pos >= 0 && pos < 3 && <span className="ml-1 text-sm font-black">{['🥇', '🥈', '🥉'][pos]}</span>}
              </motion.div>
            </div>
          )
        })}
      </div>

      <div className="text-center h-10 grid place-items-center" data-testid="race-status">
        {racing && !done ? <span className="font-black text-xl text-gold">🏁 Rennen läuft …</span>
          : racing && done ? (
            <span className="font-black text-lg">Sieger: <span style={{ color: BEARS[racing.finish![0]].c }}>{BEARS[racing.finish![0]].name}</span>
              {racing.bets.filter((b) => b.mine).length > 0 && <span className="ml-2 text-gold">{(() => { const w = racing.bets.filter((b) => b.mine).reduce((a, b) => a + (b.payout ?? 0) - b.amount, 0); return w >= 0 ? `+${w}` : `${w}` })()}</span>}
            </span>
          ) : race ? <span className="font-black text-lg">Start in <span className="font-mono text-gold" data-testid="race-countdown">{left}s</span></span> : null}
      </div>

      {race && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {BEARS.map((b, i) => {
              const pot = s!.bets.filter((x) => x.bear === i).reduce((a, x) => a + x.amount, 0)
              return (
                <button key={i} type="button" onClick={() => { setBear(i); fx.hold() }} data-testid={`bear-${i}`}
                  className={`rounded-2xl p-2 text-left border-2 ${bear === i ? 'border-gold bg-gold/10' : 'border-white/10 bg-white/5'}`}>
                  <div className="flex items-center gap-1"><span className="w-3 h-3 rounded-full" style={{ background: b.c }} /><span className="font-black text-sm">{b.name}</span></div>
                  <div className="font-mono font-black text-gold">{String(race.odds[i]).replace('.', ',')}×</div>
                  <div className="text-[10px] text-muted">{pot ? `${pot} gesetzt` : '–'}</div>
                </button>
              )
            })}
          </div>
          <div className="flex gap-1.5">
            {AMOUNTS.map((a) => (
              <button key={a} type="button" disabled={a > coins} onClick={() => setAmount(a)} className={`flex-1 h-10 rounded-xl font-black text-sm disabled:opacity-30 ${amount === a ? 'bg-gold text-night' : 'bg-white/10'}`}>{a}</button>
            ))}
          </div>
          <BigButton onClick={place} disabled={left < 3 || amount > coins} testid="race-bet">
            {left < 3 ? 'Wetten geschlossen' : `${amount} auf ${BEARS[bear].name} · ${String(race.odds[bear]).replace('.', ',')}×`}
          </BigButton>
          {s!.bets.length > 0 && (
            <div className="glass rounded-2xl p-3" data-testid="race-bets">
              <div className="text-xs font-black text-muted mb-1">WETTEN FÜR DIESES RENNEN</div>
              {s!.bets.map((b, i) => (
                <div key={i} className="text-sm flex justify-between"><span>{b.mine ? 'Du' : b.name}</span><span><b>{b.amount}</b> auf <span style={{ color: BEARS[b.bear].c }}>{BEARS[b.bear].name}</span></span></div>
              ))}
            </div>
          )}
        </>
      )}
      <p className="text-[11px] text-muted text-center">Alle sehen dasselbe Rennen – alle 45 Sekunden startet ein neues. Außenseiter zahlen mehr.</p>
    </CasinoPage>
  )
}
