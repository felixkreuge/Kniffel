import { describe, expect, it } from 'vitest'
import vectors from './vectors.json'
import {
  Category, CATEGORIES, DEFAULT_RULES, bestCategory, extraBonusFor, newRules, isComplete, jokerActive, potentials, scoreFor, totals,
} from './scoring'

describe('scoreFor', () => {
  for (const v of vectors) {
    it(`${v.dice.join('')} → ${v.cat}${v.joker ? ' (Joker)' : ''} = ${v.expected}`, () => {
      expect(scoreFor(v.dice, v.cat as Category, v.joker)).toBe(v.expected)
    })
  }
  it('ungültige Würfel geben 0', () => {
    expect(scoreFor([0, 1, 2, 3, 4], 'chance')).toBe(0)
    expect(scoreFor([1, 2, 3], 'chance')).toBe(0)
  })
})

describe('totals', () => {
  it('Bonus ab genau 63', () => {
    const s = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }
    expect(totals(s)).toMatchObject({ upper: 63, bonus: 35, total: 98 })
  })
  it('kein Bonus bei 62', () => {
    const s = { ones: 2, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }
    expect(totals(s).bonus).toBe(0)
  })
  it('Maximalpunktzahl ohne Extra-Kniffel = 375', () => {
    const s = { ones: 5, twos: 10, threes: 15, fours: 20, fives: 25, sixes: 30, threeKind: 30, fourKind: 30,
      fullHouse: 25, smallStraight: 30, largeStraight: 40, kniffel: 50, chance: 30 }
    expect(totals(s).total).toBe(375)
    expect(isComplete(s)).toBe(true)
  })
})

describe('Extra-Kniffel & Joker', () => {
  it('Joker nur aktiv, wenn Kniffel-Feld belegt', () => {
    expect(jokerActive([4, 4, 4, 4, 4], {}, DEFAULT_RULES)).toBe(false)
    expect(jokerActive([4, 4, 4, 4, 4], { kniffel: 0 }, DEFAULT_RULES)).toBe(true)
    expect(jokerActive([4, 4, 4, 4, 4], { kniffel: 50 }, { extraBonus: true, joker: false })).toBe(false)
  })
  it('+100 nur wenn Kniffel mit 50 belegt', () => {
    expect(extraBonusFor([2, 2, 2, 2, 2], { kniffel: 50 }, DEFAULT_RULES)).toBe(50)
    expect(extraBonusFor([2, 2, 2, 2, 2], { kniffel: 50 }, { extraBonus: true, joker: true })).toBe(100) // Partie von vor 2027
    const [on, off] = [newRules(true, true), newRules(true, false)]
    expect(extraBonusFor([3, 3, 3, 3, 3, 3], { kniffel: 75, kniffel5: 50 }, on)).toBe(75)
    expect(extraBonusFor([3, 3, 3, 3, 3, 3], { kniffel: 75 }, off)).toBe(0)
    expect(extraBonusFor([3, 3, 3, 3, 3, 3], { kniffel: 0, kniffel5: 50 }, on)).toBe(0)
    expect(extraBonusFor([3, 3, 3, 3, 3, 1], { kniffel: 75, kniffel5: 50 }, on)).toBe(0) // 5 Gleiche nie
    expect(extraBonusFor([2, 2, 2, 2, 2], { kniffel: 0 }, DEFAULT_RULES)).toBe(0)
    expect(extraBonusFor([2, 2, 2, 2, 2], { kniffel: 50 }, { extraBonus: false, joker: true })).toBe(0)
  })
  it('potentials enthält nur offene Felder', () => {
    const p = potentials([1, 2, 3, 4, 5], { ones: 1, largeStraight: 40 }, DEFAULT_RULES)
    expect(p.ones).toBeUndefined()
    expect(p.largeStraight).toBeUndefined()
    expect(p.smallStraight).toBe(30)
    expect(Object.keys(p)).toHaveLength(CATEGORIES.length - 2)
  })
})

describe('bestCategory', () => {
  it('nimmt Kniffel bei 5 gleichen', () => {
    expect(bestCategory([6, 6, 6, 6, 6], {}, DEFAULT_RULES)).toBe('kniffel')
  })
  it('nimmt große Straße', () => {
    expect(bestCategory([2, 3, 4, 5, 6], {}, DEFAULT_RULES)).toBe('largeStraight')
  })
  it('liefert null wenn alles voll', () => {
    const full = Object.fromEntries(CATEGORIES.map((c) => [c, 0]))
    expect(bestCategory([1, 2, 3, 4, 5], full, DEFAULT_RULES)).toBeNull()
  })
})
