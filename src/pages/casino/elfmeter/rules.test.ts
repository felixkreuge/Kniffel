import { describe, expect, it } from 'vitest'
import { KINDS, LIMITS, MIN_LEN, RULES, factor, nextMult, payout, swipe, type Kind, type Pt } from './rules'
import { BALLS, JERSEYS, JUBEL, ballAt } from './looks'

const H = 800
const line = (ms: number, dx = 100, dy = -400, n = 12, wait = 0): Pt[] => [{ x: 200, y: 600, t: 0 }, ...Array.from({ length: n }, (_, i) => ({ x: 200 + dx * (i + 1) / n, y: 600 + dy * (i + 1) / n, t: wait + ms * (i + 1) / n }))]
describe('Elfmeter', () => {
  it('im Schnitt 99 % zurück, egal wie lang die Serie', () => {
    for (const k of [0, 1, 2] as Kind[]) { let m = 1, p = 1; for (let g = 0; g < 8; g++) { m = nextMult(m, g, k); p *= RULES.chance[k]; expect(m * p).toBeCloseTo(.99, 9) } }
  })
  it('Faktoren wie besprochen', () => {
    expect([0, 1, 2].map((k) => +nextMult(1, 0, k as Kind).toFixed(2))).toEqual([1.24, 1.52, 2.2]); expect(factor(0)).toBe(1.25)
    expect(payout(20, nextMult(1, 0, 2))).toBe(44); expect(RULES.save.every((s, i) => s + RULES.post[i] < 1)).toBe(true); expect(KINDS.length).toBe(RULES.chance.length)
  })
  it('Wisch-Tempo bestimmt die Härte', () => {
    expect(swipe(line(700), H).kind).toBe(0); expect(swipe(line(300), H).kind).toBe(1); expect(swipe(line(110), H).kind).toBe(2)
    expect(LIMITS[0]).toBeLessThan(LIMITS[1]); expect(swipe(line(300), H).len).toBeGreaterThan(MIN_LEN)
  })
  it('Finger ruhen lassen macht den Schuss nicht schwächer', () => { expect(swipe([{ x: 200, y: 600, t: 0 }, ...line(110, 100, -400, 12, 2000)].map((p, i) => i === 1 ? { ...p, t: 1990 } : p), H).kind).toBe(2) })
  it('Bogen hat eine Richtung, Antippen ist kein Schuss', () => {
    const arc = (s: number) => swipe(line(300, 0).map((p, i) => ({ ...p, x: p.x + s * Math.sin(i / 12 * Math.PI) * 60 })), H).bend
    expect(Math.sign(arc(1))).toBe(-Math.sign(arc(-1))); expect(arc(1)).toBeGreaterThan(0); expect(Math.abs(swipe(line(300), H).bend)).toBeLessThan(.01)
    expect(swipe([{ x: 1, y: 1, t: 0 }], H).len).toBeLessThan(.01); expect(swipe([], H).speed).toBe(0)
  })
  it('jeder Ball hat überall Farbe, jeder Look alles Nötige', () => {
    for (const b of Object.values(BALLS)) for (let i = 0; i < 200; i++) { const y = 1 - 2 * (i + .5) / 200, a = i * 2.4, r = Math.sqrt(1 - y * y); expect(ballAt(b, r * Math.cos(a), y, r * Math.sin(a)).c.every((v) => v >= 0 && v <= 255)).toBe(true) }
    expect(Object.keys(JERSEYS)).toContain('soelden'); expect(Object.values(JUBEL).every((j) => j.clip && j.icon)).toBe(true)
  })
})
