import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Sheet, useToast } from '../../components/ui'
import { fx } from '../../lib/fx'
import type { GameProps } from './types'
import { useGear } from '../../lib/gear'
import { CARD_BACKS } from '../../lib/cosmetics'

const RANKS = ['7', '8', '9', '10', 'B', 'D', 'K', 'A']
const SUITS = ['♥', '♦', '♠', '♣']
const SUIT_NAMES = ['Herz', 'Karo', 'Pik', 'Kreuz']
const red = (s: number) => s < 2
const POINTS = [7, 8, 9, 10, 2, 3, 4, 11]

export function MMCard({ c, w = 62, back, dim, glow }: { c?: number; w?: number; back?: boolean; dim?: boolean; glow?: boolean }) {
  const h = w * 1.45
  const skin = useGear('cards')
  if (back || c === undefined) {
    return <div className="rounded-lg border-2 border-white/80 shadow-lg shrink-0" data-skin={skin} style={{ width: w, height: h, background: CARD_BACKS[skin] }} />
  }
  const s = Math.floor(c / 8), r = c % 8
  return (
    <div className={`relative rounded-lg bg-white shadow-lg shrink-0 ${red(s) ? 'text-[#d62839]' : 'text-[#0b1a2e]'} ${dim ? 'brightness-75' : ''} ${glow ? 'ring-[3px] ring-cyan' : ''}`} style={{ width: w, height: h }}>
      <div className="absolute top-0.5 left-1 font-black leading-none" style={{ fontSize: w * 0.28 }}>{RANKS[r]}</div>
      <div className="absolute top-0.5 left-1 leading-none" style={{ fontSize: w * 0.22, marginTop: w * 0.3 }}>{SUITS[s]}</div>
      <div className="absolute inset-0 grid place-items-center" style={{ fontSize: w * (r >= 4 && r <= 6 ? 0.5 : 0.6) }}>{r >= 4 && r <= 6 ? <span className="font-black">{RANKS[r]}{SUITS[s]}</span> : SUITS[s]}</div>
    </div>
  )
}

/** Karten unter der obersten: je mehr, desto dicker. Ablage liegt unordentlich, Nachziehstapel bündig */
const STEP = 1.5
const mess = (i: number) => ((i * 37) % 11) - 5
function Under({ n, w, back, messy, seen = [] }: { n: number; w: number; back?: boolean; messy?: boolean; seen?: number[] }) {
  return (
    <>{Array.from({ length: n }, (_, i) => {
      const c = seen[seen.length - (n - i)] // die letzten abgelegten Karten sind bekannt, darunter reicht ein Rand
      const style = { transform: `translate(${messy ? mess(i + 3) * 0.5 : 0}px, ${-i * STEP}px) rotate(${messy ? mess(i) * 0.9 : 0}deg)` }
      return (
        <div key={i} className="absolute inset-0" style={style}>
          {messy && n - i <= 4 && c !== undefined ? <MMCard c={c} w={w} />
            : <div className="rounded-lg border border-black/35" style={{ width: w, height: w * 1.45, background: back && i === n - 1 ? undefined : i % 2 ? '#e9edf3' : '#fff' }} />}
        </div>
      )
    })}</>
  )
}

export function MauMau({ m, players, me, priv, act, top }: GameProps) {
  const toast = useToast()
  const st = m.state
  const s = m.settings as Record<string, unknown>
  const hand: number[] = ((priv.hand as number[]) ?? []).slice().sort((a, b) => Math.floor(a / 8) - Math.floor(b / 8) || (a % 8) - (b % 8))
  const myTurn = m.turn === me && m.status === 'playing' && st.phase === 'play'
  const topCard: number = st.top
  const pending7: number = st.pending7 ?? 0
  const wish: number | null = st.wish ?? null
  const [busy, setBusy] = useState(false)
  const [wishFor, setWishFor] = useState<number | null>(null)
  const [mau, setMau] = useState(false)
  const [left, setLeft] = useState(0)
  const pile = Math.min(st.pile ?? 0, 31), under = Math.max(0, Math.min((st.stock ?? 1) - 1, 31))
  // Gesehene Karten auf der Ablage; wird sie neu eingemischt oder neu gegeben, fangen wir von vorn an
  const seenRef = useRef<number[]>([])
  if (seenRef.current[seenRef.current.length - 1] !== topCard) seenRef.current = pile === 0 ? [topCard] : [...seenRef.current, topCard].slice(-6)
  const seen = seenRef.current.slice(0, -1)
  const [roundBanner, setRoundBanner] = useState<string | null>(null)
  const nameOf = (id: string) => (id === me ? 'Du' : players.find((p) => p.user_id === id)?.profiles?.display_name ?? '?')

  const playable = (c: number) => {
    if (!myTurn) return false
    if (pending7 > 0) return c % 8 === 0 && !!s.stack7
    if (c % 8 === 4 && s.jack) return true
    if (wish !== null) return Math.floor(c / 8) === wish
    return Math.floor(c / 8) === Math.floor(topCard / 8) || c % 8 === topCard % 8
  }

  useEffect(() => {
    if (!m.deadline) return
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((new Date(m.deadline!).getTime() - Date.now()) / 1000))), 500)
    return () => clearInterval(t)
  }, [m.deadline])
  useEffect(() => { if (!myTurn) setMau(false) }, [myTurn])
  // Rundenende ansagen
  const lastRound = useRef<number | null>(null)
  useEffect(() => {
    const r = st.lastRound?.round
    if (r && lastRound.current !== null && r !== lastRound.current) {
      const w = st.lastRound.winner
      setRoundBanner(`${nameOf(w)} ${w === me ? 'hast' : 'hat'} Runde ${r} gewonnen – Mau-Mau!`)
      if (w === me) fx.win(); else fx.zero()
      setTimeout(() => setRoundBanner(null), 3500)
    }
    lastRound.current = r ?? 0
  }, [st.lastRound?.round]) // eslint-disable-line react-hooks/exhaustive-deps
  // Strafkarten des letzten Zugs
  useEffect(() => { if (st.last?.penalty && st.last.by === me) toast('„Mau!“ vergessen – 2 Strafkarten 😬', 'error') }, [JSON.stringify(st.last)]) // eslint-disable-line react-hooks/exhaustive-deps

  const play = async (c: number, w?: number) => {
    if (!playable(c) || busy) return
    if (c % 8 === 4 && s.jack && w === undefined) { setWishFor(c); return }
    setBusy(true)
    const r = await act<{ penalty?: boolean; roundWon?: boolean }>('maumau_play', { p_id: m.id, p_card: c, p_wish: w ?? null, p_mau: mau })
    setBusy(false); setMau(false); setWishFor(null)
    if (r) fx.hold()
  }
  const draw = async () => { setBusy(true); await act('maumau_draw', { p_id: m.id }); fx.tick(); setBusy(false) }
  const pass = async () => { setBusy(true); await act('maumau_pass', { p_id: m.id }); setBusy(false) }

  const others = players.filter((p) => p.user_id !== me && (st.order ?? []).includes(p.user_id))
  const lastTxt = st.last ? (st.last.card !== undefined && st.last.card !== null
    ? `${nameOf(st.last.by)} ${st.last.by === me ? 'legst' : 'legt'} ${RANKS[st.last.card % 8]}${SUITS[Math.floor(st.last.card / 8)]}${st.last.wish !== null && st.last.wish !== undefined && st.last.card % 8 === 4 ? ` · ${st.last.by === me ? 'wünschst' : 'wünscht'} ${SUIT_NAMES[st.last.wish]}` : ''}`
    : `${nameOf(st.last.by)} ${st.last.by === me ? 'ziehst' : 'zieht'} ${st.last.drew}`) : ''
  const anyPlayable = hand.some(playable)

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      {top}
      <div className="flex-1 px-3 flex flex-col gap-3 pb-safe" data-testid="table" data-turn={myTurn ? '1' : '0'} data-drew={st.drew ? '1' : '0'}>
        {/* Gegner */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {others.map((p) => (
            <div key={p.user_id} className={`shrink-0 rounded-2xl px-3 py-2 min-w-[104px] ${m.turn === p.user_id ? 'bg-cyan/15 ring-1 ring-cyan' : 'bg-white/5'}`}>
              <div className="text-xs font-bold truncate">{p.profiles?.display_name}</div>
              <div className="flex my-1">{Array.from({ length: Math.min(st.counts?.[p.user_id] ?? 0, 8) }, (_, i) => <div key={i} style={{ marginLeft: i ? -14 : 0 }}><MMCard back w={20} /></div>)}</div>
              <div className="text-[10px] text-muted">{st.counts?.[p.user_id] ?? 0} Karten{s.rounds === 'multi' ? ` · ${st.points?.[p.user_id] ?? 0} P` : ''}</div>
            </div>
          ))}
        </div>

        {/* Tisch */}
        <div className="relative glass rounded-[28px] pt-12 pb-9 flex items-center justify-center gap-8 bg-[radial-gradient(ellipse_at_50%_40%,rgba(10,143,69,.45),transparent_70%)]">
          <button type="button" onClick={myTurn && !busy && (!st.drew || pending7 > 0) ? draw : undefined} data-testid="mm-draw-pile" className="relative">
            <Under n={under} w={64} back />
            <div className="relative" style={{ transform: `translateY(${-under * STEP}px)` }}>{st.stock === 0 ? <div className="rounded-lg border-2 border-dashed border-white/25" style={{ width: 64, height: 64 * 1.45 }} /> : <MMCard back w={64} />}</div><div className="absolute -bottom-5 left-0 right-0 text-center text-[10px] text-muted font-bold">Stapel</div>
          </button>
          <div className="relative" data-testid="mm-pile" data-n={pile}>
            <Under n={pile} w={78} messy seen={seen} />
            <motion.div key={topCard} className="relative" initial={{ y: 120, rotate: -20, opacity: 0 }} animate={{ y: -pile * STEP, rotate: (topCard % 5) - 2, opacity: 1 }} transition={{ type: 'spring', stiffness: 240, damping: 20 }} data-testid="mm-top">
              <MMCard c={topCard} w={78} />
            </motion.div>
          </div>
          <div className="absolute top-2 right-3 flex flex-col items-end gap-1">
            {wish !== null && <span className={`text-xs font-black rounded-full px-2 py-1 bg-white ${red(wish) ? 'text-[#d62839]' : 'text-night'}`} data-testid="mm-wish">Wunsch: {SUITS[wish]} {SUIT_NAMES[wish]}</span>}
            {pending7 > 0 && <motion.span animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 0.8 }} className="text-xs font-black rounded-full px-2 py-1 bg-loss">+{pending7} ziehen!</motion.span>}
          </div>
          {m.mode === 'live' && m.status === 'playing' && <span className="absolute top-2 left-3 text-[11px] font-bold text-muted">{left}s</span>}
        </div>
        <div className="text-center text-xs text-muted h-4" data-testid="mm-last">{lastTxt}</div>

        <div className={`text-center font-black ${myTurn ? 'text-cyan' : 'text-muted'}`}>
          {m.status !== 'playing' ? '' : myTurn ? (pending7 > 0 && !hand.some(playable) ? `Du musst ${pending7} ziehen` : st.drew ? (anyPlayable ? 'Legen oder passen' : 'Nichts passt – passen') : 'Du bist dran') : `${nameOf(m.turn ?? '')} ist dran …`}
          {s.rounds === 'multi' && <span className="ml-2 text-xs text-muted font-bold">Runde {st.round} · du {st.points?.[me] ?? 0} P</span>}
        </div>

        {/* Hand */}
        <div className="mt-auto">
          <div className="flex justify-center px-2" data-testid="mm-hand">
            {hand.map((c, i) => {
              const ok = playable(c)
              return (
                <motion.button key={c} type="button" layout onClick={() => play(c)} data-testid={`card-${c}`} data-playable={ok ? '1' : '0'}
                  initial={{ y: 60, opacity: 0 }} animate={{ y: ok ? -14 : 0, opacity: 1 }} whileTap={ok ? { scale: 0.92 } : undefined}
                  style={{ marginLeft: i === 0 ? 0 : hand.length > 7 ? -38 : -22, zIndex: i }} className="relative">
                  <MMCard c={c} w={68} dim={myTurn && !ok} glow={ok} />
                </motion.button>
              )
            })}
          </div>
          {myTurn && (
            <div className="grid grid-cols-3 gap-2 mt-4">
              <motion.button whileTap={{ scale: 0.95 }} disabled={busy || (st.drew && pending7 === 0)} onClick={draw} data-testid="mm-draw"
                className="h-14 rounded-2xl btn-primary font-black disabled:opacity-30">{pending7 > 0 ? `+${pending7} ziehen` : 'Ziehen'}</motion.button>
              <motion.button whileTap={{ scale: 0.95 }} disabled={busy || !st.drew} onClick={pass} data-testid="mm-pass"
                className="h-14 rounded-2xl bg-white/10 font-black disabled:opacity-30">Passen</motion.button>
              <motion.button whileTap={{ scale: 0.9 }} disabled={hand.length !== 2} onClick={() => { setMau(!mau); fx.score() }} data-testid="mm-mau"
                animate={mau ? { scale: [1, 1.08, 1] } : {}} transition={{ repeat: mau ? Infinity : 0, duration: 0.6 }}
                className={`h-14 rounded-2xl font-black text-lg disabled:opacity-30 ${mau ? 'bg-gold text-night' : 'btn-gold'}`}>{mau ? 'MAU! ✓' : 'Mau!'}</motion.button>
            </div>
          )}
          {hand.length === 2 && myTurn && !mau && <div className="text-center text-[11px] text-gold font-bold mt-1">Vorletzte Karte: erst „Mau!“ drücken, sonst 2 Strafkarten!</div>}
        </div>
      </div>

      <AnimatePresence>
        {roundBanner && (
          <motion.div initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="fixed inset-x-6 top-1/3 z-50 rounded-3xl bg-night/95 border border-gold p-5 text-center shadow-2xl">
            <div className="text-2xl font-black text-gold">{roundBanner}</div>
            {s.rounds === 'multi' && <div className="mt-3 flex flex-col gap-1 text-sm">
              {Object.entries(st.points ?? {}).sort((a, b) => (a[1] as number) - (b[1] as number)).map(([u, p]) => <div key={u} className="flex justify-between"><span>{nameOf(u)}</span><b>{p as number} P</b></div>)}
            </div>}
          </motion.div>
        )}
      </AnimatePresence>

      <Sheet open={wishFor !== null} onClose={() => setWishFor(null)} title="Welche Farbe wünschst du dir?">
        <div className="grid grid-cols-2 gap-2 pb-2">
          {SUITS.map((sym, i) => (
            <button key={i} type="button" onClick={() => play(wishFor!, i)} data-testid={`wish-${i}`}
              className={`h-20 rounded-2xl bg-white text-4xl font-black ${red(i) ? 'text-[#d62839]' : 'text-night'}`}>{sym}<div className="text-xs">{SUIT_NAMES[i]}</div></button>
          ))}
        </div>
      </Sheet>
    </div>
  )
}

export { POINTS }
