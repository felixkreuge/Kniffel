// Bausteine fürs Pokern: Karte, Chips, Rangfolge der Blätter
import { motion } from 'framer-motion'
import { Sheet } from '../../components/ui'
import { CARD_BACKS, DECKS, type DeckStyle } from '../../lib/cosmetics'
import { useGear } from '../../lib/gear'
import { RANKING, suitOf } from '../../games/poker/rules'

export const fmt = (n: number) => Math.round(n).toLocaleString('de-DE')
const SUITS = ['♠', '♥', '♦', '♣']
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K']
const SUIT_NAMES = ['Pik', 'Herz', 'Karo', 'Kreuz']
const TEXT = '\uFE0E' // Zeichen statt Emoji

/** Bildkarte: gespiegelte Figur (Bube mit Kappe, Dame mit Diadem, König mit Krone und Bart) */
function Court({ r, st, ink, id }: { r: number; st: DeckStyle; ink: string; id: string }) {
  const [a, b] = st.robe, gold = '#f2b632'
  const half = (
    <g clipPath={`url(#${id})`}>
      <path d="M6 40 Q8 26 20 24 H32 Q44 26 46 40 Z" fill={a} />
      <path d="M20 24 L26 40 L32 24 Z" fill={gold} />
      <path d="M6 40 Q8 28 16 25 L20 40 Z M46 40 Q44 28 36 25 L32 40 Z" fill={b} />
      {r === 11 && <path d="M15 24 Q13 9 26 7 Q39 9 37 24 Z" fill={gold} />}
      <ellipse cx="26" cy="16.5" rx="7" ry="8" fill="#f6d3b3" />
      {r === 12 && <path d="M19 17 Q19 27 26 27.5 Q33 27 33 17 Q30 21 26 21 Q22 21 19 17 Z" fill="#7a4a22" />}
      {r === 10 && <path d="M18 14 Q17 23 19.5 24 L20 13 Z M34 14 Q35 23 32.5 24 L32 13 Z" fill="#a8641e" />}
      <circle cx="23.3" cy="16" r="1" fill="#22160c" /><circle cx="28.7" cy="16" r="1" fill="#22160c" />
      <path d="M24 20.6 Q26 21.8 28 20.6" stroke="#a3122b" strokeWidth="1" fill="none" />
      {r === 10 && <><path d="M17 11 Q26 2 35 11 L34 13 H18 Z" fill={b} /><path d="M34 9 Q41 3 40 -2 Q34 1 33 7 Z" fill={a} /></>}
      {r === 11 && <path d="M18.5 11 L19 5 L23 8 L26 3 L29 8 L33 5 L33.5 11 Z" fill={b} />}
      {r === 12 && <path d="M17 11 L16 2 L21.5 6 L26 0 L30.5 6 L36 2 L35 11 Z" fill={gold} stroke={ink} strokeWidth=".6" />}
    </g>
  )
  return (
    <svg viewBox="0 -4 52 88" className="absolute inset-0 w-full h-full" aria-hidden>
      <defs><clipPath id={id}><rect x="0" y="-6" width="52" height="46" /></clipPath></defs>
      {half}<g transform="rotate(180 26 40)">{half}</g>
      <path d="M6 40 H46" stroke={gold} strokeWidth="1.2" />
    </svg>
  )
}

/** Spielkarte 0..51. Ohne c: Rückseite */
export function PCard({ c, w = 50, dim, glow, deck, back }: { c?: number; w?: number; dim?: boolean; glow?: boolean; deck?: string; back?: string }) {
  const myDeck = useGear('deck'), myBack = useGear('cards')
  const h = w * 1.42, rad = Math.max(3, w * 0.1)
  if (c === undefined || c === null) {
    return <div className="border border-white/80 shadow-md shrink-0" style={{ width: w, height: h, borderRadius: rad, background: CARD_BACKS[back ?? myBack] }} data-back />
  }
  const st = DECKS[deck ?? myDeck], s = suitOf(c), r = c % 13, ink = st.suits[s], big = st.big ? 1.22 : 1, court = r >= 10
  const small = w < 34
  return (
    <div role="img" aria-label={`${SUIT_NAMES[s]} ${RANKS[r]}`} data-card={c} className="relative shrink-0 overflow-hidden shadow-md transition-opacity"
      style={{ width: w, height: h, borderRadius: rad, background: st.bg, color: ink, border: `1px solid ${st.edge}`, opacity: dim ? 0.42 : 1, boxShadow: glow ? '0 0 0 2.5px #ffc83d, 0 2px 8px #0008' : undefined, fontFamily: st.serif ? 'Georgia, serif' : undefined }}>
      {court && !small && !st.big && <div className="absolute" style={{ left: w * 0.3, right: w * 0.05, top: h * 0.12, bottom: h * 0.07 }}><Court r={r} st={st} ink={ink} id={`c${c}-${Math.round(w)}`} /></div>}
      <div className="absolute leading-none font-black flex flex-col items-center" style={{ left: w * 0.06, top: h * 0.045, fontSize: w * 0.44 * big, letterSpacing: r === 9 ? '-.08em' : undefined }}>
        <span>{RANKS[r]}</span>
        <span style={{ fontSize: w * 0.34 * big, marginTop: w * 0.02 }}>{SUITS[s]}{TEXT}</span>
      </div>
      {!small && !(court && !st.big) && <div className="absolute leading-none" style={{ right: w * 0.07, bottom: h * 0.05, fontSize: w * (r === 0 ? 0.66 : 0.52) * (st.big ? 1.1 : 1) }}>{SUITS[s]}{TEXT}</div>}
    </div>
  )
}

/** Karte, die sich beim Aufdecken umdreht */
export function FlipCard({ c, w, delay = 0, dim, glow, still }: { c: number; w: number; delay?: number; dim?: boolean; glow?: boolean; still?: boolean }) {
  return (
    <motion.div initial={still ? false : { rotateY: 90, y: -14 }} animate={{ rotateY: 0, y: glow ? -4 : 0 }} transition={{ delay, duration: 0.28 }}><PCard c={c} w={w} dim={dim} glow={glow} /></motion.div>
  )
}

const DENOM: [number, string, string][] = [[5000, '#e85d04', '#fff'], [1000, '#ffc83d', '#7a4a00'], [500, '#7b3fd6', '#fff'], [100, '#15171d', '#fff'], [25, '#138a4c', '#fff'], [5, '#d62839', '#fff'], [1, '#eef2f7', '#1d4f9c']]
/** Kleiner Chip-Stapel in Casino-Farben */
export function ChipStack({ n, size = 18, max = 5 }: { n: number; size?: number; max?: number }) {
  const out: [string, string][] = []
  let left = n
  for (const [v, a, b] of DENOM) while (left >= v && out.length < max) { out.push([a, b]); left -= v }
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size * 0.62 + out.length * 3 }} aria-hidden>
      {out.map(([a, b], i) => <span key={i} className="absolute left-0 rounded-[50%]" style={{ bottom: (i) * 3, width: size, height: size * 0.62, background: a, border: `2px dashed ${b}`, boxShadow: '0 1px 1px #0009' }} />)}
    </span>
  )
}

/** Was schlägt was? Eigenes Blatt markiert */
export function RankingList({ mine }: { mine?: number | null }) {
  return (
    <div className="flex flex-col gap-1.5" data-testid="poker-ranking">
      <p className="text-sm text-muted mb-1">Oben schlägt unten. Es zählen immer die besten fünf Karten.</p>
      {RANKING.map((r, i) => (
        <div key={r.cat} data-mine={mine === r.cat ? '1' : undefined} className={`rounded-2xl px-3 py-2 flex items-center gap-2 ${mine === r.cat ? 'bg-gold/20 ring-2 ring-gold' : 'bg-white/6'}`}>
          <span className="w-5 text-center font-mono font-black text-muted text-sm">{i + 1}</span>
          <div className="flex-1 min-w-0">
            <div className="font-black leading-tight">{r.name}{mine === r.cat && <span className="ml-1.5 inline-block whitespace-nowrap text-[10px] font-black bg-gold text-night rounded-full px-1.5 py-0.5 align-middle">DU</span>}</div>
            <div className="text-xs text-muted leading-tight">{r.text} · {r.pct}</div>
          </div>
          <div className="flex gap-0.5">{r.cards.map((c, k) => <PCard key={c} c={c} w={28} dim={k >= r.hot} />)}</div>
        </div>
      ))}
      <p className="text-xs text-muted mt-1">Gleiches Blatt? Dann zählt die höhere Karte, zuletzt die Beikarten (Kicker). Die Farben sind alle gleich viel wert. Prozent = wie oft man so ein Blatt am Ende hat.</p>
    </div>
  )
}
export function RankingSheet({ open, onClose, mine }: { open: boolean; onClose: () => void; mine?: number | null }) {
  return <Sheet open={open} onClose={onClose} title="🏅 Was schlägt was?"><div className="pb-3"><RankingList mine={mine} /></div></Sheet>
}
