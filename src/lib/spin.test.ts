import { describe, expect, it } from 'vitest'
import { clampSpeed, flingSpeed, landing, turn } from './spin'

const mod = (x: number) => ((x % 360) + 360) % 360
describe('Rad mit dem Finger drehen', () => {
  it('landet immer auf dem Feld vom Server, in Wischrichtung, mit passendem Tempo', () => {
    for (const cur of [0, 37, -950, 4321]) for (const target of [0, 15, 200, 1999]) for (const dur of [2.6, 4.2]) for (const raw of [210, -210, 900, -900, 9000, -9000]) {
      const v = clampSpeed(raw), { to, ease } = landing(cur, target, dur, v)
      expect(Math.abs(turn(mod(to), mod(target)))).toBeLessThan(1e-6)
      expect(Math.sign(to - cur)).toBe(Math.sign(raw))
      expect(Math.abs(to - cur)).toBeGreaterThanOrEqual(360)
      const f = ease as (t: number) => number
      expect(f(0)).toBe(0); expect(f(1)).toBe(1)
      expect(((to - cur) * f(1e-5)) / (dur * 1e-5) / v).toBeCloseTo(1, 2) // kein Ruck beim Übergang
      expect((f(1) - f(0.99)) / 0.01).toBeLessThan(0.3) // läuft sanft aus
    }
  })
  it('Knopf: fünf volle Runden', () => {
    const { to } = landing(10, 100, 4.2, null)
    expect(to).toBe(10 + 1800 + 90)
  })
  it('Schwung zählt nur die letzten Momente', () => {
    expect(flingSpeed([{ t: 0, r: 0 }, { t: 900, r: 300 }, { t: 1000, r: 390 }], 1000)).toBe(900)
    expect(flingSpeed([{ t: 0, r: 0 }, { t: 50, r: 90 }], 400)).toBe(0) // festgehalten, dann losgelassen
    expect(turn(170, -170)).toBe(20)
  })
})
