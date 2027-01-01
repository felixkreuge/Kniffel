// Shop-Vorschau für Trikot und Ball, gemalt mit denselben Designs wie im Spiel
import { useEffect, useRef } from 'react'
import { BALLS, JERSEYS, ballAt, type Area } from './looks'

const D = 2
export function JerseyPic({ id, size }: { id: string; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const j = JERSEYS[id], c = ref.current?.getContext('2d'); if (!j || !c) return
    const S = size * D, P = (x: number, y: number) => [x * S, y * S] as const
    c.clearRect(0, 0, S, S); c.save(); c.beginPath(); c.moveTo(...P(.36, .08)); c.quadraticCurveTo(...P(.5, .17), ...P(.64, .08)); c.lineTo(...P(.78, .13)); c.lineTo(...P(.98, .36)); c.lineTo(...P(.84, .48)); c.lineTo(...P(.755, .4)); c.quadraticCurveTo(...P(.73, .7), ...P(.76, .95)); c.quadraticCurveTo(...P(.5, .99), ...P(.24, .95)); c.quadraticCurveTo(...P(.27, .7), ...P(.245, .4)); c.lineTo(...P(.16, .48)); c.lineTo(...P(.02, .36)); c.lineTo(...P(.22, .13)); c.closePath(); c.clip()
    c.fillStyle = j.base; c.fillRect(0, 0, S, S)
    const a: Area = { c, back: false, x: (m) => S * (.5 + m * 1.38), y: (f) => S * (.97 - f * .88), w: S * 1.0, h: S * .88 }; j.paint?.(a)
    c.fillStyle = j.trim; for (const [x0, y0, x1, y1] of [[.98, .36, .84, .48], [.02, .36, .16, .48]]) { c.beginPath(); c.lineWidth = S * .06; c.strokeStyle = j.trim; c.moveTo(...P(x0, y0)); c.lineTo(...P(x1, y1)); c.stroke() }
    c.beginPath(); c.lineWidth = S * .05; c.moveTo(...P(.35, .07)); c.quadraticCurveTo(...P(.5, .185), ...P(.65, .07)); c.stroke()
    c.font = `900 ${S * .2}px Outfit, system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = S * .035; c.strokeStyle = j.outline ?? j.base; c.strokeText('11', S * .5, S * .5); c.fillStyle = j.ink; c.fillText('11', S * .5, S * .5)
    // Falten und Licht
    const g = c.createLinearGradient(0, 0, S, 0); g.addColorStop(.1, 'rgba(0,0,0,.28)'); g.addColorStop(.35, 'rgba(255,255,255,.14)'); g.addColorStop(.6, 'rgba(0,0,0,0)'); g.addColorStop(.9, 'rgba(0,0,0,.35)'); c.fillStyle = g; c.fillRect(0, 0, S, S); c.restore()
  }, [id, size])
  return <canvas ref={ref} width={size * D} height={size * D} style={{ width: size, height: size }} className="drop-shadow-xl" />
}
export function BallPic({ id, size }: { id: string; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const b = BALLS[id], c = ref.current?.getContext('2d'); if (!b || !c) return
    const S = size * D, im = c.createImageData(S, S), R = S / 2 - 1, ca = Math.cos(.5), sa = Math.sin(.5)
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = (i + .5 - S / 2) / R, y = (S / 2 - j - .5) / R, q = 1 - x * x - y * y; if (q < 0) continue
      const z = Math.sqrt(q), yy = y * ca - z * sa, zz = y * sa + z * ca, r = ballAt(b, x * ca - zz * sa, yy, x * sa + zz * ca)
      const l = r.g ? 1 : Math.max(.16, x * -.4 + y * .62 + z * .67) * (.55 + .45 * Math.min(1, r.h)) + .12, sp = Math.max(0, x * -.33 + y * .55 + z * .77) ** (b.metal ? 18 : 40) * (b.metal ? 150 : 90), o = (j * S + i) * 4
      for (let k = 0; k < 3; k++) im.data[o + k] = Math.min(255, r.c[k] * l + sp); im.data[o + 3] = Math.min(1, (1 - Math.sqrt(1 - q)) * R) * 255
    }
    c.putImageData(im, 0, 0)
  }, [id, size])
  return <canvas ref={ref} width={size * D} height={size * D} style={{ width: size, height: size }} className="drop-shadow-xl" />
}
