// Kniffel-Regeln. Wird 1:1 in supabase/migrations (kniffel_score) gespiegelt.

export type Category =
  | 'ones' | 'twos' | 'threes' | 'fours' | 'fives' | 'sixes'
  | 'threeKind' | 'fourKind' | 'fullHouse' | 'smallStraight' | 'largeStraight' | 'kniffel' | 'chance'

export const UPPER: Category[] = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes']
export const LOWER: Category[] = ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'kniffel', 'chance']
export const CATEGORIES: Category[] = [...UPPER, ...LOWER]

export const LABELS: Record<Category, string> = {
  ones: 'Einser', twos: 'Zweier', threes: 'Dreier', fours: 'Vierer', fives: 'Fünfer', sixes: 'Sechser',
  threeKind: 'Dreierpasch', fourKind: 'Viererpasch', fullHouse: 'Full House',
  smallStraight: 'Kleine Straße', largeStraight: 'Große Straße', kniffel: 'Kniffel', chance: 'Chance',
}

export const HINTS: Record<Category, string> = {
  ones: 'Summe der 1er', twos: 'Summe der 2er', threes: 'Summe der 3er', fours: 'Summe der 4er',
  fives: 'Summe der 5er', sixes: 'Summe der 6er', threeKind: '3 gleiche · Summe aller', fourKind: '4 gleiche · Summe aller',
  fullHouse: '3 + 2 gleiche · 25', smallStraight: '4 in Folge · 30', largeStraight: '5 in Folge · 40',
  kniffel: '5 gleiche · 50', chance: 'Summe aller',
}

export interface Rules {
  /** Jeder weitere Kniffel bringt +100, wenn das Kniffel-Feld mit 50 belegt ist */
  extraBonus: boolean
  /** Weiterer Kniffel zählt als Joker für Full House / Straßen (volle Punkte) */
  joker: boolean
}
export const DEFAULT_RULES: Rules = { extraBonus: true, joker: true }

export type Scores = Partial<Record<Category, number>>

export const UPPER_BONUS_THRESHOLD = 63
export const UPPER_BONUS = 35
export const EXTRA_KNIFFEL_BONUS = 100

const sum = (d: number[]) => d.reduce((a, b) => a + b, 0)
const counts = (d: number[]) => {
  const c = [0, 0, 0, 0, 0, 0, 0]
  d.forEach((v) => c[v]++)
  return c
}
export const isKniffel = (d: number[]) => d.length === 5 && d.every((v) => v === d[0] && v >= 1)

function hasRun(d: number[], len: number) {
  const s = new Set(d)
  for (let start = 1; start + len - 1 <= 6; start++) {
    let ok = true
    for (let i = 0; i < len; i++) if (!s.has(start + i)) ok = false
    if (ok) return true
  }
  return false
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
  return rules.extraBonus && isKniffel(dice) && scores.kniffel === 50 ? EXTRA_KNIFFEL_BONUS : 0
}

export function potentials(dice: number[], scores: Scores, rules: Rules): Partial<Record<Category, number>> {
  const j = jokerActive(dice, scores, rules)
  const out: Partial<Record<Category, number>> = {}
  for (const cat of CATEGORIES) if (scores[cat] === undefined) out[cat] = scoreFor(dice, cat, j)
  return out
}

export function totals(scores: Scores, kniffelBonus = 0) {
  const upper = UPPER.reduce((a, c) => a + (scores[c] ?? 0), 0)
  const bonus = upper >= UPPER_BONUS_THRESHOLD ? UPPER_BONUS : 0
  const lower = LOWER.reduce((a, c) => a + (scores[c] ?? 0), 0)
  return { upper, bonus, lower, kniffelBonus, total: upper + bonus + lower + kniffelBonus }
}

export const isComplete = (scores: Scores) => CATEGORIES.every((c) => scores[c] !== undefined)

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
