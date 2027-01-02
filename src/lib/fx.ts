// Sound (WebAudio, ohne Dateien), Vibration, Konfetti
import confetti from 'canvas-confetti'

let ctx: AudioContext | null = null
const KEY = 'kniffel-sound'
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export const setSoundOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* egal */ } }

function ac() {
  if (!soundOn()) return null
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    return ctx
  } catch { return null }
}

/** Gemeinsamer Tonausgang (null, wenn stumm) */
export const audio = () => ac()

function click(t: number, freq: number, vol = 0.25, dur = 0.05) {
  const a = ac(); if (!a) return
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3)
  const src = a.createBufferSource(); src.buffer = buf
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 2.5
  const g = a.createGain(); g.gain.value = vol
  src.connect(f).connect(g).connect(a.destination)
  src.start(a.currentTime + t)
}

function tone(t: number, freq: number, dur = 0.12, vol = 0.12, type: OscillatorType = 'triangle') {
  const a = ac(); if (!a) return
  const o = a.createOscillator(); o.type = type; o.frequency.value = freq
  const g = a.createGain()
  g.gain.setValueAtTime(0, a.currentTime + t)
  g.gain.linearRampToValueAtTime(vol, a.currentTime + t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + t + dur)
  o.connect(g).connect(a.destination)
  o.start(a.currentTime + t); o.stop(a.currentTime + t + dur + 0.02)
}

/** Rauschen mit wanderndem Tiefpass: Kanone, Explosion, Wasser */
function noise(t: number, dur: number, from: number, to: number, vol: number, type: BiquadFilterType = 'lowpass') {
  const a = ac(); if (!a) return
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2)
  const src = a.createBufferSource(); src.buffer = buf
  const f = a.createBiquadFilter(); f.type = type
  f.frequency.setValueAtTime(from, a.currentTime + t); f.frequency.exponentialRampToValueAtTime(to, a.currentTime + t + dur)
  const g = a.createGain(); g.gain.value = vol
  src.connect(f).connect(g).connect(a.destination)
  src.start(a.currentTime + t)
}
function sweep(t: number, from: number, to: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const a = ac(); if (!a) return
  const o = a.createOscillator(); o.type = type
  o.frequency.setValueAtTime(from, a.currentTime + t); o.frequency.exponentialRampToValueAtTime(to, a.currentTime + t + dur)
  const g = a.createGain(); g.gain.setValueAtTime(vol, a.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + t + dur)
  o.connect(g).connect(a.destination); o.start(a.currentTime + t); o.stop(a.currentTime + t + dur + 0.02)
}

export const vibrate = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* iOS kann's nicht */ } }

export const fx = {
  tick() { click(0, 3200, 0.1, 0.012) },
  shake() { for (let i = 0; i < 6; i++) click(i * 0.055, 1800 + Math.random() * 1500, 0.12, 0.03) },
  roll() {
    vibrate([18, 30, 18, 30, 25])
    for (let i = 0; i < 9; i++) click(0.15 + i * 0.07 + Math.random() * 0.03, 900 + Math.random() * 1600, 0.3 - i * 0.025)
  },
  hold() { vibrate(12); click(0, 2600, 0.18, 0.03) },
  /** Neue Nachricht im Gruppenchat */
  pop() { vibrate(12); tone(0, 740, 0.07, 0.08); tone(0.07, 1110, 0.09, 0.08) },
  score() { vibrate(20); tone(0, 660); tone(0.08, 990) },
  // Poker
  card() { noise(0, 0.07, 5200, 1800, 0.16, 'bandpass') },
  deal(n = 2) { for (let i = 0; i < n; i++) noise(i * 0.09, 0.06, 5200, 1800, 0.13, 'bandpass') },
  chips() { vibrate(10); for (let i = 0; i < 4; i++) click(i * 0.045 + Math.random() * 0.02, 3800 + Math.random() * 1800, 0.22, 0.03) },
  knock() { vibrate([8, 60, 8]); click(0, 320, 0.5, 0.06); click(0.13, 300, 0.45, 0.06) },
  muck() { noise(0, 0.14, 2600, 700, 0.14, 'bandpass') },
  allin() { vibrate([20, 30, 20, 30, 60]); for (let i = 0; i < 12; i++) click(i * 0.04 + Math.random() * 0.03, 3200 + Math.random() * 2400, 0.25, 0.035); sweep(0.05, 180, 60, 0.5, 0.2) },
  // Schiffe versenken
  cannon() { vibrate(25); noise(0, 0.35, 1400, 90, 0.5); sweep(0, 130, 40, 0.3, 0.35) },
  splash() { vibrate(10); noise(0, 0.55, 700, 2600, 0.16, 'bandpass'); noise(0.12, 0.5, 2500, 500, 0.08, 'bandpass') },
  boom() { vibrate([40, 30, 70]); noise(0, 0.8, 1800, 60, 0.7); sweep(0, 110, 28, 0.6, 0.5) },
  sink() { vibrate([80, 40, 80, 40, 220]); noise(0, 1.3, 2200, 45, 0.85); sweep(0, 95, 22, 1.1, 0.55); noise(0.5, 1.4, 300, 900, 0.12, 'bandpass'); for (let i = 0; i < 6; i++) sweep(0.8 + i * 0.12, 180 + i * 40, 420 + i * 60, 0.09, 0.05) },
  sonar() { vibrate(15); sweep(0, 1250, 1180, 0.9, 0.16); sweep(0.55, 1250, 1180, 0.8, 0.05) },
  torpedo() { vibrate([15, 40, 15]); noise(0, 1, 300, 900, 0.14, 'bandpass'); sweep(0, 90, 190, 0.9, 0.08, 'sawtooth') },
  zero() { vibrate([30, 40, 30]); tone(0, 220, 0.2, 0.1, 'sawtooth') },
  turn() { vibrate([10, 60, 10]); tone(0, 880, 0.08); tone(0.1, 1320, 0.1) },
  /** song = der Kniffel-Song läuft schon (lib/song.ts), dann ohne Fanfare */
  kniffel(song = false) {
    vibrate(song ? [60, 40, 60, 40, 200, 270, 90, 339, 90, 339, 90, 339, 90, 339, 200] : [60, 40, 60, 40, 200])
    if (!song) [523, 659, 784, 1047, 1319].forEach((f, i) => tone(i * 0.09, f, 0.25, 0.14))
    const colors = ['#005ca9', '#ffffff', '#3fd0ff', '#ffc83d']
    confetti({ particleCount: 160, spread: 100, origin: { y: 0.65 }, colors, disableForReducedMotion: true })
    setTimeout(() => confetti({ particleCount: 90, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors }), 250)
    setTimeout(() => confetti({ particleCount: 90, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors }), 400)
  },
  win() {
    vibrate([80, 50, 80, 50, 300])
    ;[392, 523, 659, 784].forEach((f, i) => tone(i * 0.12, f, 0.35, 0.14))
    confetti({ particleCount: 220, spread: 120, origin: { y: 0.5 }, colors: ['#005ca9', '#ffffff', '#ffc83d'] })
  },
}
