// Poker-Regeln fürs Anzeigen: Blattwertung (Spiegel von poker_score in 0028_poker.sql), Namen, Gewinnchancen, Blindstufen.
// Karten 0..51: Rang = c % 13 (0 = Ass … 12 = König), Farbe = c / 13 (♠ ♥ ♦ ♣)

export const val = (c: number) => (c % 13 === 0 ? 14 : (c % 13) + 1)
export const suitOf = (c: number) => Math.floor(c / 13)

function straight(mask: number) {
  const m = mask | (mask & 16384 ? 2 : 0)
  for (let h = 14; h >= 5; h--) if (((m >> (h - 4)) & 31) === 31) return h
  return 0
}

/** Bestes Blatt aus 2 bis 7 Karten als Zahl: Kategorie << 20, dann bis zu fünf Kartenwerte zu je 4 Bit */
export function score(cards: number[]): number {
  const cnt = new Array<number>(15).fill(0), sm = [0, 0, 0, 0], sn = [0, 0, 0, 0]
  let mask = 0, f = -1
  for (const c of cards) {
    const v = val(c), s = suitOf(c)
    cnt[v]++; sm[s] |= 1 << v; mask |= 1 << v
    if (++sn[s] >= 5) f = s
  }
  if (f >= 0) { const h = straight(sm[f]); if (h) return (8 << 20) | (h << 16) }
  let q = 0, t = 0, t2 = 0, p1 = 0, p2 = 0
  for (let v = 14; v >= 2; v--) {
    if (cnt[v] === 4) q = Math.max(q, v)
    else if (cnt[v] === 3) { if (!t) t = v; else if (!t2) t2 = v }
    else if (cnt[v] === 2) { if (!p1) p1 = v; else if (!p2) p2 = v }
  }
  const fill = (r: number, n: number, k: number, skip: number[], from = cnt) => {
    for (let v = 14; v >= 2 && k > 0; v--) if (from[v] > 0 && !skip.includes(v)) { r |= v << n; n -= 4; k-- }
    return r
  }
  if (q) return fill((7 << 20) | (q << 16), 12, 1, [q])
  if (t && Math.max(t2, p1)) return (6 << 20) | (t << 16) | (Math.max(t2, p1) << 12)
  if (f >= 0) return fill(5 << 20, 16, 5, [], cnt.map((_, v) => (sm[f] >> v) & 1))
  const h = straight(mask)
  if (h) return (4 << 20) | (h << 16)
  if (t) return fill((3 << 20) | (t << 16), 12, 2, [t])
  if (p2) return fill((2 << 20) | (p1 << 16) | (p2 << 12), 8, 1, [p1, p2])
  if (p1) return fill((1 << 20) | (p1 << 16), 12, 3, [p1])
  return fill(0, 16, 5, [])
}

export const ROYAL = 142
/** Kategorie 0..9 (9 = Royal Flush) */
export const catOf = (s: number) => (s >> 16 === ROYAL ? 9 : s >> 20)
const at = (s: number, i: number) => (s >> (16 - 4 * i)) & 15

const ONE: Record<number, string> = { 14: 'Ass', 13: 'König', 12: 'Dame', 11: 'Bube' }
const MANY: Record<number, string> = { 14: 'Asse', 13: 'Könige', 12: 'Damen', 11: 'Buben' }
const NUM = ['', '', 'Zweien', 'Dreien', 'Vieren', 'Fünfen', 'Sechsen', 'Siebenen', 'Achten', 'Neunen', 'Zehnen']
export const one = (v: number) => ONE[v] ?? String(v)
export const many = (v: number) => MANY[v] ?? NUM[v]

/** „Zwei Paare, Könige und Zehnen“ */
export function handName(s: number): string {
  const a = at(s, 0), b = at(s, 1)
  switch (catOf(s)) {
    case 9: return 'Royal Flush'
    case 8: return `Straight Flush bis ${one(a)}`
    case 7: return `Vierling ${many(a)}`
    case 6: return `Full House, ${many(a)} und ${many(b)}`
    case 5: return `Flush, ${one(a)} hoch`
    case 4: return `Straße bis ${one(a)}`
    case 3: return `Drilling ${many(a)}`
    case 2: return `Zwei Paare, ${many(a)} und ${many(b)}`
    case 1: return `Paar ${many(a)}`
    default: return `${one(a)} hoch`
  }
}

/** Die fünf Karten, aus denen das beste Blatt besteht */
export function best5(cards: number[]): number[] {
  if (cards.length <= 5) return cards
  const target = score(cards)
  const pick = (from: number, left: number, acc: number[]): number[] | null => {
    if (!left) return score(acc) === target ? acc : null
    for (let i = from; i <= cards.length - left; i++) { const r = pick(i + 1, left - 1, [...acc, cards[i]]); if (r) return r }
    return null
  }
  return pick(0, 5, []) ?? cards.slice(0, 5)
}
/** Nur die Karten, die das Blatt ausmachen (ohne Beikarten) – zum Hervorheben */
export function coreCards(cards: number[]): number[] {
  const s = score(cards), c = catOf(s), five = best5(cards)
  if (c >= 4 && c !== 7) return five
  const vs = c === 0 ? [at(s, 0)] : c === 2 ? [at(s, 0), at(s, 1)] : [at(s, 0)]
  return five.filter((x) => vs.includes(val(x)))
}

/** Rangfolge für die Übersicht, stärkstes Blatt zuerst. hot = die Karten, auf die es ankommt. pct = Anteil aller Blätter aus 7 Karten */
export const RANKING: { cat: number; name: string; text: string; cards: number[]; hot: number; pct: string }[] = [
  { cat: 9, name: 'Royal Flush', text: '10 bis Ass in einer Farbe', cards: [13, 25, 24, 23, 22], hot: 5, pct: '0,003 %' },
  { cat: 8, name: 'Straight Flush', text: 'Fünf in Folge in einer Farbe', cards: [8, 7, 6, 5, 4], hot: 5, pct: '0,03 %' },
  { cat: 7, name: 'Vierling', text: 'Vier gleiche Karten (Poker)', cards: [12, 25, 38, 51, 1], hot: 4, pct: '0,2 %' },
  { cat: 6, name: 'Full House', text: 'Drei gleiche und zwei gleiche', cards: [11, 24, 37, 9, 22], hot: 5, pct: '2,6 %' },
  { cat: 5, name: 'Flush', text: 'Fünf Karten einer Farbe', cards: [26, 36, 34, 31, 28], hot: 5, pct: '3 %' },
  { cat: 4, name: 'Straße', text: 'Fünf in Folge, Farben egal', cards: [9, 21, 33, 45, 5], hot: 5, pct: '4,6 %' },
  { cat: 3, name: 'Drilling', text: 'Drei gleiche Karten', cards: [10, 23, 36, 6, 41], hot: 3, pct: '4,8 %' },
  { cat: 2, name: 'Zwei Paare', text: 'Zweimal zwei gleiche', cards: [12, 38, 22, 48, 6], hot: 4, pct: '23,5 %' },
  { cat: 1, name: 'Ein Paar', text: 'Zwei gleiche Karten', cards: [0, 13, 34, 45, 2], hot: 2, pct: '43,8 %' },
  { cat: 0, name: 'Höchste Karte', text: 'Nichts davon: die höchste Karte zählt', cards: [0, 37, 21, 45, 2], hot: 1, pct: '17,4 %' },
]

/** Gewinnchancen offener Hände (0..1, Summe 1): ab dem Flop exakt, davor per Stichprobe */
export function chances(hands: number[][], board: number[], sims = 1500): number[] {
  const used = new Set([...hands.flat(), ...board]), deck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c))
  const win = hands.map(() => 0); let n = 0
  const run = (b: number[]) => {
    const sc = hands.map((h) => score([...h, ...b])), m = Math.max(...sc), k = sc.filter((x) => x === m).length
    sc.forEach((x, i) => { if (x === m) win[i] += 1 / k }); n++
  }
  const need = 5 - board.length
  if (need <= 0) run(board)
  else if (need === 1) deck.forEach((c) => run([...board, c]))
  else if (need === 2) { for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) run([...board, deck[i], deck[j]]) }
  else for (let s = 0; s < sims; s++) {
    for (let k = 0; k < need; k++) { const j = k + Math.floor(Math.random() * (deck.length - k)); [deck[k], deck[j]] = [deck[j], deck[k]] }
    run([...board, ...deck.slice(0, need)])
  }
  return win.map((w) => w / n)
}

// ───────────── Einstellungen ─────────────
export interface PokerSettings {
  format: 'tour' | 'cash'
  start: number
  /** Small Blind je Stufe, Big Blind ist immer das Doppelte */
  levels: number[]
  every: number
  unit: 'hands' | 'min'
  ante: boolean
  secs: number
  /** 99 = unbegrenzt */
  rebuys: number
  rebuyLevels: number
  payout: 1 | 2 | 3
  open: boolean
  limit: 'nl' | 'pl'
  bots: number
  botLevel: 1 | 2 | 3
  maxHands: number
}
export type Growth = 'sanft' | 'normal' | 'doppelt' | 'eigene'

/** Auf „runde“ Chips bringen, die es am Tisch gibt */
function nice(x: number, unit: number) {
  const step = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000].filter((s) => s % unit === 0 && s <= x / 4).pop() ?? unit
  return Math.max(unit, Math.round(x / step) * step)
}
const FACTOR: Record<Exclude<Growth, 'eigene'>, number> = { sanft: 1.3, normal: 1.5, doppelt: 2 }
/** Blindplan: Small Blinds ab sb, bis der Big Blind den halben Startstapel eines vollen Tischs erreicht */
export function makeLevels(sb: number, growth: Exclude<Growth, 'eigene'>, start: number, max = 20): number[] {
  const unit = sb % 25 === 0 ? 25 : sb % 5 === 0 ? 5 : 1
  const out = [sb]
  while (out.length < max && out[out.length - 1] < start) {
    const last = out[out.length - 1]
    out.push(Math.max(last + unit, nice(last * FACTOR[growth], unit)))
  }
  return out
}

export const PRESETS = {
  turbo: { name: 'Turbo', icon: '⚡', hint: 'schnell vorbei', set: { start: 1000, every: 4, growth: 'doppelt' as Growth, sb: 10, secs: 15 } },
  klassisch: { name: 'Klassisch', icon: '♠\uFE0E', hint: 'wie zu Hause', set: { start: 1500, every: 8, growth: 'normal' as Growth, sb: 10, secs: 30 } },
  lang: { name: 'Lang', icon: '🌙', hint: 'ganzer Abend', set: { start: 5000, every: 12, growth: 'normal' as Growth, sb: 25, secs: 30 } },
}
export type PresetKey = keyof typeof PRESETS

/** Kurz und lesbar für Lobby und Regeln */
export function describe(s: Partial<PokerSettings>, stake = 0): string[] {
  const l = s.levels ?? [], blind = (sb: number) => `${n(sb)}/${n(sb * 2)}`, bots = s.bots ?? 0
  return [
    s.format === 'cash' ? 'Cash Game' : 'Turnier',
    `${n(s.format === 'cash' && stake ? stake : s.start ?? 0)} Startchips`,
    l.length ? `Blinds ${blind(l[0])}` : '',
    (s.every ?? 0) > 0 && l.length > 1 ? `Blinds steigen alle ${s.every} ${s.unit === 'min' ? 'Minuten' : 'Hände'} (${l.slice(1, 4).map(blind).join(' › ')} …)` : 'Blinds bleiben gleich',
    s.ante ? 'Big-Blind-Ante' : '',
    s.limit === 'pl' ? 'Pot-Limit' : 'No-Limit',
    s.secs ? `${s.secs} Sekunden pro Zug` : 'Ohne Zeitlimit',
    s.format === 'cash' ? 'Nachkaufen jederzeit' : (s.rebuys ?? 0) > 0 ? `Nachkaufen ${s.rebuys! >= 99 ? 'beliebig oft' : `${s.rebuys}×`} bis Stufe ${s.rebuyLevels}` : '',
    s.format === 'cash' ? (s.maxHands ? `Schluss nach ${s.maxHands} Händen` : '') : s.payout === 3 ? 'Preise 50/30/20' : s.payout === 2 ? 'Preise 70/30' : 'Sieger bekommt alles',
    s.open === false ? 'Verlierer dürfen verdeckt wegwerfen' : 'Beim Showdown zeigen alle',
    bots ? `${bots} ${bots === 1 ? 'Bot' : 'Bots'} (${['leicht', 'normal', 'stark'][(s.botLevel ?? 2) - 1]})` : '',
  ].filter(Boolean)
}
const n = (x: number) => x.toLocaleString('de-DE')
