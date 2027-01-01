import { describe, expect, it } from 'vitest'
import { fit, source, zoomAt } from './crop'

describe('Profilbild zuschneiden', () => {
  it('Start: mittiges Quadrat', () => {
    expect(source({ z: 1, x: 0, y: 0 }, 1200, 800, 280)).toEqual({ sx: 200, sy: 0, size: 800 })
  })
  it('nie ein leerer Rand, egal wie weit man schiebt', () => {
    for (const [w, h] of [[1200, 800], [300, 1200], [500, 500]]) for (const z of [0.2, 1, 2.3, 9]) for (const d of [-9999, -40, 0, 9999]) {
      const s = source(fit({ z, x: d, y: -d }, w, h, 280), w, h, 280)
      expect(s.sx).toBeGreaterThan(-1e-6); expect(s.sy).toBeGreaterThan(-1e-6)
      expect(s.sx + s.size).toBeLessThan(w + 1e-6); expect(s.sy + s.size).toBeLessThan(h + 1e-6)
    }
  })
  it('Zoom hält den Punkt unter den Fingern fest', () => {
    const at = (v: { z: number; x: number; y: number }) => { const s = source(v, 1000, 1000, 280); return s.sx + ((140 + 60) / 280) * s.size }
    const v = { z: 1.5, x: 10, y: 0 }
    expect(at(zoomAt(v, 3, 60, 0))).toBeCloseTo(at(v))
  })
})
