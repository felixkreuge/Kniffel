import { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Page, TopBar } from '../../components/ui'
import { CoinInfoPill } from '../../components/Reward'
import { useAuth } from '../../lib/auth'
import { DailyWheelCard } from './DailyWheel'
import { JackpotBar } from './Jackpot'
import { PTABLES } from '../../lib/cosmetics'
import { PCard } from '../poker/parts'
import penaltyPic from '../../assets/elfmeter/kachel.webp'
import { Wheel } from '../../components/Wheel'

const MINI_ROULETTE = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
  .map((n, i) => ({ label: '', color: n === 0 ? '#0a8f45' : i % 2 ? '#d62839' : '#14171f' }))
const MINI_WHEEL = Array.from({ length: 12 }, (_, i) => ({ label: '', color: i === 5 ? '#ffc83d' : i % 3 === 0 ? '#14171f' : i % 2 ? '#ffffff' : '#005ca9' }))
const Mini = ({ segs }: { segs: { label: string; color: string }[] }) => (
  <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 18, ease: 'linear' }}><Wheel segs={segs} rotation={0} size={70} /></motion.div>
)

interface G { id: string; name: string; sub: string; icon: ReactNode; grad: string; wide?: boolean }
const SECTIONS: { title: string; games: G[] }[] = [
  { title: '🔥 Schnell & nervenaufreibend', games: [
    { id: 'crash', name: 'Rakete', sub: 'Aussteigen, bevor sie explodiert', icon: '🚀', grad: 'from-[#ff4d6d] via-[#7b2ff7] to-[#140845]', wide: true },
    { id: 'mines', name: 'Minenfeld', sub: 'Felder aufdecken, Minen meiden', icon: '💣', grad: 'from-[#2a2f38] to-[#0e1116]' },
    { id: 'plinko', name: 'Plinko', sub: 'Bis 170×', icon: '🔺', grad: 'from-[#ff8a00] to-[#7a3a00]' },
    { id: 'hilo', name: 'Höher/Tiefer', sub: 'Karte für Karte', icon: '⬆️', grad: 'from-[#0a8f45] to-[#063d1e]' },
    { id: 'scratch', name: 'Rubbellose', sub: 'Freirubbeln · bis 100×', icon: '🎟️', grad: 'from-hertha-light to-navy' },
  ] },
  { title: '🎰 Automaten', games: [
    { id: 'deluxe', name: 'Goldener Bär Deluxe', sub: '4×3 · 10 Linien · Freispiele', icon: '🏆', grad: 'from-[#7b2ff7] via-[#3b0a7a] to-[#b8860b]', wide: true },
    { id: 'slots', name: 'Einarmiger Bandit', sub: 'Klassik · bis 250×', icon: '🎰', grad: 'from-[#ff4d6d] to-[#7a0820]' },
    { id: 'wheel', name: 'Glücksrad', sub: 'Bonusrad bis 10×', icon: <Mini segs={MINI_WHEEL} />, grad: 'from-hertha-light to-navy' },
  ] },
  { title: '🃏 Tisch & Karten', games: [
    { id: 'blackjack', name: 'Blackjack', sub: '3:2 · Teilen & Verdoppeln', icon: '🃏', grad: 'from-[#0a8f45] to-[#063d1e]' },
    { id: 'dicepoker', name: 'Würfelpoker', sub: 'Gegen die Bank · 1,97×', icon: '🎲', grad: 'from-[#5b2bd6] to-[#1a0b4e]' },
    { id: 'roulette', name: 'Roulette', sub: 'Europäisch · 0–36', icon: <Mini segs={MINI_ROULETTE} />, grad: 'from-[#0a8f45] to-[#063d1e]' },
    { id: 'overunder', name: 'Über/Unter 7', sub: 'Zwei Würfel', icon: '🎲', grad: 'from-[#5b2bd6] to-[#1a0b4e]' },
    { id: 'coinflip', name: 'Münzwurf', sub: 'Kopf oder Zahl · 1,95×', icon: '🪙', grad: 'from-[#ffc83d] to-[#8a6200]', wide: true },
  ] },
  { title: '👥 Gegeneinander', games: [
    { id: 'duel', name: 'Coin-Duell', sub: 'Du gegen Kumpel · Pott gewinnt', icon: '⚔️', grad: 'from-[#ff4d6d] to-[#005ca9]' },
    { id: 'bears', name: 'Bärenrennen', sub: 'Alle wetten auf dasselbe Rennen', icon: '🐻', grad: 'from-[#1f6b2c] to-[#0f3d18]' },
  ] },
]

export function Casino() {
  const { profile } = useAuth()
  const nav = useNavigate()
  let n = 0
  return (
    <Page>
      <TopBar title="Casino" right={<CoinInfoPill value={profile!.coins} />} />
      <div className="px-4 flex flex-col gap-3">
        <JackpotBar />
        <DailyWheelCard />
        <motion.button whileTap={{ scale: 0.97 }} onClick={() => nav('/casino/poker')} data-testid="casino-poker"
          className="relative overflow-hidden rounded-3xl h-40 p-4 text-left shadow-xl border-[6px] border-[#4a2912]" style={{ background: PTABLES.classic.felt }}>
          <div className="absolute right-4 top-5 flex">{[0, 12].map((c, i) => <div key={c} className={i ? '-ml-7 rotate-12 translate-y-1' : '-rotate-6'}><PCard c={c} w={66} deck="classic" /></div>)}</div>
          <div className="absolute bottom-3 left-4 right-4"><div className="text-3xl font-black italic leading-none">Poker</div>
            <div className="text-sm font-semibold text-white/85 mt-1">Texas Hold’em mit Kumpels oder Bots</div></div>
        </motion.button>
        <motion.button whileTap={{ scale: 0.97 }} onClick={() => nav('/casino/penalty')} data-testid="casino-penalty" className="relative overflow-hidden rounded-3xl h-44 p-4 text-left shadow-xl bg-navy">
          <img src={penaltyPic} alt="" className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-night/90 via-night/20 to-transparent" />
          <div className="absolute bottom-3 left-4 right-4"><div className="text-3xl font-black italic leading-none">Elfmeterschießen</div>
            <div className="text-sm font-semibold text-white/85 mt-1">Serie hinlegen und rechtzeitig einsacken</div></div>
        </motion.button>
        {SECTIONS.map((sec) => (
          <section key={sec.title}>
            <div className="font-black text-lg px-1 mb-2 mt-1">{sec.title}</div>
            <div className="grid grid-cols-2 gap-3">
              {sec.games.map((g) => (
                <motion.button
                  key={g.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: (n++) * 0.03 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => nav(`/casino/${g.id}`)}
                  data-testid={`casino-${g.id}`}
                  className={`relative overflow-hidden rounded-3xl p-4 text-left bg-gradient-to-br ${g.grad} ${g.wide ? 'col-span-2 h-28' : 'h-32'} shadow-xl`}
                >
                  <div className="absolute inset-0 opacity-10" style={{ background: 'repeating-linear-gradient(115deg,#fff 0 14px,transparent 14px 36px)' }} />
                  <div className={`absolute ${g.wide ? 'right-4 top-3 text-6xl' : 'right-2 top-2 text-4xl'} drop-shadow-lg`}>{g.icon}</div>
                  <div className="absolute bottom-3 left-4 right-3">
                    <div className="font-black text-lg leading-tight">{g.name}</div>
                    <div className="text-[11px] text-white/75 font-semibold leading-tight">{g.sub}</div>
                  </div>
                </motion.button>
              ))}
            </div>
          </section>
        ))}
        <p className="text-[11px] text-muted text-center px-6 pt-1">Nur Spielgeld – Coins kann man weder kaufen noch auszahlen. Gezockt wird fair auf dem Server.</p>
      </div>
    </Page>
  )
}
