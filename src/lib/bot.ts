import { Category, Rules, Scores, bestCategory, potentials, CATEGORIES } from './scoring'

/** Welche Würfel soll der Bot halten? */
export function botHold(dice: number[], scores: Scores): boolean[] {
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
  const p = potentials(dice, scores, rules)
  return (p.kniffel ?? 0) > 0 || (p.largeStraight ?? 0) > 0 || ((p.fullHouse ?? 0) > 0 && scores.largeStraight !== undefined)
}

export function botPick(dice: number[], scores: Scores, rules: Rules): Category {
  const p = potentials(dice, scores, rules)
  const best = bestCategory(dice, scores, rules)!
  if ((p[best] ?? 0) > 0) return best
  // Streichen: möglichst billiges Feld opfern
  const order: Category[] = ['ones', 'kniffel', 'twos', 'largeStraight', 'threes', 'fourKind', 'smallStraight', 'fullHouse', 'threeKind', 'fours', 'chance', 'fives', 'sixes']
  return order.find((c) => scores[c] === undefined) ?? CATEGORIES.find((c) => scores[c] === undefined)!
}
