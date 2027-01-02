import { describe, expect, it } from 'vitest'
import vectors from './vectors6.json'
import vectors2 from './vectors6v2.json'
import vectors3 from './vectors6v3.json'
import vectors5 from './vectors6v5.json'
import vectors6 from './vectors6v6.json'
import { botHold, botPick, botShouldStop } from './bot'
import { Category, Scores, SIX_RULES, DEFAULT_RULES, isComplete, kit, newRules, potentials, scoreForSix, scoreForSix2, scoreForSix3, scoreForSix5, scoreForSix6, totals, Rules } from './scoring'
import { ZRow, Zettel, allDone, applyOp, canExtra, enter, extra, inFilter, mergeRow, newZettel, possible, rangeText, undo, rename, upgrade } from './zettel'
import { groupsOf } from '../pages/zettel/groups'
import { readStore } from './zettelStore'

const OLD_SIX: Rules = { extraBonus: false, joker: false, variant: 'six' }
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

describe('6er-Kniffel', () => {
  for (const v of vectors) it(`${v.dice.join('')} → ${v.cat} = ${v.expected}`, () => expect(scoreForSix(v.dice, v.cat as Category)).toBe(v.expected))
  for (const v of vectors3) it(`v3 ${v.dice.join('')} → ${v.cat} = ${v.expected}`, () => expect(scoreForSix3(v.dice, v.cat as Category)).toBe(v.expected))
  for (const v of vectors5) it(`v5 ${v.dice.join('')} → ${v.cat} = ${v.expected}`, () => expect(scoreForSix5(v.dice, v.cat as Category)).toBe(v.expected))
  for (const v of vectors6) it(`v6 ${v.dice.join('')} → ${v.cat} = ${v.expected}`, () => expect(scoreForSix6(v.dice, v.cat as Category)).toBe(v.expected))
  for (const v of vectors2) it(`v2 ${v.dice.join('')} → ${v.cat} = ${v.expected}`, () => expect(scoreForSix2(v.dice, v.cat as Category)).toBe(v.expected))
  it('v5: Kleine Straße schon aus vier Würfeln, Große aus fünf, alte Partien bleiben', () => {
    const p = (d: number[], r: Rules = SIX_RULES) => { const x = potentials(d, {}, r); return [x.smallStraight, x.largeStraight, x.fullStraight] }
    expect(p([1, 2, 3, 4, 4, 6])).toEqual([30, 0, 0])
    expect(p([3, 4, 5, 6, 6, 6])).toEqual([30, 0, 0])
    expect(p([1, 2, 3, 5, 6, 6])).toEqual([0, 0, 0])
    expect(p([1, 2, 3, 4, 5, 5])).toEqual([30, 40, 0])
    expect(p([6, 5, 4, 3, 2, 1])).toEqual([30, 40, 50])
    expect(p([1, 2, 3, 4, 4, 6], { ...SIX_RULES, v: 4 })).toEqual([0, 0, 0])
  })
  it('v6: vier Gleiche sind zwei Paare, Großes Full House zählt als Drei Paare', () => {
    const p = (d: number[], r: Rules = SIX_RULES) => { const x = potentials(d, {}, r); return [x.twoPairs, x.threePairs] }
    expect(p([5, 5, 5, 5, 2, 2])).toEqual([24, 35])
    expect(p([1, 1, 3, 3, 6, 6])).toEqual([20, 35])
    expect(p([4, 4, 4, 4, 4, 4])).toEqual([24, 35])
    expect(p([5, 5, 5, 5, 5, 2])).toEqual([27, 0])
    expect(p([5, 5, 5, 5, 1, 2])).toEqual([23, 0])
    expect(p([3, 3, 3, 6, 6, 6])).toEqual([27, 0])
    expect(p([3, 3, 3, 1, 2, 6])).toEqual([0, 0])
    expect(p([5, 5, 5, 5, 2, 2], { ...SIX_RULES, v: 5 })).toEqual([24, 0])
    expect(p([5, 5, 5, 5, 1, 2], { ...SIX_RULES, v: 5 })).toEqual([0, 0])
  })
  it('alte Partien: 23 Felder, Bonus 100 ab 84', () => {
    expect(kit(OLD_SIX).cats).toHaveLength(23)
    const s: Scores = { ones: 4, twos: 8, threes: 12, fours: 16, fives: 20, sixes: 24 }
    expect(totals(s, 0, OLD_SIX).total).toBe(184)
    expect(totals({ ...s, ones: 3 }, 0, OLD_SIX).bonus).toBe(0)
  })
  it('neue Partien: 22 Felder ohne Ein Paar und Fünferpasch, Bonus ab 73', () => {
    const k = kit(SIX_RULES)
    expect(k.cats).toHaveLength(22)
    expect(k.cats).not.toContain('onePair')
    expect(k.cats).not.toContain('fiveKind')
    expect(k.lower.indexOf('superChance')).toBe(k.lower.indexOf('chance') + 1)
    expect([k.labels.fullStraight, k.labels.tower, k.labels.villa, k.labels.under10]).toEqual(['Autobahn', 'Großes Full House', 'Zwei Drillinge', '10 oder weniger'])
    for (const c of k.cats) { expect(k.labels[c]).toBeTruthy(); expect(k.hints[c]).toBeTruthy() }
    const s: Scores = { ones: 3, twos: 10, fives: 30, sixes: 30 }
    expect(totals(s, 0, SIX_RULES).bonus).toBe(45)
    expect(totals(s, 0, { ...SIX_RULES, v: 3 }).bonus).toBe(100) // gewertete Spiele bleiben
    expect(totals({ ...s, ones: 2 }, 0, SIX_RULES).bonus).toBe(0)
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

const V2: Rules = { ...SIX_RULES, v: 2 }
describe('Zettel', () => {
  it('alten v2-Zettel umrechnen: feste Punkte neu, gestrichen bleibt, Rest unverändert', () => {
    const z = { ...newZettel(true, false, [{ id: 'a', name: 'A', guest: false }]), rules: V2 }
    z.players[0].scores = { smallStraight: 15, largeStraight: 0, fullHouse: 19, kniffel: 118, threeKind: 17, villa: 45 }
    const n = upgrade(z)
    expect(n.rules).toEqual(SIX_RULES)
    expect(n.players[0].scores).toEqual({ smallStraight: 30, largeStraight: 0, fullHouse: 25, kniffel: 75, threeKind: 17, villa: 45 })
    expect(upgrade(n)).toBe(n)
    expect(upgrade({ ...z, rules: { ...z.rules, secret: true } }).rules.secret).toBe(true) // geheim bleibt geheim
    expect(upgrade({ ...n, rules: { ...SIX_RULES, v: 3 } })).toEqual({ ...n, undo: [] })
    expect(upgrade({ ...n, rules: { ...SIX_RULES, v: 5 } })).toEqual({ ...n, undo: [] })
    expect(upgrade({ ...n, rules: { ...newRules(true, true), v: 4 } }).rules).toEqual(newRules(true, true)) // +75 bleibt an
  })
  it('Gast umbenennen geht, Account nicht, Dran-Sein bleibt', () => {
    const z = { ...newZettel(false, false, [{ id: 'a', name: 'A', guest: false }, { id: 'g1', name: 'Gast 1', guest: true }]), shared: true, pending: [] }
    const n = rename(rename(z, 'g1', ' Oma '), 'a', 'X')
    expect(n.players.map((p) => p.name)).toEqual(['A', 'Oma'])
    expect(n.cur).toBe(0)
    expect(n.pending).toHaveLength(2)
  })
  it('kennt die möglichen Punktzahlen', () => {
    expect(possible('fullHouse', DEFAULT_RULES)).toEqual([25])
    expect(possible('sixes', DEFAULT_RULES)).toEqual([6, 12, 18, 24, 30])
    expect(possible('threeKind', OLD_SIX)).toEqual([3, 6, 9, 12, 15, 18])
    expect(possible('threeKind', SIX_RULES)).toEqual(span(6, 36))
    expect(possible('fourKind', SIX_RULES)).toEqual(span(6, 36))
    expect(possible('twoPairs', SIX_RULES)).toEqual(span(6, 36))
    expect(possible('superChance', SIX_RULES)).toEqual(span(6, 36).map((v) => v * 2))
    expect([possible('threePairs', SIX_RULES), possible('tower', SIX_RULES), possible('villa', SIX_RULES)]).toEqual([[35], [40], [45]])
    expect((['smallStraight', 'largeStraight', 'fullStraight', 'fullHouse', 'kniffel'] as Category[]).map((c) => possible(c, SIX_RULES))).toEqual([[30], [40], [50], [25], [75]])
    expect(possible('smallStraight', V2)).toEqual([15])
    expect(possible('kniffel', V2)).toEqual([106, 112, 118, 124, 130, 136])
    expect(possible('under10', SIX_RULES)).toEqual([40])
    expect(possible('kniffel5', SIX_RULES)).toEqual([50])
    expect(possible('chance', DEFAULT_RULES)).toHaveLength(26)
  })
  it('Hilfetext fürs Tastenfeld', () => {
    expect(rangeText(possible('threeKind', SIX_RULES))).toBe('6 bis 36')
    expect(rangeText(possible('superChance', SIX_RULES))).toBe('12 bis 72 in 2er-Schritten')
  })
  it('Superchance wird genau so gespeichert wie eingetragen', () => {
    const z = enter(newZettel(true, false, [{ id: 'a', name: 'A', guest: false }]), 'superChance', 44)
    expect(z.players[0].scores.superChance).toBe(44)
    expect(totals(z.players[0].scores, 0, z.rules).total).toBe(44)
  })
  it('Filter: gestrichen zählt nicht mehr als offen', () => {
    expect((['all', 'open'] as const).map((f) => [inFilter(f, true), inFilter(f, false)])).toEqual([[true, true], [false, true]])
  })
  it('übernimmt den einen Zettel aus der alten App ohne Verlust', () => {
    const old = { id: 'x', rules: OLD_SIX, cur: 1, startedAt: '', undo: [], players: [{ id: 'a', name: 'A', guest: false, scores: { onePair: 12 }, bonus: 0 }, { id: 'g', name: 'Oma', guest: true, scores: {}, bonus: 0 }] }
    const m = new Map([['kniffel-zettel', JSON.stringify(old)]])
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
    expect(readStore(s)).toEqual([old])
    expect(m.has('kniffel-zettel')).toBe(false)
    expect(readStore(s)).toEqual([old])
    expect(kit(readStore(s)[0].rules).cats).toContain('onePair')
  })
  describe('geteilt', () => {
    const mk = () => newZettel(false, true, [{ id: 'a', name: 'A', guest: false }, { id: 'b', name: 'B', guest: false }])
    const row = (z: Zettel, rev: number): ZRow => ({ id: z.id, owner: 'a', name: '', rules: z.rules, players: z.players, cur: z.cur, status: 'open', rev, started_at: '' })
    it('eigene ungesendete Einträge bleiben über dem Stand vom Server', () => {
      const z0: Zettel = { ...mk(), fresh: false, rev: 1 }
      const mine = enter(z0, 'chance', 20)
      expect(mine.pending).toHaveLength(1)
      const server = applyOp(z0, { p: 'b', c: 'sixes', v: 18 })
      const m = mergeRow(mine, row(server, 2))
      expect(m.players.map((p) => p.scores)).toEqual([{ chance: 20 }, { sixes: 18 }])
      expect(mergeRow({ ...m, rev: 5 }, row(z0, 3)).players[0].scores).toEqual({ chance: 20 }) // veraltete Antwort
    })
    it('doppelt angewendet ändert nichts', () => {
      const z = enter(mk(), 'chance', 20)
      expect(applyOp(z, z.pending![0])).toMatchObject({ cur: 1, players: z.players })
    })
    it('Zurück überschreibt nicht, was der Kumpel geändert hat', () => {
      const z = enter(enter(mk(), 'chance', 20), 'sixes', 18)
      const later = applyOp(z, { p: 'b', c: 'sixes', v: 24 })
      const u = undo(later)
      expect(u.players[1].scores.sixes).toBe(24)
      expect(u.players[0].scores.chance).toBeUndefined()
    })
    it('nur mit Gästen bleibt der Zettel lokal', () => {
      expect(newZettel(false, true, [{ id: 'a', name: 'A', guest: false }, { id: 'g', name: 'G', guest: true }]).shared).toBeUndefined()
      expect(mk().shared).toBe(true)
    })
  })
  it('jedes Feld gehört zu genau einer Farbgruppe', () => {
    for (const r of [SIX_RULES, OLD_SIX, DEFAULT_RULES]) expect(groupsOf(r).flatMap((g) => g.cats).sort()).toEqual([...kit(r).cats].sort())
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
    expect(z.players[0].bonus).toBe(50)
    expect(enter(z, 'kniffel', 0).players[0].bonus).toBe(0)
    const six = (on: boolean) => ({ ...enter(newZettel(true, on, [{ id: 'a', name: 'A', guest: false }]), 'kniffel', 75), cur: 0 })
    expect(canExtra(six(false))).toBe(false)
    expect(extra(extra(six(true))).players[0].bonus).toBe(150)
  })
  it('fertig, wenn alle Felder voll sind', () => {
    let z = start()
    while (!allDone(z)) z = enter(z, kit(z.rules).cats.find((c) => z.players[z.cur].scores[c] === undefined)!, 0)
    expect(z.players.every((p) => isComplete(p.scores))).toBe(true)
  })
})
