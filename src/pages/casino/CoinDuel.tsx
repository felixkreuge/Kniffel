import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { supabase } from '../../lib/supabase'
import { Die } from '../../components/Die'
import { CoinIcon } from '../../components/Coins'
import { BigButton, CasinoPage, sleep, useCasinoApi } from './common'
import { DICE_PRESETS } from '../../lib/cosmetics'
import { fx } from '../../lib/fx'
import type { Profile } from '../../lib/types'

interface Duel { id: string; challenger: string; opponent: string; amount: number; status: string; rounds: { c: number[]; o: number[] }[] | null; winner: string | null; created_at: string }
const AMOUNTS = [50, 100, 250, 500, 1000, 2500]
const RED = { preset: 'ruby', ...DICE_PRESETS.ruby.style }
const BLUE = { preset: 'hertha', ...DICE_PRESETS.hertha.style }

export function CoinDuel() {
  const { coins, call, setCoins, me } = useCasinoApi()
  const [duels, setDuels] = useState<Duel[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Profile[]>([])
  const [opp, setOpp] = useState<Profile | null>(null)
  const [amount, setAmount] = useState(100)
  const [show, setShow] = useState<Duel | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('coin_duels').select('*').order('created_at', { ascending: false }).limit(30)
    const ds = (data as Duel[]) ?? []
    setDuels(ds)
    const ids = [...new Set(ds.flatMap((d) => [d.challenger, d.opponent]))]
    if (ids.length) {
      const { data: ps } = await supabase.from('profiles').select('id, display_name').in('id', ids)
      setNames(Object.fromEntries(((ps as { id: string; display_name: string }[]) ?? []).map((p) => [p.id, p.display_name])))
    }
  }, [])

  useEffect(() => {
    load()
    const ch = supabase.channel(`duels-${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coin_duels' }, (p) => {
        const d = p.new as Duel
        if (p.eventType === 'INSERT' && d.opponent === me.id) fx.turn()
        if (p.eventType === 'UPDATE' && d.status === 'done' && d.challenger === me.id) setShow(d)
        load()
      }).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, me.id])

  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('profiles').select('*').ilike('username', `%${q.trim().toLowerCase()}%`).eq('is_bot', false).neq('id', me.id).limit(6)
      setFound((data as Profile[]) ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [q, me.id])

  const challenge = async () => {
    const r = await call<string>('duel_challenge', { p_opponent: opp!.id, p_amount: amount })
    if (r) { setCoins(coins - amount); setOpp(null); setQ(''); load(); fx.score() }
  }
  const answer = async (d: Duel, accept: boolean) => {
    const r = await call<Duel>('duel_answer', { p_id: d.id, p_accept: accept })
    if (!r) return
    await load()
    if (r.status === 'done') setShow(r)
    const { data } = await supabase.from('profiles').select('coins').eq('id', me.id).single()
    if (data) setTimeout(() => setCoins((data as { coins: number }).coins), r.status === 'done' ? 3500 : 0)
  }

  const incoming = duels.filter((d) => d.status === 'pending' && d.opponent === me.id)
  const outgoing = duels.filter((d) => d.status === 'pending' && d.challenger === me.id)
  const done = duels.filter((d) => d.status === 'done').slice(0, 10)
  const name = (id: string) => (id === me.id ? 'Du' : names[id] ?? '…')

  return (
    <CasinoPage title="Coin-Duell">
      <p className="text-sm text-muted">Fordere einen Kumpel um Coins heraus. Beide würfeln 3 Würfel – die höhere Summe kassiert den ganzen Pott. Keine Bank, kein Abzug.</p>

      {incoming.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="duel-incoming">
          <div className="font-black">⚔️ Herausforderungen an dich</div>
          {incoming.map((d) => (
            <div key={d.id} className="glass rounded-2xl p-3 ring-2 ring-gold">
              <div className="font-bold">{name(d.challenger)} will um <span className="text-gold">{d.amount.toLocaleString('de-DE')}</span> Coins würfeln</div>
              <div className="flex gap-2 mt-2">
                <button onClick={() => answer(d, true)} disabled={coins < d.amount} data-testid="duel-accept" className="flex-1 h-11 rounded-xl btn-gold font-black disabled:opacity-40">Annehmen 🎲</button>
                <button onClick={() => answer(d, false)} className="h-11 px-4 rounded-xl bg-white/10 font-bold">Ablehnen</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="glass rounded-3xl p-4 flex flex-col gap-3">
        <div className="font-black text-lg">Neues Duell</div>
        {opp ? (
          <div className="flex items-center gap-2 rounded-xl bg-white/10 p-2">
            <span className="w-8 h-8 rounded-full bg-hertha grid place-items-center font-black">{opp.display_name[0]}</span>
            <span className="flex-1 font-bold">{opp.display_name}</span>
            <button onClick={() => setOpp(null)} className="text-muted px-2">✕</button>
          </div>
        ) : (
          <>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Gegner suchen…" data-testid="duel-search" autoCapitalize="none"
              className="h-11 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
            {found.map((f) => (
              <button key={f.id} onClick={() => setOpp(f)} data-testid={`duel-pick-${f.display_name}`} className="text-left rounded-xl bg-white/5 px-3 py-2 font-bold">{f.display_name}</button>
            ))}
          </>
        )}
        <div className="grid grid-cols-3 gap-1.5">
          {AMOUNTS.map((a) => (
            <button key={a} type="button" disabled={a > coins} onClick={() => setAmount(a)}
              className={`h-10 rounded-xl font-black text-sm disabled:opacity-30 ${amount === a ? 'bg-gold text-night' : 'bg-white/10'}`}>{a.toLocaleString('de-DE')}</button>
          ))}
        </div>
        <BigButton onClick={challenge} disabled={!opp || amount > coins} testid="duel-send">⚔️ Herausfordern · {amount.toLocaleString('de-DE')}</BigButton>
      </section>

      {outgoing.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="font-black">⏳ Wartet auf Antwort</div>
          {outgoing.map((d) => (
            <div key={d.id} className="glass rounded-2xl p-3 flex items-center gap-2" data-testid="duel-outgoing">
              <span className="flex-1 text-sm"><b>{name(d.opponent)}</b> · {d.amount.toLocaleString('de-DE')} Coins</span>
              <button onClick={() => answer(d, false)} className="h-9 px-3 rounded-xl bg-white/10 text-sm font-bold">Zurückziehen</button>
            </div>
          ))}
        </section>
      )}

      {done.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="font-black">Letzte Duelle</div>
          {done.map((d) => {
            const won = d.winner === me.id
            return (
              <button key={d.id} onClick={() => setShow(d)} className="glass rounded-2xl p-3 flex items-center gap-2 text-left">
                <span className={`text-[11px] font-black rounded-full px-2 py-0.5 ${won ? 'bg-win/20 text-win' : 'bg-loss/20 text-loss'}`}>{won ? 'SIEG' : 'NIEDERL.'}</span>
                <span className="flex-1 text-sm truncate">{name(d.challenger)} vs {name(d.opponent)}</span>
                <span className={`font-mono font-black ${won ? 'text-win' : 'text-loss'}`}>{won ? '+' : '−'}{d.amount.toLocaleString('de-DE')}</span>
              </button>
            )
          })}
        </section>
      )}

      <AnimatePresence>{show && <DuelShow d={show} name={name} me={me.id} onClose={() => setShow(null)} />}</AnimatePresence>
    </CasinoPage>
  )
}

function DuelShow({ d, name, me, onClose }: { d: Duel; name: (id: string) => string; me: string; onClose: () => void }) {
  const [step, setStep] = useState(0)
  const [k, setK] = useState(0)
  const rounds = d.rounds ?? []
  useEffect(() => {
    let alive = true
    ;(async () => {
      for (let i = 0; i < rounds.length && alive; i++) { setStep(i); setK((x) => x + 1); fx.roll(); await sleep(1300) }
      if (!alive) return
      setStep(rounds.length)
      if (d.winner === me) fx.win(); else fx.zero()
    })()
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const r = rounds[Math.min(step, rounds.length - 1)]
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
  const finished = step >= rounds.length
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-night/90 backdrop-blur-md grid place-items-center px-6" onClick={finished ? onClose : undefined} data-testid="duel-show">
      <div className="w-full max-w-sm glass rounded-[28px] p-5 text-center">
        <div className="font-black text-lg mb-3">⚔️ {d.amount.toLocaleString('de-DE')} Coins</div>
        {[{ id: d.challenger, dice: r?.c ?? [1, 1, 1], st: RED }, { id: d.opponent, dice: r?.o ?? [1, 1, 1], st: BLUE }].map((p) => (
          <div key={p.id} className={`rounded-2xl p-3 mb-2 ${finished && d.winner === p.id ? 'bg-gold/20 ring-2 ring-gold' : 'bg-white/5'}`}>
            <div className="font-bold mb-2">{name(p.id)} · <span className="font-mono">{sum(p.dice)}</span></div>
            <div className="flex justify-center gap-3">{p.dice.map((v, i) => <Die key={i} value={v} style={p.st} size={52} rollKey={k} />)}</div>
          </div>
        ))}
        {rounds.length > 1 && !finished && <div className="text-xs text-muted">Gleichstand – nochmal!</div>}
        {finished && (
          <motion.div initial={{ scale: 0.5 }} animate={{ scale: 1 }} className={`text-3xl font-black mt-2 ${d.winner === me ? 'text-gold' : 'text-loss'}`}>
            {d.winner === me ? `GEWONNEN! +${d.amount.toLocaleString('de-DE')}` : 'Verloren 😤'}
            <div className="text-xs text-muted font-bold mt-2 flex items-center justify-center gap-1"><CoinIcon size={14} /> Tippen zum Schließen</div>
          </motion.div>
        )}
      </div>
    </motion.div>
  )
}
