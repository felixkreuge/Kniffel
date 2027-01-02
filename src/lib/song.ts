// Der Kniffel-Song: 12 Sekunden Party, wenn ein Kniffel fällt.
// „Oh Oh Tirol“ (scripts/kniffel-song) ist ein verstecktes Extra: läuft für den ganzen Tisch, wenn der Kniffel jemandem gelingt, der etwas aus der Sölden-Edition ausgerüstet hat. Eigener Song = Datei, die nur auf diesem Handy liegt (IndexedDB).
import { useSyncExternalStore } from 'react'
import { audio, fx, soundOn } from './fx'
import type { Profile } from './types'
import tirol from '../assets/song/tirol.mp3'

export const SONG_SEC = 12
export type SongMode = 'party' | 'own' | 'short'
const KEY = 'kniffel-song'
export const songMode = (): SongMode => { try { const m = localStorage.getItem(KEY); return m === 'own' || m === 'short' ? m : 'party' } catch { return 'party' } }
export const setSongMode = (m: SongMode) => { try { localStorage.setItem(KEY, m) } catch { /* egal */ } }

// ── Versteckt ──
/** Hat die Person gerade etwas aus der Sölden-Edition ausgerüstet, das man beim Kniffeln sieht? (Besitz prüft der Server beim Ausrüsten) */
export const hasSoelden = (p?: Pick<Profile, 'cup' | 'dice' | 'background' | 'gear'> | null) =>
  !!p && (p.cup === 'soelden' || p.dice?.preset === 'soelden' || p.background === 'soelden' || p.gear?.felt === 'soelden')
/** Zum ersten Mal etwas davon ausgerüstet: das Geheimnis einmal vorspielen */
export async function revealSong(): Promise<boolean> {
  try { if (localStorage.getItem('kniffel-song-found')) return false; localStorage.setItem('kniffel-song-found', '1') } catch { return false }
  await prepareSong(true)
  if (party && soundOn()) { start({ buf: party, bass: false }, 'Oh Oh Tirol!', true); fx.kniffel(true) }
  return true
}

// ── Eigener Song ──
export interface OwnSong { name: string; file: Blob; start: number; bass: boolean; length: number; rate: number; cut: Float32Array[] }
const db = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('kniffel-song', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('song')
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error)
})
async function idb<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  try {
    return await new Promise<T>((ok, no) => { const t = d.transaction('song', mode), r = f(t.objectStore('song')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error) })
  } finally { d.close() }
}
export const loadOwn = () => idb<OwnSong | undefined>('readonly', (s) => s.get('own')).catch(() => undefined)
export async function saveOwn(o: OwnSong) { await idb('readwrite', (s) => s.put(o, 'own')); own = null }
export async function dropOwn() { await idb('readwrite', (s) => s.delete('own')); own = null }

/** Ausschnitt ab `start`, auf gleiche Lautheit gebracht, mit weichem Anfang und Ende */
export function cutSong(ch: Float32Array[], rate: number, start: number): Float32Array[] {
  const from = Math.max(0, Math.floor(start * rate)), out = ch.slice(0, 2).map((c) => c.slice(from, from + SONG_SEC * rate))
  const n = out[0]?.length ?? 0
  let sum = 0
  for (const c of out) for (let i = 0; i < n; i++) sum += c[i] * c[i]
  const rms = Math.sqrt(sum / Math.max(1, n * out.length)), gain = rms > 0.0005 ? Math.min(8, 0.24 / rms) : 1
  const a = Math.min(n, rate * 0.01), z = Math.min(n, rate * 0.5)
  for (const c of out) for (let i = 0; i < n; i++) c[i] *= gain * Math.min(1, i / a, (n - i) / z)
  return out
}

// ── Abspielen ──
type Src = { buf: AudioBuffer; bass: boolean }
let party: AudioBuffer | null = null
let own: Src | null = null
const toBuffer = (a: BaseAudioContext, cut: Float32Array[], rate: number) => {
  const b = a.createBuffer(cut.length, Math.max(1, cut[0].length), rate)
  cut.forEach((c, i) => b.getChannelData(i).set(c)); return b
}
/** Beim Öffnen einer Partie laden, damit der Song beim Kniffel ohne Verzögerung losgeht */
export async function prepareSong(tirolToo: boolean) {
  const a = audio(); if (!a) return
  if (songMode() === 'own' && !own) { const o = await loadOwn(); if (o) own = { buf: toBuffer(a, o.cut, o.rate), bass: o.bass } }
  if (tirolToo && !party && songMode() !== 'short') try { party = await a.decodeAudioData(await (await fetch(tirol)).arrayBuffer()) } catch { /* kein Netz: dann die kurze Fanfare */ }
}

/** Superbass: Tiefen hoch und dazu Obertöne, damit er auch aus kleinen Handy-Boxen drückt. Am Ende ein Begrenzer gegen Kratzen */
export function bassChain(a: BaseAudioContext, input: AudioNode, bass: boolean): AudioNode {
  const sum = a.createGain(); sum.gain.value = bass ? 0.8 : 1
  if (bass) {
    const shelf = a.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 110; shelf.gain.value = 9
    input.connect(shelf).connect(sum)
    const low = a.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 130
    const drive = a.createWaveShaper(); drive.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.tanh(4 * x) + 0.35 * x * x }) as Float32Array<ArrayBuffer>
    const band = a.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 260; band.Q.value = 0.6
    const g = a.createGain(); g.gain.value = 0.5
    input.connect(low).connect(drive).connect(band).connect(g).connect(sum)
  } else input.connect(sum)
  const lim = a.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 4; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12
  const out = a.createGain(); out.gain.value = 1
  sum.connect(lim).connect(out)
  return out
}

export interface Playing { id: number; title: string; test: boolean }
let now: Playing | null = null, halt: (() => void) | null = null, ids = 0
const subs = new Set<() => void>()
const set = (p: Playing | null) => { now = p; subs.forEach((f) => f()) }
export const useSong = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => now)
export function stopSong() { halt?.(); halt = null; if (now) set(null) }

function start({ buf, bass }: Src, title: string, ready: boolean, test = false): boolean {
  const a = audio(); if (!a) return false
  stopSong()
  const src = a.createBufferSource(); src.buffer = buf
  const vol = a.createGain(); vol.gain.value = 0.9
  ;(ready ? src : bassChain(a, src, bass)).connect(vol).connect(a.destination)
  const id = ++ids
  let over = false
  halt = () => { if (over) return; over = true; vol.gain.setTargetAtTime(0, a.currentTime, 0.06); try { src.stop(a.currentTime + 0.3) } catch { /* lief noch nicht */ } }
  src.onended = () => { src.disconnect(); vol.disconnect(); if (now?.id === id) { over = true; halt = null; set(null) } }
  const go = () => { if (!over) src.start() }
  // Wer die App noch nicht berührt hat, darf vom Browser aus keinen Ton hören. Dann lieber gar nicht als irgendwann später
  if (a.state === 'running') go()
  else { const t = Date.now(); a.resume().then(() => { if (Date.now() - t < 1500) go(); else if (now?.id === id) stopSong() }).catch(() => {}); setTimeout(() => { if (a.state !== 'running' && now?.id === id) stopSong() }, 1500) }
  set({ id, title, test })
  return true
}
/** Ein Kniffel ist gefallen. six = Sechs Gleiche im 6er-Kniffel, soelden = wer gewürfelt hat, trägt Sölden */
export function kniffelParty(six: boolean, soelden: boolean) {
  const mode = songMode()
  const s = !soundOn() || mode === 'short' ? null : mode === 'own' && own ? own : soelden && party ? { buf: party, bass: false } : null
  fx.kniffel(!!s && start(s, six ? '6er-Kniffel!' : 'Kniffel!', s !== own))
}
/** Probehören in den Einstellungen */
export async function testParty() { await prepareSong(true); return !!party && start({ buf: party, bass: false }, '', true, true) }
export function testOwn(cut: Float32Array[], rate: number, bass: boolean) { const a = audio(); return !!a && start({ buf: toBuffer(a, cut, rate), bass }, '', false, true) }

/** Einmal beim Start: Ton beim ersten Tippen freischalten, damit auch Zuschauer den Song hören; weg vom Bildschirm = aus */
export function startSong() {
  for (const e of ['pointerup', 'click']) addEventListener(e, () => { audio() }, { passive: true })
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSong() })
}
