import { Category, Rules, Scores, bestCategory, potentials, CATEGORIES } from './scoring'

/** Welche Würfel soll der Bot halten? */
export function botHold(dice: number[], scores: Scores, rules?: Rules): boolean[] {
  if (rules?.variant === 'six') return sixHold(dice, scores, rules)
  const c = [0, 0, 0, 0, 0, 0, 0]
  dice.forEach((v) => c[v]++)
  const set = new Set(dice)
  const straightOpen = scores.largeStraight === undefined || scores.smallStraight === undefined
  // Straßen-Ansatz: 4 in Folge halten
  if (straightOpen) {
    for (const run of [[2, 3, 4, 5], [3, 4, 5, 6], [1, 2, 3, 4]]) {
      if (run.every((v) => set.has(v))) {
        const used = new Set<number>()
        return dice.map((v) => (run.includes(v) && !used.has(v) ? (used.add(v), true) : false))
      }
    }
  }
  // Full House fertig und offen → alles halten
  if (scores.fullHouse === undefined && c.includes(3) && c.includes(2)) return dice.map(() => true)
  // Sonst: häufigste Zahl (bei Gleichstand die höhere) halten
  let best = 6
  for (let v = 6; v >= 1; v--) if (c[v] > c[best]) best = v
  if (c[best] === 1) {
    // Nichts los: hohe Würfel für Chance/Pasch behalten
    return dice.map((v) => v >= 5)
  }
  return dice.map((v) => v === best)
}

/** Soll der Bot sofort eintragen? */
export function botShouldStop(dice: number[], scores: Scores, rules: Rules): boolean {
  if (rules.variant === 'six') return sixHold(dice, scores, rules).every(Boolean)
  const p = potentials(dice, scores, rules)
  return (p.kniffel ?? 0) > 0 || (p.largeStraight ?? 0) > 0 || ((p.fullHouse ?? 0) > 0 && scores.largeStraight !== undefined)
}

export function botPick(dice: number[], scores: Scores, rules: Rules): Category {
  if (rules.variant === 'six') return sixBest(dice, scores, rules).cat
  const p = potentials(dice, scores, rules)
  const best = bestCategory(dice, scores, rules)!
  if ((p[best] ?? 0) > 0) return best
  // Streichen: möglichst billiges Feld opfern
  const order: Category[] = ['ones', 'kniffel', 'twos', 'largeStraight', 'threes', 'fourKind', 'smallStraight', 'fullHouse', 'threeKind', 'fours', 'chance', 'fives', 'sixes']
  return order.find((c) => scores[c] === undefined) ?? CATEGORIES.find((c) => scores[c] === undefined)!
}

// ───────────── 6er-Kniffel ─────────────
/** Was ein Feld im Schnitt bringt – der Bot nimmt das Feld, das am meisten darüber liegt. */
const PAR: Partial<Record<Category, number>> = {
  ones: 3, twos: 6.5, threes: 10, fours: 13.5, fives: 17, sixes: 20.5,
  onePair: 10.5, twoPairs: 17, threePairs: 12, threeKind: 13, fourKind: 12, fiveKind: 8,
  smallStraight: 9, largeStraight: 12, fullStraight: 8, fullHouse: 16, villa: 9, tower: 9, chance: 23, kniffel: 8,
  under10: 9, over33: 9, kniffel5: 15,
}
/** Regeln v2: Pasch und Zwei Paare zählen alle Würfel, feste Werte sind höher, Superchance doppelt */
const PAR2: Partial<Record<Category, number>> = {
  ...PAR, twoPairs: 24, threePairs: 18, threeKind: 24, fourKind: 17, tower: 16, villa: 16, superChance: 48, under10: 10, over33: 10,
}
const PAR3: typeof PAR2 = { ...PAR2, smallStraight: 18, largeStraight: 24, fullStraight: 19, fullHouse: 21, kniffel: 5 }
/** v5: Straßen schon ab 4 bzw. 5 in Folge, also viel leichter */
const PAR5: typeof PAR2 = { ...PAR3, smallStraight: 26, largeStraight: 29 }
/** v6: 4 + 2 zählt auch als Drei Paare (SQL: kniffel_bot_six) */
const PAR6: typeof PAR2 = { ...PAR5, threePairs: 22 }
function sixBest(dice: number[], scores: Scores, rules: Rules): { cat: Category; val: number } {
  let best: { cat: Category; val: number } | null = null
  for (const [cat, pts] of Object.entries(potentials(dice, scores, rules)) as [Category, number][]) {
    const val = pts - (((rules.v ?? 0) >= 6 ? PAR6 : rules.v === 5 ? PAR5 : (rules.v ?? 0) >= 3 ? PAR3 : rules.v === 2 ? PAR2 : PAR)[cat] ?? 0)
    if (!best || val > best.val) best = { cat, val }
  }
  return best!
}
/** Alle Halte-Möglichkeiten kurz durchspielen (nur mit offenen Würfeln, kein Blick in die Zukunft). */
function sixHold(dice: number[], scores: Scores, rules: Rules, tries = 80): boolean[] {
  let best = dice.map(() => true)
  let bestVal = sixBest(dice, scores, rules).val
  const seen = new Set<string>()
  for (let mask = 0; mask < 63; mask++) {
    const h = dice.map((_, i) => !!(mask & (1 << i)))
    const key = dice.filter((_, i) => h[i]).sort().join('')
    if (seen.has(key)) continue
    seen.add(key)
    let sum = 0
    for (let t = 0; t < tries; t++) sum += sixBest(dice.map((v, i) => (h[i] ? v : 1 + Math.floor(Math.random() * 6))), scores, rules).val
    if (sum / tries > bestVal) { bestVal = sum / tries; best = h }
  }
  return best
}
