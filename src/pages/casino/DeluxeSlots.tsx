import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Sheet, TopBar, useToast } from '../../components/ui'
import { CoinIcon, CoinPill } from '../../components/Coins'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { fx } from '../../lib/fx'
import { fmt } from '../../lib/levels'

type Grid = string[][] // [Walze][Reihe]
interface Win { line: number; sym: string; count: number; pay: number }
interface Free { grid: Grid; wins: Win[]; expanded: number[]; pay: number; retrigger: boolean }
interface Result { grid: Grid; wins: Win[]; scatter: number; scatterPay: number; basePay: number; special: string | null; free: Free[]; freePay: number; payout: number; bet: number; coins: number }

// Spiegel von deluxe_lines() (Reihe je Walze, 0 = oben)
export const LINES = [[1, 1, 1, 1], [0, 0, 0, 0], [2, 2, 2, 2], [0, 1, 1, 0], [2, 1, 1, 2], [0, 0, 1, 2], [2, 2, 1, 0], [1, 0, 0, 1], [1, 2, 2, 1], [0, 1, 0, 1]]
const LINE_COLORS = ['#ffc83d', '#3fd0ff', '#ff4d6d', '#39ff88', '#c77dff', '#ff8a00', '#ffffff', '#4cc9f0', '#f72585', '#b5e48c']
const SYMS = ['10', 'J', 'Q', 'K', 'A', 'wurst', 'ball', 'crown', 'bear', 'gold']
const NAMES: Record<string, string> = { '10': 'Zehn', J: 'Bube', Q: 'Dame', K: 'König', A: 'Ass', wurst: 'Currywurst', ball: 'Ball', crown: 'Krone', bear: 'Bär', gold: 'Goldener Bär' }
const PAY: Record<string, Record<number, number>> = {
  '10': { 3: 8, 4: 30 }, J: { 3: 8, 4: 30 }, Q: { 3: 10, 4: 40 }, K: { 3: 12, 4: 60 }, A: { 3: 15, 4: 80 },
  wurst: { 3: 25, 4: 120 }, ball: { 3: 35, 4: 175 }, crown: { 2: 4, 3: 60, 4: 400 }, bear: { 2: 8, 3: 120, 4: 1000 }, gold: { 3: 50, 4: 500 },
}
const LETTER_COLOR: Record<string, string> = { '10': '#7dd3fc', J: '#86efac', Q: '#f9a8d4', K: '#fca5a5', A: '#fde68a' }
const EMOJI: Record<string, string> = { wurst: '🌭', ball: '⚽', crown: '👑', bear: '🐻' }
const CW = 76 // Zellenbreite
const H = 72 // Zellenhöhe
const GAP = 6
const W = CW * 4 + GAP * 3
const rnd = () => SYMS[Math.floor(Math.random() * 9.6)] ?? 'gold'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function Symbol({ s, size = 1 }: { s: string; size?: number }) {
  if (s === 'gold') {
    return (
      <span className="grid place-items-center rounded-full bg-[radial-gradient(circle,#fff3c4,#ffc83d_55%,#b8860b)] shadow-[0_0_18px_rgba(255,200,61,.8)]"
        style={{ width: 54 * size, height: 54 * size, fontSize: 32 * size }}>🏆</span>
    )
  }
  if (EMOJI[s]) return <span style={{ fontSize: 42 * size, lineHeight: 1 }}>{EMOJI[s]}</span>
  return (
    <span className="font-black italic" style={{ fontSize: 40 * size, lineHeight: 1, color: LETTER_COLOR[s], textShadow: `0 3px 0 rgba(0,0,0,.45), 0 0 14px ${LETTER_COLOR[s]}66` }}>{s}</span>
  )
}

function Column({ cells, spinKey, delay, quick, expanded, special, lit }: {
  cells: string[]; spinKey: number; delay: number; quick: boolean; expanded: boolean; special: string | null; lit: Set<number>
}) {
  const prev = useRef(cells)
  const [strip, setStrip] = useState<string[]>(cells)
  const lastKey = useRef(spinKey)
  if (spinKey !== lastKey.current) {
    lastKey.current = spinKey
    const s = [...prev.current, ...Array.from({ length: quick ? 8 : 12 + delay * 3 }, rnd), ...cells]
    prev.current = cells
    setStrip(s)
  }
  return (
    <div className={`relative overflow-hidden rounded-xl transition-colors duration-300 ${expanded ? 'bg-gold/40 shadow-[inset_0_0_30px_rgba(255,200,61,.8)]' : 'bg-[#120638]/80'}`} style={{ width: CW, height: H * 3 }}>
      <motion.div
        key={spinKey}
        initial={{ y: 0 }}
        animate={{ y: -(strip.length - 3) * H }}
        transition={{ duration: (quick ? 0.7 : 1.0) + delay * (quick ? 0.15 : 0.28), ease: [0.2, 0.85, 0.3, 1.05] }}
      >
        {strip.map((s, i) => {
          const row = i - (strip.length - 3)
          return (
            <div key={i} className="grid place-items-center" style={{ height: H }}>
              <motion.div animate={row >= 0 && lit.has(row) ? { scale: [1, 1.18, 1] } : { scale: 1 }} transition={{ repeat: row >= 0 && lit.has(row) ? Infinity : 0, duration: 0.8 }}>
                <Symbol s={s} />
              </motion.div>
            </div>
          )
        })}
      </motion.div>
      <AnimatePresence>
        {expanded && special && (
          <motion.div initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 16 }}
            className="absolute inset-0 grid place-items-center bg-gradient-to-b from-gold/80 via-[#ff8a00]/70 to-gold/80 origin-center">
            <Symbol s={special} size={1.5} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const LINE_OPTS = [1, 3, 5, 10]
const BET_OPTS = [1, 2, 5, 10, 25, 50, 100]

export function DeluxeSlots() {
  const { profile, patchLocal, holdCoins } = useAuth()
  const toast = useToast()
  const coins = profile!.coins
  const [lines, setLines] = useState(10)
  const [lineBet, setLineBet] = useState(1)
  const [grid, setGrid] = useState<Grid>([['A', 'gold', 'K'], ['bear', 'bear', 'Q'], ['crown', 'bear', '10'], ['J', 'bear', 'ball']])
  const [spinKey, setSpinKey] = useState(0)
  const [quick, setQuick] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wins, setWins] = useState<Win[]>([])
  const [showLine, setShowLine] = useState<number | null>(null)
  const [preview, setPreview] = useState(false)
  const [expanded, setExpanded] = useState<number[]>([])
  const [special, setSpecial] = useState<string | null>(null)
  const [free, setFree] = useState<{ i: number; n: number; total: number } | null>(null)
  const [banner, setBanner] = useState<{ kind: 'intro' | 'outro' | 'win'; text: string; sub?: string } | null>(null)
  const [last, setLast] = useState<number | null>(null)
  const [auto, setAuto] = useState(false)
  const [table, setTable] = useState(false)
  const alive = useRef(true)
  const autoRef = useRef(false)
  autoRef.current = auto
  useEffect(() => () => { alive.current = false; holdCoins(false) }, [holdCoins])

  const bet = lines * lineBet

  // Gewinnlinien nacheinander aufleuchten lassen
  useEffect(() => {
    if (!wins.length) { setShowLine(null); return }
    let i = 0
    setShowLine(wins[0].line)
    const t = setInterval(() => { i = (i + 1) % wins.length; setShowLine(wins[i].line) }, 900)
    return () => clearInterval(t)
  }, [wins])

  const spinTo = async (g: Grid, fast = false) => {
    setWins([]); setExpanded([]); setQuick(fast)
    setGrid(g); setSpinKey((k) => k + 1)
    fx.shake()
    await sleep(fast ? 1250 : 1950)
    ;[0, 1, 2, 3].forEach((c) => setTimeout(() => fx.hold(), c * 60))
  }

  const play = async () => {
    if (busy) return
    if (bet > coins) { toast('Nicht genug Coins', 'error'); setAuto(false); return }
    setBusy(true); setLast(null); setPreview(false)
    holdCoins(true)
    const { data, error } = await supabase.rpc('casino_deluxe', { p_line_bet: lineBet, p_lines: lines })
    if (error) { holdCoins(false); toast(errText(error), 'error'); setBusy(false); setAuto(false); return }
    const r = data as Result
    patchLocal({ coins: r.coins - r.payout }) // nur Einsatz weg
    await spinTo(r.grid)
    if (!alive.current) return
    setWins(r.wins)
    if (r.basePay > 0) fx.score()
    if (r.scatterPay > 0) toast(`${r.scatter}× 🏆 Scatter: +${fmt(r.scatterPay)}`, 'good')
    await sleep(r.wins.length ? 1400 : 300)

    if (r.free.length) {
      setSpecial(r.special)
      fx.kniffel()
      setBanner({ kind: 'intro', text: `${r.free.length >= 10 ? 10 : r.free.length} FREISPIELE!`, sub: r.special ?? '' })
      await sleep(2600)
      setBanner(null)
      let total = 0
      for (let i = 0; i < r.free.length && alive.current; i++) {
        const f = r.free[i]
        setFree({ i: i + 1, n: r.free.length, total })
        await spinTo(f.grid, true)
        if (f.expanded.length) { setExpanded(f.expanded); fx.score(); await sleep(700) }
        setWins(f.wins)
        total += f.pay
        setFree({ i: i + 1, n: r.free.length, total })
        if (f.retrigger) toast('+10 Freispiele! 🏆🏆🏆', 'good')
        await sleep(f.pay > 0 ? 1300 : 450)
      }
      setExpanded([])
      setBanner({ kind: 'outro', text: `+${fmt(total)}`, sub: 'aus den Freispielen' })
      fx.win()
      await sleep(2400)
      setBanner(null); setFree(null); setSpecial(null)
    }

    patchLocal({ coins: r.coins })
    holdCoins(false)
    setLast(r.payout)
    if (r.payout >= r.bet * 20 && !r.free.length) { setBanner({ kind: 'win', text: 'MEGA WIN', sub: `+${fmt(r.payout)}` }); fx.win(); await sleep(2200); setBanner(null) }
    else if (r.payout === 0) fx.zero()
    setBusy(false)
    if (autoRef.current && alive.current) setTimeout(() => { if (autoRef.current) play() }, 600)
  }

  const litFor = (col: number) => {
    const s = new Set<number>()
    if (showLine !== null) {
      const w = wins.find((x) => x.line === showLine)
      if (w) for (let c = 0; c < w.count; c++) if (c === col) s.add(LINES[showLine - 1][c])
    }
    return s
  }
  const pt = (c: number, r: number) => `${c * (CW + GAP) + CW / 2},${r * H + H / 2}`
  const linesShown = preview ? LINES.slice(0, lines).map((_, i) => i + 1) : showLine ? [showLine] : []
  const curWin = wins.find((w) => w.line === showLine)

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title="Goldener Bär Deluxe" right={<CoinPill value={coins} />} />
      <div className="px-3 flex flex-col gap-3">
        <div className="relative rounded-[30px] p-2 bg-gradient-to-b from-[#ffd76a] via-[#b8860b] to-[#5a3a00] shadow-[0_30px_60px_-20px_rgba(199,125,255,.6)]">
          <div className="relative rounded-[24px] bg-gradient-to-b from-[#2b0a4a] to-[#0b0221] p-2 overflow-hidden">
            <div className="flex items-center justify-between px-1 mb-1.5 h-6">
              <span className="font-black italic tracking-wider text-gold text-sm">🏆 GOLDENER BÄR</span>
              {free ? (
                <span className="text-xs font-black bg-gold text-night rounded-full px-2 py-0.5" data-testid="free-counter">FREISPIEL {free.i}/{free.n} · +{fmt(free.total)}</span>
              ) : (
                <span className="text-[11px] font-bold text-white/60">{lines} Linien · {lineBet}/Linie</span>
              )}
            </div>
            <div className="relative mx-auto" style={{ width: W, height: H * 3 }} data-testid="deluxe-grid">
              <div className="absolute inset-0 flex" style={{ gap: GAP }}>
                {grid.map((col, c) => (
                  <Column key={c} cells={col} spinKey={spinKey} delay={c} quick={quick} expanded={expanded.includes(c + 1)} special={special} lit={litFor(c)} />
                ))}
              </div>
              <svg className="absolute inset-0 pointer-events-none" width={W} height={H * 3} viewBox={`0 0 ${W} ${H * 3}`}>
                {linesShown.map((l) => (
                  <polyline key={l} points={LINES[l - 1].map((r, c) => pt(c, r)).join(' ')} fill="none" stroke={LINE_COLORS[l - 1]}
                    strokeWidth={preview ? 3 : 5} strokeLinecap="round" strokeLinejoin="round" opacity={preview ? 0.8 : 0.95}
                    style={{ filter: `drop-shadow(0 0 6px ${LINE_COLORS[l - 1]})` }} />
                ))}
              </svg>
            </div>
            <div className="h-8 grid place-items-center mt-1" data-testid="deluxe-result">
              {curWin ? (
                <span className="text-sm font-black" style={{ color: LINE_COLORS[curWin.line - 1] }}>Linie {curWin.line}: {curWin.count}× {NAMES[curWin.sym]} → +{fmt(curWin.pay)}</span>
              ) : last !== null && !busy ? (
                <span className={`font-black text-lg ${last > 0 ? 'text-gold' : 'text-white/50'}`}>{last > 0 ? `GEWINN +${fmt(last)}` : 'Leider nix'}</span>
              ) : null}
            </div>
            <AnimatePresence>
              {banner && (
                <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.3 }}
                  className="absolute inset-0 z-20 grid place-items-center bg-[#0b0221]/85 backdrop-blur-sm text-center">
                  <div>
                    <motion.div animate={{ rotate: [-3, 3, -3] }} transition={{ repeat: Infinity, duration: 0.6 }} className="text-4xl font-black italic text-gold text-glow">{banner.text}</motion.div>
                    {banner.kind === 'intro' && banner.sub ? (
                      <div className="mt-3 flex flex-col items-center gap-1">
                        <span className="text-xs font-bold text-white/70">SONDERSYMBOL</span>
                        <motion.div initial={{ rotateY: 0 }} animate={{ rotateY: 720 }} transition={{ duration: 1.6 }}><Symbol s={banner.sub} size={1.6} /></motion.div>
                        <span className="text-[11px] text-white/60">breitet sich über ganze Walzen aus</span>
                      </div>
                    ) : <div className="text-xl font-black text-white mt-1">{banner.sub}</div>}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Einstellungen */}
        <div className="glass rounded-2xl p-3 flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted w-16">Linien</span>
            <div className="flex-1 flex gap-1.5">
              {LINE_OPTS.map((n) => (
                <button key={n} type="button" disabled={busy} onClick={() => { setLines(n); setPreview(true) }} data-testid={`lines-${n}`}
                  className={`flex-1 h-9 rounded-xl font-black text-sm ${lines === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>
              ))}
              <button type="button" onClick={() => setPreview((p) => !p)} className={`h-9 px-2 rounded-xl text-xs font-bold ${preview ? 'bg-cyan text-night' : 'bg-white/10'}`}>Zeigen</button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted w-16">Pro Linie</span>
            <div className="flex-1 flex gap-1 overflow-x-auto no-scrollbar">
              {BET_OPTS.map((b) => (
                <button key={b} type="button" disabled={busy || b * lines > Math.max(coins, 1)} onClick={() => setLineBet(b)}
                  className={`shrink-0 min-w-9 px-2 h-9 rounded-xl font-black text-sm disabled:opacity-30 ${lineBet === b ? 'bg-gold text-night' : 'bg-white/10'}`}>{b}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={() => setAuto((a) => !a)} data-testid="auto"
            className={`w-20 h-16 rounded-2xl font-black text-xs ${auto ? 'bg-loss text-white' : 'bg-white/10'}`}>{auto ? 'STOP' : 'AUTO'}</button>
          <motion.button whileTap={{ scale: 0.96 }} disabled={busy || bet > coins} onClick={play} data-testid="spin"
            className="flex-1 h-16 rounded-2xl btn-gold font-black text-xl disabled:opacity-40 flex items-center justify-center gap-2">
            {busy ? (free ? 'Freispiele…' : 'Dreht…') : <>DREHEN · <CoinIcon size={20} /> {fmt(bet)}</>}
          </motion.button>
        </div>
        <button onClick={() => setTable(true)} className="text-sm text-muted underline underline-offset-4 mb-4">Gewinntabelle & Linien</button>
      </div>

      <Sheet open={table} onClose={() => setTable(false)} title="Goldener Bär Deluxe">
        <div className="text-sm text-muted mb-3">
          Gewinne zählen von links nach rechts auf aktiven Linien (× Einsatz pro Linie). 🏆 ist Joker und Scatter:
          3 irgendwo = 2× Gesamteinsatz + <b className="text-white">10 Freispiele</b>, 4 = 10×, 5+ = 50×. In den Freispielen breitet sich ein
          Sondersymbol über ganze Walzen aus und zahlt auf allen Linien.
        </div>
        <div className="grid grid-cols-2 gap-1.5 mb-4">
          {['gold', 'bear', 'crown', 'ball', 'wurst', 'A', 'K', 'Q', 'J', '10'].map((s) => (
            <div key={s} className="glass rounded-xl px-2 py-1.5 flex items-center gap-2">
              <span className="w-10 grid place-items-center"><Symbol s={s} size={0.7} /></span>
              <span className="text-xs font-mono leading-tight">
                {Object.entries(PAY[s]).map(([n, m]) => <span key={n} className="block">{n}× <b className="text-gold">{m}</b></span>)}
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-5 gap-2 mb-4">
          {LINES.map((ln, i) => (
            <div key={i} className="glass rounded-lg p-1">
              <svg viewBox="0 0 40 30" className="w-full">
                {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={c * 10 + 1} y={r * 10 + 1} width="8" height="8" rx="1.5" fill={ln[c] === r ? LINE_COLORS[i] : 'rgba(255,255,255,.12)'} />))}
              </svg>
              <div className="text-center text-[10px] font-black">{i + 1}</div>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
