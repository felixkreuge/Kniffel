// Kniffel-Regeln (klassisch + 6er). Wird 1:1 in supabase/migrations (kniffel_score) gespiegelt.

export type Category =
  | 'ones' | 'twos' | 'threes' | 'fours' | 'fives' | 'sixes'
  | 'threeKind' | 'fourKind' | 'fullHouse' | 'smallStraight' | 'largeStraight' | 'kniffel' | 'chance'
  // nur 6er-Kniffel
  | 'onePair' | 'twoPairs' | 'threePairs' | 'fiveKind' | 'fullStraight' | 'villa' | 'tower' | 'under10' | 'over33' | 'kniffel5'
  | 'superChance'

export const UPPER: Category[] = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes']
export const LOWER: Category[] = ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'kniffel', 'chance']
export const CATEGORIES: Category[] = [...UPPER, ...LOWER]

const LABELS: Partial<Record<Category, string>> = {
  ones: 'Einser', twos: 'Zweier', threes: 'Dreier', fours: 'Vierer', fives: 'Fünfer', sixes: 'Sechser',
  threeKind: 'Dreierpasch', fourKind: 'Viererpasch', fullHouse: 'Full House',
  smallStraight: 'Kleine Straße', largeStraight: 'Große Straße', kniffel: 'Kniffel', chance: 'Chance',
}

const HINTS: Partial<Record<Category, string>> = {
  ones: 'Summe der 1er', twos: 'Summe der 2er', threes: 'Summe der 3er', fours: 'Summe der 4er',
  fives: 'Summe der 5er', sixes: 'Summe der 6er', threeKind: '3 gleiche · Summe aller', fourKind: '4 gleiche · Summe aller',
  fullHouse: '3 + 2 gleiche · 25', smallStraight: '4 in Folge · 30', largeStraight: '5 in Folge · 40',
  kniffel: '5 gleiche · 50', chance: 'Summe aller',
}

export interface Rules {
  /** Jeder weitere Kniffel bringt Punkte extra (xb), wenn das Kniffel-Feld voll gewertet ist. Beim 6er zählen nur 6 Gleiche */
  extraBonus: boolean
  /** Punkte pro weiterem Kniffel: klassisch 50, 6er 75. Fehlt es, ist die Partie von vor dem 01.01.2027: dort +100 */
  xb?: 50 | 75
  /** Weiterer Kniffel zählt als Joker für Full House / Straßen (volle Punkte) */
  joker: boolean
  /** 'six' = 6er-Kniffel mit 6 Würfeln, sonst klassisch */
  variant?: 'six'
  /** Regel-Version vom 6er: 6 = aktuell (22 Felder, Straßen 30/40/50 aus 4/5/6 in Folge, Full House 25, 6er-Kniffel 75, Bonus 45, Paare dürfen gleich sein).
   *  5 = bis 02.01.2027 (Paare nur aus verschiedenen Zahlen),
   *  4 = bis 01.01.2027 (Straßen nur 1–5 und 2–6), 3 = nur 31.12.2026 (dazu Bonus 100),
   *  2 = nur 30./31.12.2026, ohne = davor.
   *  Alte Partien laufen mit ihren Regeln weiter */
  v?: 2 | 3 | 4 | 5 | 6
  /** Punktestand für alle in der Runde geheim, bis alle fertig sind. Stellt der Ersteller ein */
  secret?: boolean
}
export type RuleKind = Pick<Rules, 'variant' | 'v'>
export const DEFAULT_RULES: Rules = { extraBonus: true, joker: true, xb: 50 }
export const SIX_RULES: Rules = { extraBonus: false, joker: false, variant: 'six', v: 6 }
/** Regeln für eine neue Partie */
export const newRules = (six: boolean, extraBonus: boolean, joker = true): Rules =>
  six ? (extraBonus ? { ...SIX_RULES, extraBonus, xb: 75 } : SIX_RULES) : { ...DEFAULT_RULES, extraBonus, joker }
/** Punkte pro weiterem Kniffel, 0 = aus (SQL: kniffel_xpts) */
export const extraPts = (r: Rules) => (r.extraBonus ? r.xb ?? 100 : 0)
/** So viel muss im Kniffel-Feld stehen, damit weitere zählen (SQL: kniffel_xbase) */
export const extraBase = (r: RuleKind) => (r.variant === 'six' ? 75 : 50)

export type Scores = Partial<Record<Category, number>>

export const UPPER_BONUS_THRESHOLD = 63
export const UPPER_BONUS = 35

const sum = (d: number[]) => d.reduce((a, b) => a + b, 0)
const counts = (d: number[]) => {
  const c = [0, 0, 0, 0, 0, 0, 0]
  d.forEach((v) => c[v]++)
  return c
}
export const isKniffel = (d: number[]) => (d.length === 5 || d.length === 6) && d.every((v) => v === d[0] && v >= 1)

function hasRun(d: number[], len: number) {
  const s = new Set(d)
  for (let start = 1; start + len - 1 <= 6; start++) {
    let ok = true
    for (let i = 0; i < len; i++) if (!s.has(start + i)) ok = false
    if (ok) return true
  }
  return false
}

const LOWER_SIX: Category[] = ['twoPairs', 'threePairs', 'threeKind', 'fourKind', 'fullHouse', 'tower', 'villa',
  'smallStraight', 'largeStraight', 'fullStraight', 'chance', 'superChance', 'under10', 'over33', 'kniffel5', 'kniffel']
const LOWER_SIX_OLD: Category[] = ['onePair', 'twoPairs', 'threePairs', 'threeKind', 'fourKind', 'fiveKind',
  'smallStraight', 'largeStraight', 'fullStraight', 'fullHouse', 'villa', 'tower', 'chance', 'under10', 'over33', 'kniffel5', 'kniffel']

export interface Kit {
  dice: number
  cats: Category[]
  lower: Category[]
  threshold: number
  bonus: number
  labels: Partial<Record<Category, string>>
  hints: Partial<Record<Category, string>>
}
const CLASSIC: Kit = { dice: 5, cats: CATEGORIES, lower: LOWER, threshold: UPPER_BONUS_THRESHOLD, bonus: UPPER_BONUS, labels: LABELS, hints: HINTS }
const SIX_LABELS: Kit['labels'] = { ...LABELS, onePair: 'Ein Paar', twoPairs: 'Zwei Paare', threePairs: 'Drei Paare', fiveKind: 'Fünferpasch',
  fullStraight: 'Autobahn', villa: 'Zwei Drillinge', tower: 'Großes Full House',
  under10: 'Unter 10', over33: 'Über 33', kniffel5: 'Kniffel', kniffel: '6er-Kniffel' }
/** Alte 6er-Regeln, nur noch für bereits begonnene Partien und Zettel */
const SIX_OLD: Kit = {
  dice: 6, cats: [...UPPER, ...LOWER_SIX_OLD], lower: LOWER_SIX_OLD, threshold: 84, bonus: 100, labels: SIX_LABELS,
  hints: { ...HINTS, onePair: 'höchstes Paar · Summe der 2', twoPairs: '2 + 2 · Summe der 4', threePairs: '2 + 2 + 2 · Summe aller',
    threeKind: '3 gleiche · Summe der 3', fourKind: '4 gleiche · Summe der 4', fiveKind: '5 gleiche · Summe der 5',
    smallStraight: '1-2-3-4-5 · 15', largeStraight: '2-3-4-5-6 · 20', fullStraight: '1-2-3-4-5-6 · 21',
    fullHouse: '3 + 2 · Summe der 5', villa: '3 + 3 · Summe aller', tower: '4 + 2 · Summe aller',
    under10: 'alle zusammen höchstens 9 · 40', over33: 'alle zusammen mindestens 34 · 40',
    kniffel5: '5 gleiche · 50', kniffel: '6 gleiche · Summe aller + 100' },
}
const SIX: Kit = {
  dice: 6, cats: [...UPPER, ...LOWER_SIX], lower: LOWER_SIX, threshold: 73, bonus: 100,
  labels: { ...SIX_LABELS, superChance: 'Superchance', under10: '10 oder weniger', over33: '33 oder mehr' },
  hints: { ...SIX_OLD.hints, twoPairs: '2 + 2 · Summe aller', threePairs: '2 + 2 + 2 · 35', threeKind: '3 gleiche · Summe aller', fourKind: '4 gleiche · Summe aller',
    tower: '4 + 2 · 40', villa: '3 + 3 · 45', superChance: 'Summe aller × 2', under10: 'alle zusammen höchstens 10 · 40', over33: 'alle zusammen mindestens 33 · 40' },
}
const SIX3: Kit = { ...SIX, hints: { ...SIX.hints, smallStraight: '1-2-3-4-5 · 30', largeStraight: '2-3-4-5-6 · 40', fullStraight: '1-2-3-4-5-6 · 50',
  fullHouse: '3 + 2 · 25', kniffel: '6 gleiche · 75' } }
const SIX4: Kit = { ...SIX3, bonus: 45 }
const SIX5: Kit = { ...SIX4, hints: { ...SIX4.hints, smallStraight: '4 in Folge · 30', largeStraight: '5 in Folge · 40', fullStraight: '6 in Folge · 50' } }
const SIX6: Kit = { ...SIX5, hints: { ...SIX5.hints, twoPairs: '2 + 2 oder 4 gleiche · Summe aller', threePairs: '2 + 2 + 2 oder 4 + 2 · 35' } }
/** Alles, was sich zwischen klassischem und 6er-Kniffel unterscheidet */
export const kit = (r?: RuleKind | null): Kit => (r?.variant !== 'six' ? CLASSIC : (r.v ?? 0) >= 6 ? SIX6 : r.v === 5 ? SIX5 : r.v === 4 ? SIX4 : r.v === 3 ? SIX3 : r.v === 2 ? SIX : SIX_OLD)
export const noHold = (r?: RuleKind | null): boolean[] => Array(kit(r).dice).fill(false)
export const noDice = (r?: RuleKind | null): number[] => Array(kit(r).dice).fill(0)

/** Punkte im 6er-Kniffel nach den alten Regeln. Wird 1:1 in SQL (kniffel6_score) gespiegelt. */
export function scoreForSix(dice: number[], cat: Category): number {
  if (dice.length !== 6 || dice.some((v) => v < 1 || v > 6)) return 0
  const c = counts(dice)
  const up = UPPER.indexOf(cat)
  if (up >= 0) return c[up + 1] * (up + 1)
  /** Zahlen mit mindestens n Gleichen, höchste zuerst */
  const atLeast = (n: number) => [6, 5, 4, 3, 2, 1].filter((v) => c[v] >= n)
  const kind = (n: number) => (atLeast(n)[0] ?? 0) * n
  const pairs = atLeast(2)
  switch (cat) {
    case 'onePair': return kind(2)
    case 'twoPairs': return pairs.length >= 2 ? (pairs[0] + pairs[1]) * 2 : 0
    case 'threePairs': return pairs.length === 3 ? sum(dice) : 0
    case 'threeKind': return kind(3)
    case 'fourKind': return kind(4)
    case 'fiveKind': return kind(5)
    case 'smallStraight': return [1, 2, 3, 4, 5].every((v) => c[v]) ? 15 : 0
    case 'largeStraight': return [2, 3, 4, 5, 6].every((v) => c[v]) ? 20 : 0
    case 'fullStraight': return [1, 2, 3, 4, 5, 6].every((v) => c[v]) ? 21 : 0
    case 'fullHouse': {
      const t = atLeast(3)[0]
      const p = pairs.find((v) => v !== t)
      return t && p ? t * 3 + p * 2 : 0
    }
    case 'villa': return atLeast(3).length === 2 ? sum(dice) : 0
    case 'tower': return atLeast(4).length === 1 && pairs.length === 2 ? sum(dice) : 0
    case 'kniffel': return kind(6) ? sum(dice) + 100 : 0
    case 'kniffel5': return kind(5) ? 50 : 0
    case 'under10': return sum(dice) < 10 ? 40 : 0
    case 'over33': return sum(dice) > 33 ? 40 : 0
    case 'chance': return sum(dice)
  }
  return 0
}

/** Punkte im 6er-Kniffel (Regeln v = 2). Wird 1:1 in SQL (kniffel6_score2) gespiegelt. */
export function scoreForSix2(dice: number[], cat: Category): number {
  const old = scoreForSix(dice, cat)
  if (dice.length !== 6 || dice.some((v) => v < 1 || v > 6)) return 0
  const max = Math.max(...counts(dice))
  switch (cat) {
    case 'twoPairs': return old ? sum(dice) : 0
    case 'threeKind': return max >= 3 ? sum(dice) : 0
    case 'fourKind': return max >= 4 ? sum(dice) : 0
    case 'threePairs': return old ? 35 : 0
    case 'tower': return old ? 40 : 0
    case 'villa': return old ? 45 : 0
    case 'superChance': return sum(dice) * 2
    case 'under10': return sum(dice) <= 10 ? 40 : 0
    case 'over33': return sum(dice) >= 33 ? 40 : 0
  }
  return old
}

/** Feste Punkte der aktuellen Regeln, der Rest ist wie v2 */
export const FIXED3: Partial<Record<Category, number>> = { smallStraight: 30, largeStraight: 40, fullStraight: 50, fullHouse: 25, kniffel: 75 }
/** Punkte im 6er-Kniffel (v = 3 und 4). Wird 1:1 in SQL (kniffel6_score3) gespiegelt. */
export function scoreForSix3(dice: number[], cat: Category): number {
  const v2 = scoreForSix2(dice, cat)
  return v2 > 0 ? FIXED3[cat] ?? v2 : 0
}

/** Punkte im 6er-Kniffel (v = 5): Kleine Straße 4, Große Straße 5 in Folge. Wird 1:1 in SQL (kniffel6_score5) gespiegelt. */
export function scoreForSix5(dice: number[], cat: Category): number {
  if (cat !== 'smallStraight' && cat !== 'largeStraight') return scoreForSix3(dice, cat)
  return dice.length === 6 && dice.every((v) => v >= 1 && v <= 6) && hasRun(dice, cat === 'smallStraight' ? 4 : 5) ? FIXED3[cat]! : 0
}

/** Punkte im 6er-Kniffel (v = 6): Paare dürfen gleich sein, vier Gleiche = zwei Paare. Wird 1:1 in SQL (kniffel6_score6) gespiegelt. */
export function scoreForSix6(dice: number[], cat: Category): number {
  if (cat !== 'twoPairs' && cat !== 'threePairs') return scoreForSix5(dice, cat)
  if (dice.length !== 6 || dice.some((v) => v < 1 || v > 6)) return 0
  const pairs = sum(counts(dice).map((n) => Math.floor(n / 2)))
  return cat === 'threePairs' ? (pairs >= 3 ? 35 : 0) : pairs >= 2 ? sum(dice) : 0
}

/** Joker aktiv? = Kniffel gewürfelt, Kniffel-Feld schon belegt, Joker-Regel an */
export function jokerActive(dice: number[], scores: Scores, rules: Rules) {
  return rules.joker && isKniffel(dice) && scores.kniffel !== undefined
}

/** Punkte, die `dice` in `cat` bringen würden (ohne Bonus). */
export function scoreFor(dice: number[], cat: Category, joker = false): number {
  if (dice.length !== 5 || dice.some((v) => v < 1 || v > 6)) return 0
  const c = counts(dice)
  const max = Math.max(...c)
  const upperIdx = UPPER.indexOf(cat)
  if (upperIdx >= 0) return c[upperIdx + 1] * (upperIdx + 1)
  switch (cat) {
    case 'threeKind': return max >= 3 ? sum(dice) : 0
    case 'fourKind': return max >= 4 ? sum(dice) : 0
    case 'fullHouse': return (c.includes(3) && c.includes(2)) || joker ? 25 : 0
    case 'smallStraight': return hasRun(dice, 4) || joker ? 30 : 0
    case 'largeStraight': return hasRun(dice, 5) || joker ? 40 : 0
    case 'kniffel': return max === 5 ? 50 : 0
    case 'chance': return sum(dice)
  }
  return 0
}

/** Bonus, den ein Eintrag zusätzlich auslöst (Extra-Kniffel). */
export function extraBonusFor(dice: number[], scores: Scores, rules: Rules) {
  return isKniffel(dice) && scores.kniffel === extraBase(rules) ? extraPts(rules) : 0
}

/** Punkte nach den Regeln der Partie (klassisch oder 6er) */
export const pointsFor = (dice: number[], cat: Category, rules: Rules, joker = false) =>
  rules.variant !== 'six' ? scoreFor(dice, cat, joker) : (rules.v ?? 0) >= 6 ? scoreForSix6(dice, cat) : rules.v === 5 ? scoreForSix5(dice, cat) : (rules.v ?? 0) >= 3 ? scoreForSix3(dice, cat) : rules.v === 2 ? scoreForSix2(dice, cat) : scoreForSix(dice, cat)

export function potentials(dice: number[], scores: Scores, rules: Rules): Partial<Record<Category, number>> {
  const j = jokerActive(dice, scores, rules)
  const out: Partial<Record<Category, number>> = {}
  for (const cat of kit(rules).cats) if (scores[cat] === undefined) out[cat] = pointsFor(dice, cat, rules, j)
  return out
}

export function totals(scores: Scores, kniffelBonus = 0, rules?: RuleKind) {
  const k = kit(rules)
  const upper = UPPER.reduce((a, c) => a + (scores[c] ?? 0), 0)
  const bonus = upper >= k.threshold ? k.bonus : 0
  const lower = k.lower.reduce((a, c) => a + (scores[c] ?? 0), 0)
  return { upper, bonus, lower, kniffelBonus, total: upper + bonus + lower + kniffelBonus }
}

export const isComplete = (scores: Scores, rules?: RuleKind) => kit(rules).cats.every((c) => scores[c] !== undefined)

/** Beste offene Kategorie (für Vorschlag / Bot). */
export function bestCategory(dice: number[], scores: Scores, rules: Rules): Category | null {
  const p = potentials(dice, scores, rules)
  let best: Category | null = null
  let bestVal = -1
  for (const cat of CATEGORIES) {
    const v = p[cat]
    if (v === undefined) continue
    // Oben leicht bevorzugen, wenn Bonus-Pace stimmt
    const idx = UPPER.indexOf(cat)
    const weighted = idx >= 0 ? v + (v >= (idx + 1) * 3 ? 6 : 0) : cat === 'chance' ? v - 8 : v
    if (weighted > bestVal) { bestVal = weighted; best = cat }
  }
  return best
}
