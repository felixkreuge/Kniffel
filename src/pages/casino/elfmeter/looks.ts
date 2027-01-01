// Trikots, Bälle und Torjubel (Shop). Nur Canvas, ohne three.js: der Shop zeigt damit auch die Vorschau
type Ctx = CanvasRenderingContext2D
/** Malt in Meter-Koordinaten: x von -X (links) bis X, y von 0 (Saum) bis 1 (Kragen) */
export interface Area { c: Ctx; x: (m: number) => number; y: (f: number) => number; w: number; h: number; back: boolean }
export interface Jersey { base: string; trim: string; shorts: string; shortsTrim: string; socks: string; ink: string; outline?: string; paint?: (a: Area) => void }
const stripes = (a: Area, col: string, n: number, off = 0) => { a.c.fillStyle = col; const s = a.w / n; for (let i = 0; i < n; i++) if ((i + off) % 2) a.c.fillRect(a.x(0) - a.w / 2 + i * s, a.y(1.2), s + .5, a.h * 1.5) }
const peaks = (a: Area, col: string, base: number, amp: number, seed: number) => {
  a.c.fillStyle = col; a.c.beginPath(); a.c.moveTo(a.x(0) - a.w, a.y(-.2))
  for (let i = 0; i <= 14; i++) { const h = Math.abs(Math.sin(i * 2.37 + seed) * .6 + Math.sin(i * 1.13 + seed * 2) * .4); a.c.lineTo(a.x(0) - a.w / 2 + (i / 14) * a.w, a.y(base + (i % 2 ? h * amp : h * amp * .25))) }
  a.c.lineTo(a.x(0) + a.w, a.y(-.2)); a.c.fill()
}
export const JERSEYS: Record<string, Jersey> = {
  heim: { base: '#0b57b0', trim: '#ffffff', shorts: '#ffffff', shortsTrim: '#0b57b0', socks: '#0b57b0', ink: '#ffffff', outline: '#063a7a', paint: (a) => stripes(a, '#f4f7fb', 15, 0) },
  auswaerts: { base: '#f4f7fb', trim: '#0b57b0', shorts: '#0b57b0', shortsTrim: '#ffffff', socks: '#f4f7fb', ink: '#0b57b0', paint: ({ c, x, y }) => { c.fillStyle = '#0b57b0'; c.beginPath(); c.moveTo(x(-.2), y(1)); c.lineTo(x(-.09), y(1)); c.lineTo(x(.24), y(.12)); c.lineTo(x(.13), y(.12)); c.fill(); c.fillStyle = '#3fd0ff'; c.beginPath(); c.moveTo(x(-.085), y(1)); c.lineTo(x(-.065), y(1)); c.lineTo(x(.265), y(.12)); c.lineTo(x(.245), y(.12)); c.fill() } },
  retro: { base: '#0a2f66', trim: '#f0e6d0', shorts: '#f0e6d0', shortsTrim: '#0a2f66', socks: '#0a2f66', ink: '#f0e6d0', paint: ({ c, x, y, h }) => { c.fillStyle = '#f0e6d0'; c.fillRect(x(-.6), y(.72), x(.6) - x(-.6), h * .12); c.fillStyle = '#c8452f'; c.fillRect(x(-.6), y(.69), x(.6) - x(-.6), h * .025); c.fillRect(x(-.6), y(.625), x(.6) - x(-.6), h * .025) } },
  soelden: { base: '#3f9be8', trim: '#ffffff', shorts: '#ffffff', shortsTrim: '#0b5a2b', socks: '#0b5a2b', ink: '#ffffff', outline: '#0a4f8a', paint: (a) => { const g = a.c.createLinearGradient(0, a.y(1), 0, a.y(.3)); g.addColorStop(0, '#2b86dc'); g.addColorStop(1, '#a9d6fa'); a.c.fillStyle = g; a.c.fillRect(a.x(0) - a.w, a.y(1.2), a.w * 2, a.h * 1.5); peaks(a, '#ffffff', .36, .5, 1); peaks(a, '#d2e6f6', .22, .42, 4); peaks(a, '#0b5a2b', .02, .3, 7) } },
  flamingo: { base: '#ff6fae', trim: '#ffffff', shorts: '#1b1030', shortsTrim: '#ff6fae', socks: '#ff6fae', ink: '#1b1030', paint: ({ c, x, y }) => { c.fillStyle = '#ffa3cc'; for (let i = -5; i < 9; i++) { c.beginPath(); c.moveTo(x(-.6), y(i * .18)); c.lineTo(x(0), y(i * .18 + .22)); c.lineTo(x(.6), y(i * .18)); c.lineTo(x(.6), y(i * .18 + .07)); c.lineTo(x(0), y(i * .18 + .29)); c.lineTo(x(-.6), y(i * .18 + .07)); c.fill() } } },
  nacht: { base: '#0c111c', trim: '#3fd0ff', shorts: '#0c111c', shortsTrim: '#3fd0ff', socks: '#0c111c', ink: '#3fd0ff', paint: ({ c, x, y }) => { c.strokeStyle = '#3fd0ff'; c.globalAlpha = .55; c.lineWidth = 2; for (let i = -14; i < 15; i++) { c.beginPath(); c.moveTo(x(i * .045), y(1.1)); c.lineTo(x(i * .045 + Math.sin(i) * .05), y(.5)); c.lineTo(x(i * .07), y(-.1)); c.stroke() } c.globalAlpha = 1 } },
  kiez: { base: '#11386f', trim: '#ffc83d', shorts: '#11386f', shortsTrim: '#ffc83d', socks: '#ffc83d', ink: '#ffffff', outline: '#0a1b36', paint: ({ c, x, y, w }) => { const P = ['#ff4d6d', '#ffc83d', '#3fd0ff', '#2ee6a6', '#8a5bff', '#ffffff']; let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 90; i++) { c.fillStyle = P[Math.floor(r() * 6)]; c.globalAlpha = .55 + r() * .4; c.beginPath(); const a = x(0) + (r() - .5) * w * 1.1, b = y(r() * 1.1), q = 6 + r() * 34; c.moveTo(a, b); c.lineTo(a + q * (r() + .4), b + q * (r() - .5)); c.lineTo(a + q * (r() - .5), b + q * (r() + .3)); c.fill() } c.globalAlpha = 1 } },
  gold: { base: '#d9a520', trim: '#1a1206', shorts: '#1a1206', shortsTrim: '#ffd76a', socks: '#1a1206', ink: '#1a1206', paint: ({ c, x, y }) => { for (let i = -12; i < 13; i++) for (let j = 0; j < 22; j++) { c.fillStyle = (i + j) % 2 ? '#ffe08a' : '#b9860f'; c.globalAlpha = .55; c.beginPath(); const a = x(i * .05), b = y(j * .05), q = Math.abs(x(.025) - x(0)); c.moveTo(a, b - q); c.lineTo(a + q, b); c.lineTo(a, b + q); c.lineTo(a - q, b); c.fill() } c.globalAlpha = 1 } },
}
/** Torwart trägt immer Signalfarbe, passend zum Gegner */
export const KEEPER: Jersey = { base: '#ff6a1a', trim: '#14181f', shorts: '#14181f', shortsTrim: '#ff6a1a', socks: '#ff6a1a', ink: '#14181f', paint: (a) => { const { c, x, y } = a; c.fillStyle = '#e04d06'; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(x(-.7), y(i * .14 - .1)); c.lineTo(x(.7), y(i * .14 + .12)); c.lineTo(x(.7), y(i * .14 + .17)); c.lineTo(x(-.7), y(i * .14 - .05)); c.fill() } } }

export const FONT = (px: number) => `italic 900 ${px}px Outfit, system-ui, sans-serif`
function print(a: Area, j: Jersey, text: string, fy: number, size: number, maxW: number) {
  const { c } = a; let px = size * (a.x(1) - a.x(0)); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = FONT(px).replace('italic ', '')
  const w = c.measureText(text).width, m = maxW * (a.x(1) - a.x(0)); if (w > m) { px *= m / w; c.font = FONT(px).replace('italic ', '') }
  if (j.outline || j.paint) { c.lineJoin = 'round'; c.strokeStyle = j.outline ?? j.base; c.lineWidth = px * .2; c.strokeText(text, a.x(0), a.y(fy)) }
  c.fillStyle = j.ink; c.fillText(text, a.x(0), a.y(fy))
}
type Region = [number, number, number, number, number]
/** Ganze Ausrüstung in eine quadratische Textur: Trikot oben, Hose, Stutzen unten; links vorn, rechts hinten */
export function paintKit(c: Ctx, S: number, j: Jersey, reg: { shirt: Region; shorts: Region; socks: Region }, name: string, no: string) {
  const area = ([X, , , v0, v1]: Region, back: boolean): Area => ({ c, back, x: (m) => (.25 + (m / X) * .245 + (back ? .5 : 0)) * S, y: (f) => (1 - v0 - f * (v1 - v0)) * S, w: .49 * S, h: (v1 - v0) * S })
  for (const back of [false, true]) {
    for (const [r, col, p] of [[reg.shirt, j.base, j.paint], [reg.shorts, j.shorts, undefined], [reg.socks, j.socks, undefined]] as const) {
      const a = area(r, back); c.save(); c.beginPath(); c.rect(back ? S / 2 : 0, a.y(1) - 3, S / 2, a.h + 6); c.clip(); c.fillStyle = col; c.fillRect(back ? S / 2 : 0, a.y(1) - 3, S / 2, a.h + 6); p?.(a)
      if (r === reg.shirt) {
        if (back) { print(a, j, name.toUpperCase().slice(0, 12), .83, .062, .33); print(a, j, no, .6, .23, .34) }
        else { const u = a.x(1) - a.x(0); print(a, j, 'BERLIN', .62, .062, .28); c.fillStyle = j.trim; c.beginPath(); c.arc(a.x(.085), a.y(.78), u * .026, 0, 7); c.fill(); c.fillStyle = j.base; c.font = FONT(u * .026).replace('italic ', ''); c.textAlign = 'center'; c.fillText('11', a.x(.085), a.y(.78)) }
      } else if (r === reg.shorts) { c.fillStyle = j.shortsTrim; for (const s of [-1, 1]) c.fillRect(a.x(s * r[0] * .9) - S * .004, a.y(1), S * .011, a.h); if (!back) { c.font = FONT(S * .03).replace('italic ', ''); c.textAlign = 'center'; c.fillText(no, a.x(.11), a.y(.3)) } } else { c.fillStyle = j.trim; c.fillRect(back ? S / 2 : 0, a.y(.78), S / 2, a.h * .035); c.fillRect(back ? S / 2 : 0, a.y(.71), S / 2, a.h * .035) }
      c.restore()
    }
  }
}

// ───────────── Bälle ─────────────
type RGB = [number, number, number]
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB
export interface Ball { a: string; b: string; seam: string; style: 'panels' | 'swirl' | 'beach' | 'mirror' | 'peaks'; glow?: string; metal?: number; rough?: number }
export const BALLS: Record<string, Ball> = {
  flutlicht: { a: '#fbfcfe', b: '#0b57b0', seam: '#9fb0c4', style: 'swirl' },
  klassiker: { a: '#fafafa', b: '#15171c', seam: '#8a8f98', style: 'panels' },
  soelden: { a: '#eaf5ff', b: '#0b5a2b', seam: '#8fb6d6', style: 'peaks' },
  winter: { a: '#ff7a1a', b: '#1a1206', seam: '#a84708', style: 'swirl' },
  strand: { a: '#ffffff', b: '#ff4d6d', seam: '#ffffff', style: 'beach', rough: .2 },
  neon: { a: '#10131c', b: '#39ff88', seam: '#39ff88', style: 'panels', glow: '#39ff88' },
  disco: { a: '#dfe8f5', b: '#7fa0d8', seam: '#20283a', style: 'mirror', metal: 1, rough: .12 },
  gold: { a: '#ffd76a', b: '#b8860b', seam: '#6b4a05', style: 'panels', metal: .9, rough: .25 },
}
const PHI = (1 + Math.sqrt(5)) / 2
const FACES = (() => {
  const n = (v: RGB) => { const l = Math.hypot(...v); return v.map((x) => x / l) as RGB }
  const P: RGB[] = [], H: RGB[] = []
  for (const s of [-1, 1]) for (const t of [-1, 1]) { P.push(n([0, s, t * PHI]), n([s, t * PHI, 0]), n([t * PHI, 0, s])); H.push(n([0, s / PHI, t * PHI]), n([s / PHI, t * PHI, 0]), n([t * PHI, 0, s / PHI])); for (const u of [-1, 1]) H.push(n([s, t, u])) }
  return [...P.map((d) => ({ d, r: 2.3274, p: true })), ...H.map((d) => ({ d, r: 2.2673, p: false }))]
})()
/** Farbe und Höhe (Naht) in Richtung x,y,z */
export function ballAt(b: Ball, x: number, y: number, z: number): { c: RGB; h: number; g: number } {
  const A = hex(b.a), B = hex(b.b), S = hex(b.seam)
  if (b.style === 'beach') { const k = Math.floor(((Math.atan2(z, x) / Math.PI + 1) / 2) * 6) % 6; return { c: Math.abs(y) > .97 ? A : hex(['#ffffff', '#ff4d6d', '#ffffff', '#3fd0ff', '#ffffff', '#ffc83d'][k]), h: 1, g: 0 } }
  if (b.style === 'mirror') { const la = Math.asin(y) / Math.PI * 18, rw = Math.floor(la), n = Math.max(3, Math.round(36 * Math.cos((rw + .5) / 18 * Math.PI))), lo = ((Math.atan2(z, x) / Math.PI + 1) / 2) * n, e = Math.min(la - rw, 1 - la + rw, lo % 1, 1 - (lo % 1)); const v = .55 + .45 * Math.abs(Math.sin(rw * 12.9 + Math.floor(lo) * 78.2)); return { c: e < .07 ? S : A.map((q) => q * v) as RGB, h: e < .07 ? .4 : 1, g: 0 } }
  let m1 = -9, m2 = -9, f = FACES[0]
  for (const q of FACES) { const v = (x * q.d[0] + y * q.d[1] + z * q.d[2]) / q.r; if (v > m1) { m2 = m1; m1 = v; f = q } else if (v > m2) m2 = v }
  const e = (m1 - m2) * 2.4, seam = e < .012
  const h = Math.min(1, e / .05); let c = A, g = 0
  if (b.style === 'panels') { if (f.p) c = B } else if (b.style === 'swirl') {
    // Geschwungene Flammen von jedem Fünfeck aus
    let best = 0; for (const q of FACES) if (q.p) { const v = x * q.d[0] + y * q.d[1] + z * q.d[2]; if (v > .6) { const ux = y * q.d[2] - z * q.d[1], uy = z * q.d[0] - x * q.d[2], r = Math.acos(Math.min(1, v)), an = Math.atan2(ux + uy * .3, x * q.d[1] - y * q.d[0]); best = Math.max(best, Math.cos(an * 2.5 + r * 9) - r * 2.4 + .35) } }
    if (best > .25) c = B; else if (best > .05) c = [63, 208, 255].map((v, i) => b.b === '#0b57b0' ? v : B[i] * .4 + A[i] * .6) as RGB
  } else if (b.style === 'peaks') { const w = Math.atan2(z, x), r = Math.abs(Math.sin(w * 4)) * .5 + Math.abs(Math.sin(w * 7 + 1)) * .2; if (y < -.25 + r * .5) c = y < -.5 + r * .45 ? B : hex('#ffffff'); else c = hex('#5aaef0') }
  if (b.glow && (seam || f.p)) g = 1
  return { c: seam ? S : c, h, g }
}
export function paintBall(px: Uint8ClampedArray, bump: Uint8ClampedArray, W: number, H: number, b: Ball) {
  for (let j = 0; j < H; j++) { const la = (.5 - (j + .5) / H) * Math.PI, cy = Math.cos(la), y = Math.sin(la); for (let i = 0; i < W; i++) { const lo = ((i + .5) / W) * Math.PI * 2, r = ballAt(b, cy * Math.cos(lo), y, cy * Math.sin(lo)), o = (j * W + i) * 4; px[o] = r.c[0]; px[o + 1] = r.c[1]; px[o + 2] = r.c[2]; px[o + 3] = 255; bump[o] = r.h * 255; bump[o + 1] = r.g * 255; bump[o + 3] = 255 } }
}

export const JUBEL: Record<string, { clip: string; icon: string; from: number; to: number }> = {
  arme: { clip: 'jubel', icon: '🙌', from: 0, to: 99 }, soelden: { clip: 'apresski', icon: '🦆', from: 0, to: 99 }, moonwalk: { clip: 'moonwalk', icon: '🕺', from: 0, to: 99 },
  kasatschok: { clip: 'kasatschok', icon: '🪗', from: 0, to: 99 }, rad: { clip: 'rad', icon: '🤸', from: 0, to: 99 }, salto: { clip: 'salto', icon: '🌀', from: 0, to: 99 },
}
