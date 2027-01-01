import { describe, expect, it } from 'vitest'
import { DONE_MS, LAST_MS, MID_MS, dwell, steps } from '../pages/match/paced'
import type { Match } from '../pages/match/types'

const st = (turn: string, round: object, x: object = {}) => ({ turn, status: 'playing', state: { progress: 0, round: { order: ['a', 'b', 'c'], maxRolls: 1, dice: [0, 0, 0], rollNo: 0, results: {}, ...round }, ...x } }) as unknown as Match
const r = (...dice: number[]) => ({ dice, rolls: 1 })
describe('Schocken: Würfe bleiben liegen', () => {
  it('einziger Wurf: der Zug ist schon weiter, die Würfel werden trotzdem gezeigt', () => {
    const [shown, now] = steps(st('b', { results: { a: r(1, 2, 3) } }), st('c', { results: { a: r(1, 2, 3), b: r(6, 6, 2) } }))
    expect([shown.turn, shown.state.round.dice, shown.state.round.rollNo]).toEqual(['b', [6, 6, 2], 1])
    expect(now.turn).toBe('c')
    for (const me of ['b', 'c']) expect(dwell(shown, now, me, false)).toBe(LAST_MS)
  })
  it('letzter Wurf der Runde und mehrere auf einmal', () => {
    const res = { a: r(1, 2, 3), b: r(6, 6, 2), c: r(4, 2, 1) }
    const l = steps(st('b', { results: { a: res.a } }), st('a', {}, { progress: 1, last: { results: res } }))
    expect(l.map((m) => m.turn)).toEqual(['b', 'c', 'a'])
    expect(l[1].state.last).toBeUndefined() // Ergebnis noch nicht verraten
  })
  it('stehen geblieben: Wurf war schon zu sehen', () => {
    const cur = st('a', { maxRolls: null, dice: [1, 2, 3], rollNo: 1 })
    const next = st('b', { results: { a: r(1, 2, 3) } })
    const [done, last] = steps(cur, next)
    expect([done.turn, done.state.round.dice, last]).toEqual(['a', [1, 2, 3], next])
    expect(dwell(cur, done, 'b', false)).toBe(0)
    for (const me of ['a', 'b']) expect(dwell(done, next, me, false)).toBe(DONE_MS)
    expect(dwell(cur, st('a', { dice: [1, 5, 3], rollNo: 2 }), 'b', false)).toBe(MID_MS)
  })
  it('viel verpasst: gleich zum neuen Stand', () => { expect(steps(st('a', {}), st('b', {}, { progress: 4 }))).toHaveLength(1) })
})
