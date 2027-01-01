import { useCallback, useEffect, useRef, useState, type PointerEvent as PE } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { BetPicker, CoinPill } from '../../components/Coins'
import { BigButton, fmtX, useCasinoApi } from './common'
import { supabase, errText } from '../../lib/supabase'
import { gearOf } from '../../lib/cosmetics'
import { fx } from '../../lib/fx'
import { fmt } from '../../lib/levels'
import { Engine, type Aim, type View } from './elfmeter/engine'
import { KINDS, MIN_LEN, RULES, factor, nextMult, payout, swipe, type Kind, type Pt, type Result } from './elfmeter/rules'

interface Round { id: string; bet: number; goals: number; shots: number; mult: number; worth: number; status: 'open' | 'lost' | 'cashed'; last?: { kind: Kind; result: Result; seed: number }; payout?: number | null; coins?: number }
interface Records { best: number; top: { name: string; goals: number } | null }
const TEXT: Record<Result, string> = { goal: 'TOOOR!', save: 'GEHALTEN!', post: 'PFOSTEN!', over: 'DRÜBER!', wide: 'VORBEI!' }
const VIEW = 'kniffel-elfmeter-kamera'
const saved = (): View => { try { return localStorage.getItem(VIEW) === 'augen' ? 'augen' : 'hinten' } catch { return 'hinten' } }

export default function Elfmeter() {
  const nav = useNavigate()
  const { coins, call, setCoins, holdCoins, toast, me } = useCasinoApi()
  const cv = useRef<HTMLDivElement>(null), eng = useRef<Engine | null>(null), line = useRef<SVGPolylineElement>(null), ring = useRef<HTMLDivElement>(null)
  const [load, setLoad] = useState(0), [fail, setFail] = useState(''), [view, setView] = useState<View>(saved)
  const [bet, setBet] = useState(20), [round, setRound] = useState<Round | null>(null), [rec, setRec] = useState<Records | null>(null)
  const [flying, setFlying] = useState(false), [busy, setBusy] = useState(false), [replay, setReplay] = useState(false), [party, setParty] = useState(false)
  const [lock, setLock] = useState<Kind | null>(null), [live, setLive] = useState<Kind | null>(null)
  const [msg, setMsg] = useState<{ id: number; r: Result; kmh: number; win?: number } | null>(null)
  const pts = useRef<Pt[]>([]), next = useRef<Round | null>(null), flyingRef = useRef(false), gone = useRef(false), finger = useRef(-1)
  const open = round?.status === 'open', ready = load >= 1
  const fly = (on: boolean) => { flyingRef.current = on; setFlying(on) }

  // ── Szene ──
  useEffect(() => {
    gone.current = false; let alive = true
    let e: Engine
    const host = cv.current!, c = document.createElement('canvas'); c.className = 'block w-full h-full'; host.appendChild(c) // jede Szene braucht eine frische Leinwand
    try { e = new Engine(c) } catch { c.remove(); setFail('Dein Browser kann hier kein 3D anzeigen.'); return }
    eng.current = e; if (import.meta.env.DEV) (window as unknown as { elf: Engine }).elf = e // für Bildprüfungen am Rechner
    e.setView(saved())
    e.load((p) => { if (alive) setLoad(Math.min(.95, p)) }).then(() => {
      if (!alive) return
      e.setKit(gearOf(me.gear, 'trikot'), me.display_name); e.setBall(gearOf(me.gear, 'ball')); setLoad(1)
    }).catch((x) => { if (import.meta.env.DEV) console.error('Elfmeter', x); if (alive) setFail('Stadion konnte nicht geladen werden. Prüf kurz dein Netz.') })
    const ro = new ResizeObserver(() => e.resize()); ro.observe(cv.current!)
    return () => { alive = false; gone.current = true; ro.disconnect(); e.dispose(); c.remove(); eng.current = null; holdCoins(false) }
    // Trikot und Ball ändern sich hier nicht, dafür geht man in den Shop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const sync = useCallback(async () => {
    const d = await call<Records & { round: Round | null }>('penalty_open', {}); if (!d || gone.current) return
    setRec({ best: d.best, top: d.top }); if (d.round) { setRound(d.round); setBet(d.round.bet) }
  }, [call])
  useEffect(() => { sync() }, [sync])

  useEffect(() => {
    const e = eng.current; if (!e) return
    e.hooks = {
      onHit: (r, kmh) => {
        const n = next.current; if (!n) return
        setRound(n); holdCoins(false); if (n.status !== 'open') setCoins(n.coins)
        setMsg({ id: Date.now(), r, kmh, win: n.status === 'cashed' ? n.payout ?? 0 : undefined })
        setRec((x) => x && { best: Math.max(x.best, n.goals), top: n.goals > (x.top?.goals ?? 0) ? { name: me.display_name, goals: n.goals } : x.top })
        fly(false) // ab jetzt darf man aussteigen oder gleich wieder schießen
        if (n.status === 'cashed') setTimeout(() => celebrate(n.payout ?? 0), 1100)
      },
      onReplay: setReplay,
      onReady: () => setMsg(null),
    }
  })
  const celebrate = (win: number) => { if (!eng.current) return; setParty(true); setReplay(false); setMsg({ id: Date.now(), r: 'goal', kmh: 0, win }); eng.current.celebrate(gearOf(me.gear, 'jubel')); fx.win() }

  const start = async () => {
    if (busy) return
    setBusy(true); eng.current?.arena.start()
    const r = await call<Round>('penalty_start', { p_bet: bet }); setBusy(false); if (!r || gone.current) return
    setParty(false); setMsg(null); setReplay(false); eng.current?.idle(); next.current = null; setRound(r); setCoins(r.coins); eng.current?.arena.whistle()
  }
  const cashout = async () => {
    if (busy || flyingRef.current || !round) return
    setBusy(true); const r = await call<Round>('penalty_cashout', { p_id: round.id }); setBusy(false)
    if (!r) { sync(); return }
    setRound(r); setCoins(r.coins); celebrate(r.payout ?? 0)
  }
  const shoot = async (kind: Kind, aim: Aim, bend: number) => {
    const e = eng.current; if (!e || !round || !open || flyingRef.current || busy) return
    fly(true); holdCoins(true); setMsg(null); setReplay(false); e.shoot(kind, aim, bend, round.goals)
    // Netzaussetzer: derselbe Schuss noch mal, der Server würfelt dafür nicht neu
    for (let i = 0; i < 4; i++) {
      const { data, error } = await supabase.rpc('penalty_shoot', { p_id: round.id, p_kind: kind, p_shot: round.shots + 1 })
      if (gone.current) return
      if (!error) { const r = data as Round; next.current = r; e.result(r.last!.result, Number(r.last!.seed)); return }
      if (error.code || i === 3) { toast(errText(error), 'error'); break }
      await new Promise((ok) => setTimeout(ok, 500 * (i + 1)))
    }
    e.cancel(); holdCoins(false); fly(false); setRound(null); sync()
  }

  // ── Wischen ──
  const can = ready && open && !flying && !busy
  const rel = (ev: PE) => { const b = cv.current!.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top, w: b.width, h: b.height } }
  const down = (ev: PE) => {
    if (replay) { eng.current?.skip(); setReplay(false); setMsg(null) }
    if (!can || finger.current >= 0) return
    finger.current = ev.pointerId; ev.currentTarget.setPointerCapture(ev.pointerId); const p = rel(ev); pts.current = [{ x: p.x, y: p.y, t: ev.timeStamp }]; if (msg) { eng.current?.idle(); setMsg(null) }
  }
  const draw = (p: { w: number; h: number } | null, kind?: Kind) => {
    const a = pts.current, l = line.current, r = ring.current
    if (!p || a.length < 2) { l?.setAttribute('points', ''); if (r) r.style.opacity = '0'; return }
    l?.setAttribute('points', a.map((q) => `${q.x},${q.y}`).join(' ')); l?.setAttribute('stroke', KINDS[kind ?? 0].hex)
    const q = a[a.length - 1]; if (r) { r.style.opacity = '1'; r.style.transform = `translate(${q.x - 22}px,${q.y - 22}px)`; r.style.borderColor = KINDS[kind ?? 0].hex }
  }
  const move = (ev: PE) => {
    if (ev.pointerId !== finger.current) return
    const p = rel(ev); pts.current.push({ x: p.x, y: p.y, t: ev.timeStamp }); const s = swipe(pts.current, p.h), k = lock ?? s.kind; draw(p, k); if (s.len > .04) setLive(k)
  }
  const up = (ev: PE) => {
    if (ev.pointerId !== finger.current) return
    finger.current = -1; const p = rel(ev), a = pts.current; if (ev.type === 'pointerup') a.push({ x: p.x, y: p.y, t: ev.timeStamp }); const s = swipe(a, p.h), dy = a[0].y - a[a.length - 1].y; draw(null); setLive(null); pts.current = []
    if (ev.type !== 'pointerup' || s.len < MIN_LEN || dy < p.h * .06) return
    const e = eng.current!; if (!e.ready) e.idle()
    // Kurzer Wischer: in derselben Richtung bis ins Tor verlängern
    let x = p.x / p.w, y = p.y / p.h; const b = e.ballAt(), low = e.goalY(.7)
    if (y > low && y < b.y - .02) { x = b.x + (x - b.x) * (b.y - low) / (b.y - y); y = low }
    shoot(lock ?? s.kind, e.aimAt(x, y), s.bend)
  }
  const flip = () => { const v: View = view === 'hinten' ? 'augen' : 'hinten'; setView(v); eng.current?.setView(v); try { localStorage.setItem(VIEW, v) } catch { /* egal */ } fx.tick() }

  const goals = round && (open || msg || party) ? round.goals : 0
  return (
    <div className="fixed inset-0 max-w-md mx-auto overflow-hidden bg-night select-none" data-testid="elfmeter" data-ready={ready} data-flying={flying}>
      <div ref={cv} className="absolute inset-0 touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="elf-feld" />
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(120% 75% at 50% 45%, transparent 60%, rgba(0,8,24,.55)), linear-gradient(rgba(0,10,28,.65), transparent 17%, transparent 68%, rgba(0,10,28,.8))' }} />
      <svg className="absolute inset-0 w-full h-full pointer-events-none"><polyline ref={line} fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" opacity=".85" /></svg>
      <div ref={ring} className="absolute left-0 top-0 w-11 h-11 rounded-full border-4 opacity-0 pointer-events-none" />

      {/* Kopf */}
      <div className="absolute inset-x-0 top-0 pt-safe pointer-events-none">
        <div className="px-3 pt-1 flex items-center gap-2 [&>*]:pointer-events-auto">
          <button type="button" aria-label="Zurück" onClick={() => nav('/casino')} className="w-12 h-12 rounded-full bg-night/60 border border-white/15 grid place-items-center text-2xl">‹</button>
          <button type="button" onClick={flip} data-testid="elf-kamera" aria-label="Kamera wechseln" className="h-12 px-4 rounded-full bg-night/60 border border-white/15 font-bold text-sm">{view === 'hinten' ? '🎥 Tribüne' : '👁️ Schütze'}</button>
          <span className="flex-1" />
          <CoinPill value={coins} />
        </div>
        <div className="mt-2 flex justify-center items-stretch gap-2">
          <div className="rounded-2xl bg-night/65 border border-white/15 px-4 py-1.5 text-center min-w-[92px]"><div className="text-[11px] text-muted font-bold">Serie</div><div className="font-mono font-black text-xl leading-tight" data-testid="elf-tore">{goals} ⚽</div></div>
          <div className="rounded-2xl bg-night/65 border border-white/15 px-4 py-1.5 text-center min-w-[92px]"><div className="text-[11px] text-muted font-bold">Faktor</div><div className="font-mono font-black text-xl leading-tight text-gold" data-testid="elf-mult">{goals ? fmtX(round!.status === 'lost' ? 0 : Number(round!.mult)) : '–'}</div></div>
        </div>
        {ready && !open && !msg && !party && rec && (rec.best > 0 || rec.top) && <div className="mt-2 text-center text-sm font-bold drop-shadow-[0_1px_4px_rgba(0,0,0,.9)]" data-testid="elf-rekord">{rec.best > 0 && `Dein Rekord: ${rec.best} ⚽`}{rec.best > 0 && rec.top && ' · '}{rec.top && `Bestmarke: ${rec.top.name}, ${rec.top.goals} ⚽`}</div>}
        {replay && <div className="mt-3 flex justify-center"><span className="rounded-full bg-loss text-white font-black text-xs px-3 py-1.5">● ZEITLUPE · Tippen zum Überspringen</span></div>}
      </div>

      {/* Ansage */}
      <AnimatePresence>
        {msg && (
          <motion.div key={msg.id} initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            className={`absolute inset-x-0 text-center pointer-events-none ${party ? 'top-[19%]' : 'top-[24%]'}`} data-testid="elf-ansage">
            <div className={`font-black italic text-[52px] leading-none drop-shadow-[0_4px_18px_rgba(0,0,0,.8)] ${msg.win !== undefined ? 'text-gold' : msg.r === 'goal' ? 'text-white' : 'text-loss'}`}>{msg.win !== undefined ? `+${fmt(msg.win)}` : TEXT[msg.r]}</div>
            <div className="font-bold text-base mt-1 drop-shadow-[0_2px_6px_rgba(0,0,0,.9)]">{msg.win !== undefined ? `${round?.goals} ${round?.goals === 1 ? 'Tor' : 'Tore'} · Einsatz ${fmt(round?.bet ?? bet)}` : `${msg.kmh} km/h`}{round?.status === 'lost' && ` · ${fmt(round.bet)} Coins weg`}</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ladebild */}
      <AnimatePresence>
        {!ready && (
          <motion.div exit={{ opacity: 0 }} transition={{ duration: .6 }} className="absolute inset-0 bg-night grid place-items-center text-center px-8">
            {fail ? <div><div className="text-5xl mb-3">🏟️</div><div className="font-bold">{fail}</div><button type="button" onClick={() => nav('/casino')} className="mt-5 h-12 px-6 rounded-2xl btn-primary font-black">Zurück</button></div> : (
              <div className="w-56"><div className="text-3xl font-black italic">Flutlicht an!</div><div className="text-sm text-muted mt-1 mb-5">Die Kurve füllt sich …</div><div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-cyan origin-left transition-transform duration-300" style={{ transform: `scaleX(${load})` }} /></div></div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bedienung: beide Zustände gleich hoch, damit nichts springt */}
      {ready && (
        <div className="absolute inset-x-0 bottom-0 pb-safe px-3 pointer-events-none">
          <div className="pb-3 flex flex-col gap-2 justify-end [&>*]:pointer-events-auto">
            {open ? (
              <>
                <div className="text-center text-sm font-bold h-5 !pointer-events-none drop-shadow-[0_1px_4px_rgba(0,0,0,.9)]">{flying ? '' : round!.goals === 0 ? 'Wisch vom Ball in die Ecke. Tempo = Schusshärte' : 'Noch einer? Oder einsacken?'}</div>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Schusshärte">
                  {KINDS.map((k, i) => { const on = (live ?? lock) === i; return (
                    <button key={k.name} type="button" disabled={flying} onClick={() => setLock(lock === i ? null : i as Kind)} data-testid={`elf-art-${i}`} aria-pressed={lock === i}
                      className={`h-[68px] rounded-2xl border-2 px-1 text-center ${on ? `${k.bg} text-night border-transparent` : 'bg-night/75 border-white/15'}`}>
                      <div className="font-black text-sm leading-tight">{lock === i && '🔒 '}{k.name}</div>
                      <div className={`font-mono font-black text-base leading-tight ${on ? '' : k.text}`}>×{factor(i as Kind).toFixed(2).replace('.', ',')}</div>
                      <div className={`text-[11px] font-bold leading-tight ${on ? '' : 'text-muted'}`}>{Math.round(RULES.chance[i] * 100)} % · {fmt(payout(round!.bet, nextMult(Number(round!.mult), round!.goals, i as Kind)))}</div>
                    </button>) })}
                </div>
                <BigButton onClick={cashout} disabled={flying || busy || round!.goals === 0} kind="blue" testid="cashout">{round!.goals === 0 ? `Einsatz ${fmt(round!.bet)}` : `EINSACKEN · ${fmt(round!.worth)}`}</BigButton>
              </>
            ) : (
              <>
                <div className="rounded-2xl bg-night/75"><BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy || flying} /></div>
                <BigButton onClick={start} disabled={busy || flying || bet > coins} testid="spin">{round ? '⚽ NOCHMAL' : '⚽ ANPFIFF'}</BigButton>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
