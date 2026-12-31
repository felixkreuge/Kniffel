// Partikel auf einer Zeichenfläche über dem Spielfeld. Läuft nur, solange etwas zu sehen ist.
// Maße in Feldern (0…10), damit alles auf jeder Größe gleich aussieht.
type Kind = 'glow' | 'smoke' | 'drop' | 'ring' | 'spark' | 'foam' | 'shell' | 'debris'
interface P { k: Kind; x: number; y: number; vx: number; vy: number; g: number; r: number; r2: number; t: number; d: number; a: number; col: string; x2?: number; y2?: number }

const R = (a: number, b: number) => a + Math.random() * (b - a)
const blobs = new Map<string, HTMLCanvasElement>()
function blob(col: string) {
  let c = blobs.get(col)
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 64
    const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, `rgba(${col},1)`); g.addColorStop(0.4, `rgba(${col},.55)`); g.addColorStop(1, `rgba(${col},0)`)
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); blobs.set(col, c)
  }
  return c
}

export class Effects {
  private ps: P[] = []
  private raf = 0
  private last = 0
  constructor(private cv: HTMLCanvasElement) {}
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.ps = [] }

  private add(p: Partial<P> & Pick<P, 'k' | 'x' | 'y' | 'd'>) {
    this.ps.push({ vx: 0, vy: 0, g: 0, r: 0.3, r2: 0.3, t: 0, a: 1, col: '255,255,255', ...p })
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick) }
  }
  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now
    const cv = this.cv, w = cv.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1)
    if (cv.width !== Math.round(w * dpr)) cv.width = cv.height = Math.round(w * dpr)
    const x = cv.getContext('2d')!, u = cv.width / 10
    x.clearRect(0, 0, cv.width, cv.height)
    this.ps = this.ps.filter((p) => (p.t += dt) < p.d)
    for (const p of this.ps) {
      if (p.t < 0) continue
      const f = p.t / p.d
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt
      const r = p.r + (p.r2 - p.r) * (1 - (1 - f) * (1 - f)), fade = p.a * (f < 0.12 ? f / 0.12 : 1 - (f - 0.12) / 0.88)
      x.globalCompositeOperation = p.k === 'glow' || p.k === 'spark' ? 'lighter' : 'source-over'
      x.globalAlpha = Math.max(0, fade)
      if (p.k === 'ring') {
        x.strokeStyle = `rgb(${p.col})`; x.lineWidth = u * 0.09 * (1 - f * 0.7); x.beginPath(); x.arc(p.x * u, p.y * u, r * u, 0, 7); x.stroke()
      } else if (p.k === 'shell') {
        // Granate im Bogen: erst größer (nah an der Kamera), dann kleiner; Schatten läuft auf dem Wasser mit
        const px = p.x + (p.x2! - p.x) * f, py = p.y + (p.y2! - p.y) * f, h = Math.sin(f * Math.PI)
        x.globalAlpha = 0.35; x.fillStyle = '#000'; x.beginPath(); x.ellipse(px * u + h * u * 0.5, py * u + h * u * 0.6, u * 0.12, u * 0.1, 0, 0, 7); x.fill()
        x.globalAlpha = 1; const s = u * (0.1 + h * 0.16)
        x.drawImage(blob('255,190,90'), px * u - s * 2, py * u - s * 2, s * 4, s * 4)
        x.fillStyle = '#16191f'; x.beginPath(); x.arc(px * u, py * u, s, 0, 7); x.fill()
      } else if (p.k === 'debris') {
        x.fillStyle = `rgb(${p.col})`; x.save(); x.translate(p.x * u, p.y * u); x.rotate(p.t * 9 + p.vx); x.fillRect(-r * u, -r * u * 0.4, r * u * 2, r * u * 0.8); x.restore()
      } else { const s = r * u; x.drawImage(blob(p.col), p.x * u - s, p.y * u - s, s * 2, s * 2) }
    }
    x.globalAlpha = 1
    this.raf = this.ps.length ? requestAnimationFrame(this.tick) : 0
    if (!this.raf) x.clearRect(0, 0, cv.width, cv.height)
  }

  shell(cx: number, cy: number, dur: number, fromTop = false) { this.add({ k: 'shell', x: 5 + R(-1, 1), y: fromTop ? -0.6 : 10.6, x2: cx, y2: cy, d: dur }) }
  splash(x: number, y: number) {
    for (let i = 0; i < 3; i++) this.add({ k: 'ring', x, y, r: 0.1, r2: 0.9 + i * 0.35, d: 0.9 + i * 0.25, t: -i * 0.13, a: 0.75, col: '225,242,250' })
    for (let i = 0; i < 9; i++) this.add({ k: 'foam', x: x + R(-0.12, 0.12), y: y + R(-0.1, 0.1), vx: R(-0.3, 0.3), vy: R(-2.6, -0.5), g: 4.2, r: 0.16, r2: 0.42, d: R(0.45, 0.8), a: 0.85, col: '232,245,252' })
    for (let i = 0; i < 20; i++) { const a = R(0, 6.28), v = R(0.6, 2.4); this.add({ k: 'drop', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, g: 5, r: R(0.05, 0.1), r2: 0.03, d: R(0.4, 0.85), col: '240,250,255' }) }
  }
  boom(x: number, y: number, big = false) {
    const s = big ? 1.5 : 1
    this.add({ k: 'glow', x, y, r: 0.6 * s, r2: 2.4 * s, d: 0.28, col: '255,240,200' })
    this.add({ k: 'ring', x, y, r: 0.2, r2: 1.7 * s, d: 0.45, a: 0.6, col: '255,225,180' })
    for (let i = 0; i < 14 * s; i++) { const a = R(0, 6.28), v = R(0.1, 1.1) * s; this.add({ k: 'glow', x: x + R(-0.15, 0.15), y: y + R(-0.15, 0.15), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.4, r: 0.25 * s, r2: R(0.5, 0.95) * s, d: R(0.35, 0.8), col: i % 3 ? '255,120,25' : '255,205,90' }) }
    for (let i = 0; i < 16 * s; i++) this.add({ k: 'smoke', x: x + R(-0.25, 0.25), y: y + R(-0.2, 0.2), vx: R(0.05, 0.6), vy: R(-1, -0.25), r: 0.2, r2: R(0.6, 1.2) * s, d: R(1, 2.1), t: -R(0.05, 0.3), a: 0.5, col: i % 2 ? '28,28,32' : '62,60,62' })
    for (let i = 0; i < 18 * s; i++) { const a = R(0, 6.28), v = R(1.5, 5) * s; this.add({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 3, r: 0.09, r2: 0.02, d: R(0.3, 0.75), col: '255,200,110' }) }
    for (let i = 0; i < 8 * s; i++) { const a = R(0, 6.28), v = R(1, 3.2) * s; this.add({ k: 'debris', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 4.5, r: R(0.05, 0.11), r2: 0.04, d: R(0.5, 1), col: '34,36,42' }) }
  }
  /** Schiff geht unter: Kette von Explosionen und Blasen über die ganze Länge */
  sink(pts: [number, number][]) {
    pts.forEach(([x, y], i) => {
      setTimeout(() => this.boom(x, y, i % 2 === 0), i * 110)
      for (let k = 0; k < 10; k++) this.add({ k: 'foam', x: x + R(-0.45, 0.45), y: y + R(-0.45, 0.45), r: 0.04, r2: R(0.14, 0.32), d: R(0.5, 1.1), t: -R(0.6, 2.2), a: 0.8, col: '225,242,250' })
    })
  }
  /** Torpedo mit Blasenspur von links bis x */
  torpedo(row: number, toX: number, dur: number) {
    const n = Math.max(6, Math.round(toX * 5))
    for (let i = 0; i < n; i++) {
      const f = i / n
      for (let k = 0; k < 2; k++) this.add({ k: 'foam', x: f * toX, y: row + R(-0.07, 0.07), vy: R(-0.08, 0.08), r: 0.09, r2: R(0.18, 0.3), d: R(0.7, 1.3), t: -f * dur, a: 0.7, col: '220,240,250' })
    }
    this.add({ k: 'debris', x: 0, y: row, vx: toX / dur, r: 0, r2: 0, d: dur })
  }
}
