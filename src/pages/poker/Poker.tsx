// ♠️ Poker am Tisch: Texas Hold'em. Regeln laufen auf dem Server (0028_poker.sql), hier wird gezeigt und gedrückt
import { useNavigate } from 'react-router-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Sheet, Toggle } from '../../components/ui'
import { fx } from '../../lib/fx'
import { catOf, coreCards, handName, score } from '../../games/poker/rules'
import type { GameProps } from '../match/types'
import { FlipCard, PCard, RankingSheet, fmt } from './parts'
import { STREETS, actionText, cfgOf, loadHelp, options, resultLines, saveHelp, useChances, useStage, type PState } from './logic'
import { RecapSheet } from './Recap'
import { Table, TimeBar } from './Table'

/** Alle Knöpfe unten gleich hoch */
const BTN = 'h-16 rounded-2xl font-black'

export function Poker({ m, players, me, priv, act, rpc, top }: GameProps) {
  const st = { ...(m.state as unknown as PState), turnOf: m.turn }
  const cfg = cfgOf(m), p = st.p[me], tour = cfg.format === 'tour'
  const { shown, settled } = useStage(st)
  const nav = useNavigate()
  // Ausgeschieden oder aufgestanden, die anderen spielen weiter: eigene Zahlen zeigen
  const [recap, setRecap] = useState(false)
  const gone = !!(p?.out || p?.left) && m.status === 'playing'
  useEffect(() => { setRecap(gone) }, [gone])
  const [busy, setBusy] = useState(false)
  const [raise, setRaise] = useState<number | null>(null)
  const [pre, setPre] = useState<{ k: 'cf' | 'call'; cur: number; hand: number } | null>(null)
  const [ranks, setRanks] = useState(false)
  const [log, setLog] = useState(false)
  const [help, setHelp] = useState(loadHelp)
  const [secs, setSecs] = useState<number | null>(null)
  const name = (id: string) => (id === me ? 'Du' : players.find((x) => x.user_id === id)?.profiles?.display_name ?? '?')

  const hand: number[] = priv.nr === st.hand && Array.isArray(priv.hand) ? priv.hand as number[] : p?.cards ?? []
  const inHand = !!p?.dealt && !p.folded, watching = !!(p?.out || p?.left)
  const myTurn = m.turn === me && st.phase === 'bet' && m.status === 'playing' && shown === st.board.length
  const o = p && st.phase === 'bet' ? options(st, cfg, me) : null
  const board = st.board.slice(0, shown)
  const mine = hand.length ? score([...hand, ...board]) : null
  const run = st.result?.run !== null && st.result?.run !== undefined && !settled
  const odds = useChances(st, shown, run)

  // Gewinnerblatt hervorheben
  const hot = useMemo(() => {
    const r = st.result
    if (!settled || !r?.showdown) return null
    const w = r.pots[0]?.w ?? [], out = new Set<number>()
    for (const u of w) { const c = st.p[u].cards; if (c) coreCards([...c, ...st.board]).forEach((x) => out.add(x)) }
    return out
  }, [st.nr, settled]) // eslint-disable-line react-hooks/exhaustive-deps
  const cheered = useRef(0)
  useEffect(() => {
    if (!settled || !st.result || cheered.current === st.hand) return
    if (st.phase !== 'show') { cheered.current = st.hand; return }
    cheered.current = st.hand
    const w = st.result.won[me] ?? 0
    if (w > 0) { if (w >= st.bb * 25) fx.kniffel(); else fx.score() } else fx.chips()
  }, [settled]) // eslint-disable-line react-hooks/exhaustive-deps

  // Frist um: nachfragen (jedes Handy am Tisch, der Server zählt nur einmal)
  useEffect(() => {
    if (!m.deadline || m.status !== 'playing') return
    const left = () => new Date(m.deadline!).getTime() - Date.now()
    const t = setTimeout(() => rpc('match_tick', { p_id: m.id }), Math.max(0, left()) + 250 + Math.random() * 400)
    const c = setInterval(() => setSecs(Math.max(0, Math.ceil(left() / 1000))), 500); setSecs(Math.ceil(left() / 1000))
    return () => { clearTimeout(t); clearInterval(c); setSecs(null) }
  }, [m.deadline, m.status, m.id, rpc])

  const go = async (type: string, amount?: number) => {
    if (busy) return
    setBusy(true); setRaise(null); setPre(null)
    await act('poker_act', { p_id: m.id, p_type: type, p_amount: amount ?? null, p_nr: st.nr })
    setBusy(false)
  }
  const call = async (fn: string) => { if (busy) return; setBusy(true); await act(fn, { p_id: m.id }); setBusy(false) }

  // Vorauswahl ausführen, sobald ich dran bin
  useEffect(() => {
    if (!pre) return
    if (pre.hand !== st.hand || (pre.k === 'call' && pre.cur !== st.cur)) { setPre(null); return }
    if (!myTurn || !o) return
    const t = setTimeout(() => go(pre.k === 'cf' ? (o.toCall > 0 ? 'fold' : 'check') : o.toCall > 0 ? 'call' : 'check'), 350)
    return () => clearTimeout(t)
  }, [pre, st.nr, myTurn]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!myTurn) setRaise(null) }, [myTurn])
  // Vorauswahl und echte Knöpfe liegen an derselben Stelle: kurz nach dem Wechsel noch nichts annehmen, sonst vertippt man sich
  const [fresh, setFresh] = useState(false)
  useLayoutEffect(() => {
    if (!myTurn) { setFresh(false); return }
    setFresh(true)
    const t = setTimeout(() => setFresh(false), 400)
    return () => clearTimeout(t)
  }, [myTurn])
  const dim = busy ? 'opacity-50' : ''

  const lines = settled && st.result && st.phase !== 'over' ? resultLines(st.result, name, me) : []
  const canRebuy = !!p && !watching && m.status === 'playing' && (tour ? st.phase === 'show' && p.stack === 0 && p.buys <= cfg.rebuys && st.level < cfg.rebuyLevels
    : p.stack < cfg.start && (st.phase === 'show' || !p.dealt))
  const cost = tour ? m.stake : m.stake ? cfg.start - (p?.stack ?? 0) : 0
  const nx = st.next, nextText = !nx ? '' : nx.hands !== undefined ? `${fmt(nx.sb)}/${fmt(nx.sb * 2)} in ${nx.hands} ${nx.hands === 1 ? 'Hand' : 'Händen'}`
    : `${fmt(nx.sb)}/${fmt(nx.sb * 2)} ${Date.now() > new Date(nx.at!).getTime() ? 'ab nächster Hand' : `um ${new Date(nx.at!).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`}`
  const step = Math.max(1, st.sb), r = raise !== null && o ? Math.min(o.maxTo, Math.max(o.minTo, raise)) : 0
  /** auf ganze Small Blinds runden, im erlaubten Bereich */
  const fit = (x: number) => (o ? Math.min(o.maxTo, Math.max(o.minTo, x >= o.maxTo ? o.maxTo : Math.round(x / step) * step)) : 0)
  const put = (x: number) => { if (o) setRaise(fit(x)) }
  const potTo = (f: number) => (o ? st.cur + Math.round((o.pot + o.toCall) * f) : 0)
  const seatNow = p && st.order.length ? st.order[st.btn] === me ? 'Dealer' : st.order[st.sbi] === me ? 'Small Blind' : st.order[st.bbi] === me ? 'Big Blind' : '' : ''
  const myStack = p ? (st.phase !== 'bet' && !settled && st.result ? p.stack - (st.result.won[me] ?? 0) : p.stack) : 0
  const wonMe = settled ? st.result?.won[me] ?? 0 : 0

  return (
    <div className="h-dvh max-w-md mx-auto flex flex-col overflow-hidden" data-testid="poker" data-phase={st.phase} data-turn={myTurn ? '1' : '0'} data-hand={st.hand} data-nr={st.nr}>
      {top}
      {/* Blinds + Helfer */}
      <div className="px-3 flex items-center gap-2">
        <div className="flex-1 min-w-0 leading-tight" data-testid="poker-blinds">
          <div className="font-black text-sm">Blinds {fmt(st.sb)}/{fmt(st.bb)}{cfg.ante ? ' + Ante' : ''} <span className="text-muted font-bold">· Hand {st.hand}{cfg.maxHands ? `/${cfg.maxHands}` : ''}</span></div>
          <div className="text-xs text-muted truncate">{nextText ? `Dann ${nextText}` : tour ? 'Blinds bleiben' : 'Cash Game'}</div>
        </div>
        <button type="button" onClick={() => setRanks(true)} data-testid="poker-ranks" className="h-12 px-3 rounded-2xl glass text-sm font-black">🏅 Blätter</button>
        <button type="button" onClick={() => setLog(true)} data-testid="poker-log" aria-label="Verlauf der Hand" className="h-12 w-12 rounded-2xl glass text-lg">📜</button>
      </div>

      <Table st={st} players={players} me={me} shown={shown} settled={settled} hot={hot} odds={odds} deadline={m.deadline} secs={cfg.secs} />

      {/* Ich */}
      <div className="relative px-3 flex items-end justify-between h-[112px] shrink-0 z-[14] -mt-3">
        <div className={`relative w-[106px] rounded-2xl px-2 py-1.5 border overflow-hidden ${myTurn ? 'bg-[#06335f] border-cyan' : wonMe ? 'bg-[#4a3300] border-gold' : 'bg-[#061427] border-white/20'}`} data-testid="poker-me">
          <div className="text-xs font-bold leading-tight truncate">{watching ? 'Zuschauer' : seatNow || 'Du'}</div>
          <div className="font-mono text-lg font-black text-gold leading-tight" data-testid="my-stack" data-stack={p?.stack ?? 0}>{myStack === 0 && p?.allin && !settled ? 'ALL-IN' : fmt(myStack)}</div>
          <div className="text-[11px] text-muted leading-tight">{wonMe ? <span className="text-gold font-black">+{fmt(wonMe)}</span> : `${fmt(Math.floor(myStack / Math.max(1, st.bb)))} Big Blinds`}</div>
          {myTurn && m.deadline && cfg.secs > 0 && <TimeBar deadline={m.deadline} secs={cfg.secs} />}
        </div>
        <div className="flex -space-x-5" data-testid="my-cards" data-cards={hand.join(',')}>
          {p?.dealt && hand.map((c, i) => (
            <motion.div key={`${st.hand}-${c}`} initial={{ y: -220, opacity: 0, rotate: 0 }} animate={{ y: p.folded ? 26 : 0, opacity: p.folded ? 0.45 : 1, rotate: i ? 6 : -6 }} transition={{ delay: 0.12 * i, type: 'spring', stiffness: 240, damping: 24 }}>
              <PCard c={c} w={72} glow={(settled && !!hot?.has(c)) || (help && inHand && !settled && board.length > 0 && mine !== null && catOf(mine) > 0 && coreCards([...hand, ...board]).includes(c))} />
            </motion.div>
          ))}
        </div>
        <div className="w-[106px] flex flex-col items-end gap-1 text-right">
          {odds?.[me] !== undefined ? <span className="rounded-full bg-white text-navy px-3 py-1 font-black" data-testid="my-odds">{Math.round(odds[me] * 100)} %</span>
            : help && inHand && mine !== null && <button type="button" onClick={() => setRanks(true)} data-testid="my-hand" className="rounded-2xl bg-black/50 px-2.5 py-1.5 min-h-12 text-xs font-bold leading-tight text-center">{handName(mine)}</button>}
        </div>
      </div>

      {/* Aktionen */}
      <div className="relative px-3 pt-2 pb-safe shrink-0 z-20">
        <AnimatePresence>
          {raise !== null && o && myTurn && (
            <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={{ duration: 0.16 }} data-testid="raise-panel"
              className="absolute inset-x-3 bottom-0 pb-safe z-30">
              <div className="rounded-3xl bg-[#062a55] border border-white/20 p-3 shadow-2xl flex flex-col gap-2.5">
                <div className="flex items-center">
                  <span className="flex-1 font-black">{st.cur ? 'Raise auf' : 'Bet'} <span className="font-mono text-gold text-2xl" data-testid="raise-to">{fmt(r)}</span>{r >= o.all && <span className="ml-2 text-loss">All-in</span>}</span>
                  <button type="button" onClick={() => setRaise(null)} aria-label="Zurück" data-testid="raise-close" className="w-12 h-12 -m-1 grid place-items-center text-xl font-black">✕</button>
                </div>
                <div className="flex gap-1.5">
                  {([['Min', o.minTo], ['½ Pott', potTo(0.5)], ['¾ Pott', potTo(0.75)], ['Pott', potTo(1)], [o.maxTo >= o.all ? 'All-in' : 'Max', o.maxTo]] as const).map(([l, v]) => (
                    <button key={l} type="button" onClick={() => { put(v); fx.tick() }} data-testid={`raise-${l}`} className={`flex-1 h-12 rounded-xl text-xs font-black ${r === fit(v) ? 'bg-gold text-night' : 'bg-white/12'}`}>{l}</button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => put(r - st.bb)} aria-label="Weniger" className="w-12 h-12 rounded-xl bg-white/12 text-2xl font-black">−</button>
                  <input type="range" min={o.minTo} max={o.maxTo} step={1} value={r} onChange={(e) => put(Number(e.target.value))} aria-label="Betrag" data-testid="raise-slider" className="flex-1 h-12 accent-[#ffc83d]" />
                  <button type="button" onClick={() => put(r + st.bb)} aria-label="Mehr" className="w-12 h-12 rounded-xl bg-white/12 text-2xl font-black">+</button>
                </div>
                <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => go(r >= o.all ? 'allin' : 'raise', r)} data-testid="raise-go" className="h-14 rounded-2xl btn-gold font-black text-lg">
                  {r >= o.all ? `All-in ${fmt(r)}` : `${st.cur ? 'Raise auf' : 'Bet'} ${fmt(r)}`}
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Immer gleich hoch: eine Textzeile (52) + eine Knopfreihe (64). Fold, Call, Raise haben feste Spalten, auch zum Vorauswählen */}
        <div className="h-[52px] overflow-hidden flex flex-col justify-center text-center" data-testid={st.phase === 'show' && m.status === 'playing' ? 'poker-result' : 'poker-status'}>
          {st.phase === 'show' && m.status === 'playing' ? (
            lines.length ? lines.slice(0, 3).map((l, i) => <div key={i} className="leading-tight truncate"><span className={`font-black ${l.mine ? 'text-gold' : ''} ${lines.length > 1 ? 'text-sm' : 'text-lg'}`}>{l.text}</span>{l.sub && <span className={`text-muted font-semibold ${lines.length > 1 ? 'text-xs ml-1.5' : 'block text-sm truncate'}`}>{l.sub}</span>}</div>)
              : <div className="font-black text-lg text-cyan">{run ? 'All-in! Karten auf den Tisch' : 'Showdown'}</div>
          ) : p?.away && !watching ? <div className="font-bold text-muted">Du bist gerade weg, der Tisch spielt ohne dich</div>
            : myTurn && o ? (
              <div className="flex items-center justify-center gap-3 font-black text-cyan">
                <span>{o.toCall > 0 ? `${fmt(o.toCall)} zum Mitgehen` : 'Du bist dran'}{secs !== null && cfg.secs > 0 && secs <= 10 ? <span className="text-loss"> · {secs}s</span> : null}</span>
                {m.deadline && cfg.secs > 0 && (p.time ?? 0) > 0 && <button type="button" onClick={() => call('poker_time')} data-testid="poker-time" className="h-12 px-3 rounded-xl bg-white/12 text-white text-sm">⏱ +30 s</button>}
              </div>
            ) : <div className="font-bold text-muted">{m.status !== 'playing' ? '' : watching ? (p?.out ? `Du bist ${p.place}. geworden und schaust zu` : 'Du bist aufgestanden') : p && !p.dealt ? 'Du setzt diese Hand aus' : p?.folded ? 'Karten weg, nächste Hand bist du dabei' : m.turn ? `${name(m.turn)} ist dran …` : ''}</div>}
        </div>
        <div className="h-16 mt-2" data-testid="poker-buttons">
          {p?.away && !watching ? (
            <button type="button" onClick={() => call('poker_back')} data-testid="poker-back" className={`w-full ${BTN} btn-primary text-lg`}>Ich bin wieder da 👋</button>
          ) : st.phase === 'show' && m.status === 'playing' ? (settled && (canRebuy && p.stack === 0 ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => call('poker_rebuy')} data-testid="poker-rebuy" className={`flex-1 ${BTN} btn-gold`}>Nachkaufen{cost ? ` · ${fmt(cost)} Coins` : ''}</button>
              <button type="button" onClick={() => call('poker_next')} className={`px-4 ${BTN} bg-white/12`}>{tour ? 'Raus' : 'Aussetzen'}{secs ? ` (${secs})` : ''}</button>
            </div>
          ) : (
            <div className="flex gap-2">
              {p?.dealt && !p.cards && hand.length > 0 && <button type="button" onClick={() => call('poker_show')} data-testid="poker-show" className={`flex-1 ${BTN} bg-white/12`}>Karten zeigen</button>}
              {canRebuy && !tour && <button type="button" onClick={() => call('poker_rebuy')} data-testid="poker-topup" className={`flex-1 ${BTN} bg-white/12 text-sm leading-tight`}>Auffüllen{cost ? <span className="block text-xs text-gold">{fmt(cost)} Coins</span> : null}</button>}
              {!watching && <motion.button whileTap={{ scale: 0.97 }} onClick={() => call('poker_next')} disabled={busy || p?.ready} data-testid="poker-next" className={`flex-1 ${BTN} btn-primary disabled:opacity-60`}>{p?.ready ? 'Warte …' : 'Weiter'}{secs ? ` (${secs})` : ''}</motion.button>}
            </div>
          ))) : myTurn && o ? (
            <div className="grid grid-cols-3 gap-2">
              <motion.button whileTap={{ scale: 0.95 }} disabled={busy || fresh} onClick={() => go('fold')} data-testid="poker-fold" className={`${BTN} bg-loss/85 text-white text-lg ${dim}`}>Fold</motion.button>
              {o.toCall > 0
                ? <motion.button whileTap={{ scale: 0.95 }} disabled={busy || fresh} onClick={() => go('call')} data-testid="poker-call" className={`${BTN} btn-primary text-lg leading-tight ${dim}`}>{o.callAllin ? 'All-in' : 'Call'}<span className="block font-mono text-sm">{fmt(o.toCall)}</span></motion.button>
                : <motion.button whileTap={{ scale: 0.95 }} disabled={busy || fresh} onClick={() => go('check')} data-testid="poker-check" className={`${BTN} btn-primary text-lg ${dim}`}>Check</motion.button>}
              <motion.button whileTap={{ scale: 0.95 }} disabled={busy || !o.canRaise} onClick={() => { fx.tick(); setRaise(o.minTo) }} data-testid="poker-raise" className={`${BTN} btn-gold text-lg disabled:opacity-30`}>{st.cur ? 'Raise' : 'Bet'}</motion.button>
            </div>
          ) : inHand && !p.allin && st.phase === 'bet' && m.turn !== me && o ? (
            <div className="grid grid-cols-3 gap-2">
              {([['cf', o.toCall > 0 ? 'Fold' : 'Check / Fold'], ['call', o.toCall > 0 ? `Call ${fmt(o.toCall)}` : 'Check']] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setPre(pre?.k === k ? null : { k, cur: st.cur, hand: st.hand })} aria-pressed={pre?.k === k} data-testid={`pre-${k}`}
                  className={`h-16 rounded-2xl border-2 font-bold text-sm leading-tight ${pre?.k === k ? 'border-cyan bg-cyan/15' : 'border-white/12 bg-white/5 text-muted'}`}>{pre?.k === k ? '✓ ' : ''}{l}<span className="block text-[11px] font-semibold">automatisch</span></button>
              ))}
              <div aria-hidden className={`${BTN} grid place-items-center border-2 border-white/12 bg-white/5 text-sm text-muted opacity-40`}>{st.cur ? 'Raise' : 'Bet'}</div>
            </div>
          ) : canRebuy && !tour && !p?.dealt ? <button type="button" onClick={() => call('poker_rebuy')} data-testid="poker-topup" className={`w-full ${BTN} btn-gold`}>Nachkaufen{cost ? ` · ${fmt(cost)} Coins` : ''}</button> : null}
        </div>
      </div>

      <RecapSheet id={m.id} open={recap} title={tour ? `${p?.place ?? ''}. Platz` : 'Aufgestanden'} onClose={() => setRecap(false)} onHome={() => nav('/casino/poker')} />
      <RankingSheet open={ranks} onClose={() => setRanks(false)} mine={inHand && mine !== null ? catOf(mine) : null} />
      <Sheet open={log} onClose={() => setLog(false)} title="📜 Verlauf">
        <div className="flex flex-col gap-4 pb-3" data-testid="poker-log-sheet">
          {st.phase === 'bet' && <LogList title={`Hand ${st.hand} (läuft)`} log={st.log} name={name} />}
          {st.prev && (st.phase === 'bet' || settled) && (
            <div>
              <LogList title={`Hand ${st.prev.hand}`} log={st.prev.log} name={name} />
              <div className="flex gap-1 mt-2">{st.prev.board.map((c) => <FlipCard key={c} c={c} w={40} still />)}</div>
              {Object.entries(st.prev.cards ?? {}).map(([u, c]) => (
                <div key={u} className="flex items-center gap-2 mt-2"><div className="flex gap-0.5">{c.map((x) => <PCard key={x} c={x} w={30} />)}</div><b className="text-sm">{name(u)}</b><span className="text-xs text-muted">{st.prev!.board.length === 5 ? handName(score([...c, ...st.prev!.board])) : ''}</span></div>
              ))}
              {resultLines(st.prev.result, name, me).map((l, i) => <div key={i} className="mt-2 text-sm"><b className={l.mine ? 'text-gold' : ''}>{l.text}</b> <span className="text-muted">{l.sub}</span></div>)}
            </div>
          )}
          <div className="glass rounded-2xl px-4"><Toggle on={help} onChange={(v) => { setHelp(v); saveHelp(v) }} label="Blatt-Hilfe" hint="Zeigt neben deinen Karten, was du gerade hast" /></div>
        </div>
      </Sheet>
    </div>
  )
}

function LogList({ title, log, name }: { title: string; log: PState['log']; name: (id: string) => string }) {
  return (
    <div>
      <div className="font-black mb-1">{title}</div>
      {[0, 1, 2, 3].filter((s) => log.some((l) => l[3] === s)).map((s) => (
        <div key={s} className="mb-1.5"><div className="text-xs font-black text-cyan">{STREETS[s]}</div>
          {log.filter((l) => l[3] === s).map((l, i) => <div key={i} className="text-sm flex justify-between"><span>{name(l[0])}</span><span className="font-mono text-muted">{actionText(l[1], l[2])}</span></div>)}</div>
      ))}
      {!log.length && <div className="text-sm text-muted">Noch keine Aktion.</div>}
    </div>
  )
}
