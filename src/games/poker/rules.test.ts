import { describe, expect, it } from 'vitest'
import { RANKING, best5, catOf, chances, coreCards, handName, makeLevels, score } from './rules'
import vectors from './vectors.json'

/** „Ah Kd 10c“ → Karten */
export const K = (s: string) => s.split(' ').map((x) => 's h d c'.split(' ').indexOf(x.slice(-1)) * 13 + ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(x.slice(0, -1)))

describe('Poker-Blattwertung', () => {
  it.each([
    ['Ah Kh Qh Jh 10h 2c 3d', 'Royal Flush'],
    ['5s 4s 3s 2s As Kd Kh', 'Straight Flush bis 5'],
    ['9c 9d 9h 9s Kd Kh 2c', 'Vierling Neunen'],
    ['9c 9d 9h Ks Kd Kh 2c', 'Full House, Könige und Neunen'],
    ['9c 9d 4h 4s Kd Kh Kc', 'Full House, Könige und Neunen'],
    ['Ah 9h 7h 3h 2h Kd Qc', 'Flush, Ass hoch'],
    ['Ad 2c 3h 4s 5d Kd Kh', 'Straße bis 5'],
    ['Ad Kc Qh Js 10d 2d 2h', 'Straße bis Ass'],
    ['7d 7c 7h As Jd 2d 4h', 'Drilling Siebenen'],
    ['7d 7c Ah As Jd Jc 4h', 'Zwei Paare, Asse und Buben'],
    ['7d 7c Ah Qs Jd 2c 4h', 'Paar Siebenen'],
    ['7d 9c Ah Qs Jd 2c 4h', 'Ass hoch'],
    ['Kd Ac 2h 3s 4d 9c 8h', 'Ass hoch'], // keine Straße übers Ass hinaus
  ])('%s = %s', (cards, name) => expect(handName(score(K(cards)))).toBe(name))

  it('Beikarten entscheiden, die sechste Karte nicht', () => {
    expect(score(K('Ah Ad Kc 9s 4d 3c 2h'))).toBeGreaterThan(score(K('As Ac Qc 9s 4d 3c 2h')))
    expect(score(K('Ah Ad Kc 9s 7d 3c 2h'))).toBe(score(K('As Ac Kd 9c 7h 4c 2s')))
    expect(score(K('Kh Kd Qc Qs 9d 9c 2h'))).toBe(score(K('Kh Kd Qc Qs 9d 3c 2h')))
  })
  it('Übersicht ist richtig sortiert', () => {
    expect(RANKING.map((r) => catOf(score(r.cards)))).toEqual(RANKING.map((r) => r.cat))
    const s = RANKING.map((r) => score(r.cards)); expect([...s].sort((a, b) => b - a)).toEqual(s)
  })
  it('hebt die richtigen Karten hervor', () => {
    expect(best5(K('Ah 9h 7h 3h 2h Kd Qc')).sort()).toEqual(K('Ah 9h 7h 3h 2h').sort())
    expect(coreCards(K('7d 7c Ah As Jd Qc 4h')).sort()).toEqual(K('7d 7c Ah As').sort())
  })
  it('Vektoren (auch gegen SQL geprüft)', () => { for (const v of vectors) expect(score(v.c)).toBe(v.s) })
  it('Gewinnchancen', () => {
    const [a, b] = chances([K('Ah Ad'), K('Kh Kd')], [], 4000)
    expect(a).toBeGreaterThan(0.77); expect(a).toBeLessThan(0.86); expect(a + b).toBeCloseTo(1)
    expect(chances([K('Ah Ad'), K('Kh Kd')], K('2c 7d 9s 3h'))[1]).toBeCloseTo(2 / 44)
  })
  it('Blindplan steigt mit runden Chips', () => {
    expect(makeLevels(25, 'doppelt', 1500).slice(0, 4)).toEqual([25, 50, 100, 200])
    for (const g of ['sanft', 'normal', 'doppelt'] as const) for (const sb of [1, 5, 10, 25, 50, 100]) {
      const l = makeLevels(sb, g, 5000)
      expect(l.every((x, i) => Number.isInteger(x) && (i === 0 || x > l[i - 1]) && x % (sb % 25 === 0 ? 25 : sb % 5 === 0 ? 5 : 1) === 0)).toBe(true)
    }
  })
})
