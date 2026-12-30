import { Category, UPPER, kit, RuleKind } from '../../lib/scoring'

/** Feldarten mit eigener Farbe. Rot bleibt frei, das heißt immer „gestrichen“. */
export interface Group { id: string; cats: Category[]; open: string; bar: string; text: string; cell: string }
const GROUPS: Group[] = [
  { id: 'upper', cats: UPPER, open: 'bg-hertha-light/45 ring-hertha-light', bar: 'bg-hertha-light', text: 'text-hertha-light', cell: 'bg-hertha-light/40' },
  { id: 'pairs', cats: ['onePair', 'twoPairs', 'threePairs', 'threeKind', 'fourKind', 'fiveKind', 'villa'], open: 'bg-win/25 ring-win/70', bar: 'bg-win', text: 'text-win', cell: 'bg-win/25' },
  { id: 'house', cats: ['fullHouse', 'tower'], open: 'bg-orange/30 ring-orange/80', bar: 'bg-orange', text: 'text-orange', cell: 'bg-orange/30' },
  { id: 'straight', cats: ['smallStraight', 'largeStraight', 'fullStraight'], open: 'bg-cyan/25 ring-cyan/70', bar: 'bg-cyan', text: 'text-cyan', cell: 'bg-cyan/25' },
  { id: 'chance', cats: ['chance', 'superChance', 'under10', 'over33'], open: 'bg-violet/30 ring-violet/80', bar: 'bg-violet', text: 'text-violet', cell: 'bg-violet/30' },
  { id: 'kniffel', cats: ['kniffel5', 'kniffel'], open: 'btn-gold ring-gold', bar: 'bg-gold', text: 'text-gold', cell: 'bg-gold/35' },
]
/** Gruppen einer Partie, nur mit Feldern, die es dort gibt. Die erste ist der obere Block. */
export const groupsOf = (r: RuleKind): Group[] => {
  const { cats } = kit(r)
  return GROUPS.map((g) => ({ ...g, cats: g.cats.filter((c) => cats.includes(c)) })).filter((g) => g.cats.length)
}
