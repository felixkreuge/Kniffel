import { describe, expect, it } from 'vitest'
import { cutSong, hasSoelden, SONG_SEC } from './song'

const rate = 1000
const tone = (sec: number, vol: number) => Float32Array.from({ length: sec * rate }, (_, i) => vol * Math.sin(i * 0.5))
const rms = (c: Float32Array) => Math.sqrt(c.reduce((a, x) => a + x * x, 0) / c.length)

describe('eigener Kniffel-Song', () => {
  it('schneidet genau 12 Sekunden ab der gewählten Stelle', () => {
    const c = Float32Array.from({ length: 30 * rate }, (_, i) => (i >= 12 * rate && i < 24 * rate ? 0.3 : 0))
    const [x] = cutSong([c], rate, 12)
    expect(x.length).toBe(SONG_SEC * rate)
    expect(x[100]).toBeGreaterThan(0.2); expect(x[11000]).toBeGreaterThan(0.2)
  })
  it('macht leise und laute Lieder gleich laut, Stille bleibt still', () => {
    const quiet = rms(cutSong([tone(20, 0.05)], rate, 0)[0]), loud = rms(cutSong([tone(20, 0.9)], rate, 0)[0])
    expect(Math.abs(quiet - loud)).toBeLessThan(0.01)
    expect(rms(cutSong([new Float32Array(20 * rate)], rate, 0)[0])).toBe(0)
  })
  it('kommt mit kurzen Dateien klar, blendet weich aus und lässt das Original in Ruhe', () => {
    const c = tone(3, 0.5), before = c.slice()
    const out = cutSong([c, c, c], rate, 1)
    expect(out.length).toBe(2); expect(out[0].length).toBe(2 * rate)
    expect(out[0][0]).toBeCloseTo(0); expect(Math.abs(out[0][out[0].length - 1])).toBeLessThan(0.01)
    expect(c).toEqual(before)
  })
})

describe('verstecktes Extra', () => {
  const p = { cup: 'hertha', dice: { preset: 'hertha' }, background: 'hertha', gear: {} }
  it('zählt nur, was ausgerüstet und beim Kniffeln zu sehen ist', () => {
    for (const x of [{ cup: 'soelden' }, { dice: { preset: 'soelden' } }, { background: 'soelden' }, { gear: { felt: 'soelden' } }]) expect(hasSoelden({ ...p, ...x })).toBe(true)
    expect(hasSoelden(p)).toBe(false); expect(hasSoelden(null)).toBe(false)
    expect(hasSoelden({ ...p, gear: { cards: 'soelden', fleet: 'soelden', jubel: 'soelden' } })).toBe(false)
  })
})
