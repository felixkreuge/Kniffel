// Stadionklang, komplett im Browser erzeugt: Kulisse, Trommeln, Raunen, Torschrei, Ball, Netz, Pfosten, Pfiff
import { audio, soundOn, vibrate } from '../../../lib/fx'
type Nodes = { bed: GainNode; roar: GainNode; ooh: GainNode; stop: () => void }
let noiseBuf: AudioBuffer | null = null
function buf(a: AudioContext) { if (noiseBuf) return noiseBuf; const n = a.sampleRate * 3, b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0); let s = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; s = s * .985 + w * .12; d[i] = s + w * .18 } return (noiseBuf = b) }
export class Arena {
  private n: Nodes | null = null; private drum = 0; private beat = 0; mood = .2
  start() {
    const a = audio(); if (!a || this.n) return
    const out = a.createGain(); out.gain.value = .55; out.connect(a.destination)
    const src = a.createBufferSource(); src.buffer = buf(a); src.loop = true
    const mk = (freqs: [number, number, number][], g: number) => { const o = a.createGain(); o.gain.value = g; for (const [f, q, v] of freqs) { const b = a.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const h = a.createGain(); h.gain.value = v; src.connect(b).connect(h).connect(o) } o.connect(out); return o }
    const bed = mk([[280, .7, .8], [620, .9, .5], [1500, .8, .12]], 0), roar = mk([[520, .6, 1.6], [1050, .8, 1.5], [2400, .7, .5]], 0), ooh = mk([[330, 5, 3.2], [640, 6, 2]], 0)
    bed.gain.linearRampToValueAtTime(.5, a.currentTime + 1.5)
    const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = .23; lg.gain.value = .12; lfo.connect(lg).connect(bed.gain); lfo.start(); src.start()
    this.n = { bed, roar, ooh, stop: () => { try { src.stop(); lfo.stop(); out.disconnect() } catch { /* schon aus */ } } }
    this.drum = window.setInterval(() => this.tick(), 240)
  }
  stop() { clearInterval(this.drum); this.n?.stop(); this.n = null }
  private tick() { if (!soundOn()) { this.stop(); return } const i = this.beat++ % 16; if ([0, 3, 6, 8, 10].includes(i) && this.mood < .7) this.thump(.1, 82, .2); if ([12, 13, 14].includes(i) && this.mood < .7) this.hiss(0, .05, 1700, .035, 1.2) }
  private env(g: GainNode | undefined, peak: number, up: number, hold: number, down: number) { const a = audio(); if (!a || !g) return; const t = a.currentTime, p = g.gain; p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(peak, t + up); p.setValueAtTime(peak, t + up + hold); p.exponentialRampToValueAtTime(.0001, t + up + hold + down) }
  private thump(vol: number, f: number, dur: number, t = 0) { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(), s = a.currentTime + t; o.frequency.setValueAtTime(f * 1.7, s); o.frequency.exponentialRampToValueAtTime(f * .6, s + dur); g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(.0008, s + dur); o.connect(g).connect(a.destination); o.start(s); o.stop(s + dur + .02) }
  private hiss(t: number, dur: number, f: number, vol: number, q = .8) { const a = audio(); if (!a) return; const s = a.createBufferSource(), b = a.createBiquadFilter(), g = a.createGain(), n = a.currentTime + t; s.buffer = buf(a); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(0.0001, n); g.gain.linearRampToValueAtTime(vol, n + Math.min(.012, dur / 3)); g.gain.exponentialRampToValueAtTime(.0005, n + dur); s.connect(b).connect(g).connect(a.destination); s.start(n, Math.random() * 2); s.stop(n + dur + .02) }
  private ring(f: number, dur: number, vol: number, type: OscillatorType = 'sine', t = 0) { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(), s = a.currentTime + t; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(.0005, s + dur); o.connect(g).connect(a.destination); o.start(s); o.stop(s + dur + .02) }
  whistle() { const a = audio(); if (!a) return; for (const d of [0, .17]) { const o = a.createOscillator(), m = a.createOscillator(), mg = a.createGain(), g = a.createGain(), s = a.currentTime + d, L = d ? .32 : .11; o.type = 'triangle'; o.frequency.value = 2850; m.frequency.value = 38; mg.gain.value = 170; m.connect(mg).connect(o.frequency); g.gain.setValueAtTime(.0001, s); g.gain.linearRampToValueAtTime(.07, s + .015); g.gain.setValueAtTime(.07, s + L - .03); g.gain.linearRampToValueAtTime(.0001, s + L); o.connect(g).connect(a.destination); o.start(s); m.start(s); o.stop(s + L + .02); m.stop(s + L + .02) } }
  /** Anspannung vor dem Schuss */
  rise() { this.env(this.n?.roar, .22, .7, .1, .5) }
  kick(k: number) { vibrate(18 + k * 14); this.thump(.55 + k * .15, 95 - k * 8, .16); this.hiss(0, .05, 1500 + k * 500, .5 + k * .15) }
  net() { this.hiss(0, .34, 3600, .3, .6); this.hiss(.03, .25, 1800, .16) }
  post() { vibrate([30, 30, 60]); for (const [f, v] of [[410, .3], [1130, .22], [1990, .14], [3150, .08]]) this.ring(f, .9, v); this.thump(.4, 180, .08) }
  glove() { vibrate([25, 20, 40]); this.thump(.5, 150, .11); this.hiss(0, .09, 900, .6) }
  bounce(v: number) { this.thump(Math.min(.25, v * .05), 120, .07) }
  goal(big: number) { vibrate([60, 40, 60, 40, 160]); this.env(this.n?.roar, 1 + big * .5, .09, 1.3 + big, 2.4); this.mood = 1; setTimeout(() => { this.mood = .2 }, 3000) }
  groan() { this.env(this.n?.ooh, 1, .08, .45, 1.3); this.env(this.n?.roar, .3, .1, .2, .8) }
}
