import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Page, TopBar } from '../../components/ui'
import { CoinPill } from '../../components/Coins'
import { useAuth } from '../../lib/auth'
import { DailyWheelCard } from './DailyWheel'
import { Wheel } from '../../components/Wheel'

const MINI_ROULETTE = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
  .map((n, i) => ({ label: '', color: n === 0 ? '#0a8f45' : i % 2 ? '#d62839' : '#14171f' }))
const MINI_WHEEL = Array.from({ length: 12 }, (_, i) => ({ label: '', color: i === 5 ? '#ffc83d' : i % 3 === 0 ? '#14171f' : i % 2 ? '#ffffff' : '#005ca9' }))
const Mini = ({ segs }: { segs: { label: string; color: string }[] }) => (
  <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 18, ease: 'linear' }}><Wheel segs={segs} rotation={0} size={78} /></motion.div>
)

const GAMES = [
  { id: 'deluxe', name: 'Goldener Bär Deluxe', sub: '4×3 · 10 Linien · Freispiele mit Expanding-Symbol', icon: '🏆', grad: 'from-[#7b2ff7] via-[#3b0a7a] to-[#b8860b]', badge: 'NEU' },
  { id: 'slots', name: 'Einarmiger Bandit', sub: 'Klassik · bis 250×', icon: '🎰', grad: 'from-[#ff4d6d] to-[#7a0820]' },
  { id: 'roulette', name: 'Roulette', sub: 'Europäisch · 0–36', icon: <Mini segs={MINI_ROULETTE} />, grad: 'from-[#0a8f45] to-[#063d1e]' },
  { id: 'wheel', name: 'Glücksrad', sub: 'Bonusrad bis 10× · ½ zurück', icon: <Mini segs={MINI_WHEEL} />, grad: 'from-hertha-light to-navy' },
  { id: 'overunder', name: 'Über/Unter 7', sub: 'Zwei Würfel, eine Wette', icon: '🎲', grad: 'from-[#5b2bd6] to-[#1a0b4e]' },
  { id: 'coinflip', name: 'Münzwurf', sub: 'Kopf oder Zahl · 1,95×', icon: '🪙', grad: 'from-[#ffc83d] to-[#8a6200]' },
]

export function Casino() {
  const { profile } = useAuth()
  const nav = useNavigate()
  return (
    <Page>
      <TopBar title="Casino" right={<CoinPill value={profile!.coins} />} />
      <div className="px-4 flex flex-col gap-3">
        <DailyWheelCard />
        <div className="grid grid-cols-2 gap-3">
          {GAMES.map((g, i) => (
            <motion.button
              key={g.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => nav(`/casino/${g.id}`)}
              data-testid={`casino-${g.id}`}
              className={`relative overflow-hidden rounded-3xl p-4 text-left bg-gradient-to-br ${g.grad} ${i < 2 ? 'col-span-2 h-32' : 'h-36'} shadow-xl`}
            >
              <div className="absolute inset-0 opacity-10" style={{ background: 'repeating-linear-gradient(115deg,#fff 0 14px,transparent 14px 36px)' }} />
              <div className={`absolute ${i < 2 ? 'right-4 top-3 text-6xl' : 'right-2 top-2 text-5xl'} drop-shadow-lg`}>{g.icon}</div>
              {'badge' in g && g.badge && <span className="absolute left-4 top-3 text-[10px] font-black bg-gold text-night rounded-full px-2 py-0.5">{g.badge}</span>}
              <div className="absolute bottom-3 left-4 right-4">
                <div className="font-black text-xl leading-tight">{g.name}</div>
                <div className="text-xs text-white/75 font-semibold">{g.sub}</div>
              </div>
            </motion.button>
          ))}
        </div>
        <p className="text-[11px] text-muted text-center px-6 pt-1">Nur Spielgeld – Coins kann man weder kaufen noch auszahlen. Gezockt wird fair auf dem Server.</p>
      </div>
    </Page>
  )
}
