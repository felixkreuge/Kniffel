import { describe, expect, it } from 'vitest'
import { levelFor, levelProgress, xpForLevel } from './levels'

describe('Level', () => {
  it('stimmt mit SQL-Kurve überein', () => {
    expect([0, 199, 200, 599, 600, 1199, 1200].map(levelFor)).toEqual([1, 1, 2, 2, 3, 3, 4])
    for (let l = 1; l < 40; l++) {
      expect(levelFor(xpForLevel(l))).toBe(l)
      expect(levelFor(xpForLevel(l + 1) - 1)).toBe(l)
    }
  })
  it('Fortschritt', () => {
    expect(levelProgress(400)).toMatchObject({ level: 2, into: 200, need: 400, pct: 0.5 })
  })
})
