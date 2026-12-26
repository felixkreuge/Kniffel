import { describe, expect, it } from 'vitest'
import vectors from './vectors6.json'
import { botHold, botPick, botShouldStop } from './bot'
import { Category, Scores, SIX_RULES, DEFAULT_RULES, isComplete, kit, potentials, scoreForSix, totals } from './scoring'
import { isNewGame } from '../pages/match/types'
import { allDone, canExtra, enter, extra, newZettel, possible, undo } from './zettel'

describe('6er-Kniffel', () => {
  for (const v of vectors) it(`${v.dice.join('')} → ${v.cat} = ${v.expected}`, () => expect(scoreForSix(v.dice, v.cat as Category)).toBe(v.expected))
  it('23 Felder, Bonus 100 ab 84', () => {
    expect(kit(SIX_RULES).cats).toHaveLength(23)
    const s: Scores = { ones: 4, twos: 8, threes: 12, fours: 16, fives: 20, sixes: 24 }
    expect(totals(s, 0, SIX_RULES).total).toBe(184)
    expect(totals({ ...s, ones: 3 }, 0, SIX_RULES).bonus).toBe(0)
  })
  it('Bot spielt ein volles Spiel ordentlich', () => {
    let sum = 0
    const rnd = () => 1 + Math.floor(Math.random() * 6)
    for (let g = 0; g < 8; g++) {
      const s: Scores = {}
      while (!isComplete(s, SIX_RULES)) {
        let d = Array.from({ length: 6 }, rnd)
        for (let r = 1; r < 3 && !botShouldStop(d, s, SIX_RULES); r++) { const h = botHold(d, s, SIX_RULES); d = d.map((v, i) => (h[i] ? v : rnd())) }
        const c = botPick(d, s, SIX_RULES)
        s[c] = potentials(d, s, SIX_RULES)[c]!
      }
      sum += totals(s, 0, SIX_RULES).total
    }
    console.log('Bot-Schnitt 6er:', sum / 8)
    expect(sum / 8).toBeGreaterThan(200)
  }, 60_000)
})

describe('Zettel', () => {
  it('kennt die möglichen Punktzahlen', () => {
    expect(possible('fullHouse', DEFAULT_RULES)).toEqual([25])
    expect(possible('sixes', DEFAULT_RULES)).toEqual([6, 12, 18, 24, 30])
    expect(possible('threeKind', SIX_RULES)).toEqual([3, 6, 9, 12, 15, 18])
    expect(possible('kniffel', SIX_RULES)).toEqual([106, 112, 118, 124, 130, 136])
    expect(possible('under10', SIX_RULES)).toEqual([40])
    expect(possible('kniffel5', SIX_RULES)).toEqual([50])
    expect(possible('chance', DEFAULT_RULES)).toHaveLength(26)
  })
  const start = () => newZettel(false, true, [{ id: 'a', name: 'A', guest: false }, { id: 'g', name: 'Oma', guest: true }])
  it('nach dem Eintragen ist der Nächste dran, Korrektur bleibt stehen', () => {
    let z = enter(start(), 'fullHouse', 25)
    expect(z.cur).toBe(1)
    z = enter({ ...z, cur: 0 }, 'fullHouse', 0)
    expect(z.cur).toBe(0)
    expect(z.players[0].scores.fullHouse).toBe(0)
    z = undo(undo(z))
    expect(z.cur).toBe(0)
    expect(z.players[0].scores).toEqual({})
  })
  it('Extra-Kniffel nur mit 50 im Kniffel-Feld', () => {
    let z = start()
    expect(canExtra(z)).toBe(false)
    z = { ...enter(z, 'kniffel', 50), cur: 0 }
    z = extra(z)
    expect(z.players[0].bonus).toBe(100)
    expect(enter(z, 'kniffel', 0).players[0].bonus).toBe(0)
  })
  it('fertig, wenn alle Felder voll sind', () => {
    let z = start()
    while (!allDone(z)) z = enter(z, kit(z.rules).cats.find((c) => z.players[z.cur].scores[c] === undefined)!, 0)
    expect(z.players.every((p) => isComplete(p.scores))).toBe(true)
  })
})

describe('NEU-Schild', () => {
  const ago = (d: number) => ({ added: new Date(Date.now() - d * 86_400_000).toISOString() })
  it('verschwindet nach 14 Tagen', () => {
    expect(isNewGame(ago(13))).toBe(true)
    expect(isNewGame(ago(15))).toBe(false)
  })
})
