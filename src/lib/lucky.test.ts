import { describe, expect, it } from 'vitest'
import { fivesKey } from '../pages/match/lucky'

const m = (round: object, x: object = {}, turn = 'a') => ({ turn, state: { progress: 3, round: { rollNo: 0, results: {}, ...round }, ...x } })
describe('Zwei Fünfen bringen Glück', () => {
  it('nur mit genau zwei Fünfen und nur für den, der sie hat', () => {
    expect(fivesKey(m({ rollNo: 1, dice: [5, 2, 5] }), 'a')).toBe('a:3')
    expect(fivesKey(m({ rollNo: 1, dice: [5, 2, 5] }), 'b')).toBe(null)
    expect(fivesKey(m({ rollNo: 1, dice: [5, 2, 4] }), 'a')).toBe(null)
    expect(fivesKey(m({ rollNo: 1, dice: [5, 5, 5] }), 'a')).toBe(null)
  })
  it('geht auch, wenn der letzte Wurf den Zug schon beendet hat', () => {
    expect(fivesKey(m({ results: { a: { dice: [5, 5, 1] } } }, {}, 'b'), 'a')).toBe('a:3')
    const last = { last: { results: { a: { dice: [5, 5, 1] } } } }
    expect(fivesKey(m({}, last, 'b'), 'a')).toBe('a:2')
    expect(fivesKey(m({ results: { b: { dice: [1, 2, 3] } } }, last, 'c'), 'a')).toBe(null)
    expect(fivesKey(m({ rollNo: 1, dice: [1, 2, 3] }, last), 'a')).toBe(null)
  })
})
