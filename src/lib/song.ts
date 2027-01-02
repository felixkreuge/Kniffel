// Der Kniffel-Song: 12 Sekunden Party, wenn ein Kniffel fällt.
// Für alle: „Oh Oh Tirol“ (scripts/kniffel-song). Eigener Song = Datei, die nur auf diesem Handy liegt (IndexedDB).
import { useSyncExternalStore } from 'react'
import { audio, fx, soundOn } from './fx'
import five from '../assets/song/kracher.mp3'
import sixes from '../assets/song/kracher6.mp3'

export const SONG_SEC = 12
export type SongMode = 'party' | 'own' | 'short'
const KEY = 'kniffel-song'
export const songMode = (): SongMode => { try { const m = localStorage.getItem(KEY); return m === 'own' || m === 'short' ? m : 'party' } catch { return 'party' } }
export const setSongMode = (m: SongMode) => { try { localStorage.setItem(KEY, m) } catch { /* egal */ } }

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
const party: Partial<Record<string, AudioBuffer>> = {}
let own: Src | null = null
const toBuffer = (a: BaseAudioContext, cut: Float32Array[], rate: number) => {
  const b = a.createBuffer(cut.length, Math.max(1, cut[0].length), rate)
  cut.forEach((c, i) => b.getChannelData(i).set(c)); return b
}
/** Beim Öffnen einer Partie laden, damit der Song beim Kniffel ohne Verzögerung losgeht */
export async function prepareSong() {
  const a = audio(); if (!a || songMode() === 'short') return
  if (songMode() === 'own' && !own) { const o = await loadOwn(); if (o) own = { buf: toBuffer(a, o.cut, o.rate), bass: o.bass } }
  await Promise.all([five, sixes].map(async (u) => { try { party[u] ??= await a.decodeAudioData(await (await fetch(u)).arrayBuffer()) } catch { /* kein Netz: dann die kurze Fanfare */ } }))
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

export interface Playing { id: number; six: boolean; test: boolean }
let now: Playing | null = null, halt: (() => void) | null = null, ids = 0
const subs = new Set<() => void>()
const set = (p: Playing | null) => { now = p; subs.forEach((f) => f()) }
export const useSong = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => now)
export function stopSong() { halt?.(); halt = null; if (now) set(null) }

function start({ buf, bass }: Src, six: boolean, ready: boolean, test = false): boolean {
  const a = audio(); if (!a) return false
  stopSong()
  const src = a.createBufferSource(); src.buffer = buf
  const vol = a.createGain(); vol.gain.value = 0.95
  ;(ready ? src : bassChain(a, src, bass)).connect(vol).connect(a.destination)
  const id = ++ids
  let over = false
  halt = () => { if (over) return; over = true; vol.gain.setTargetAtTime(0, a.currentTime, 0.06); try { src.stop(a.currentTime + 0.3) } catch { /* lief noch nicht */ } }
  src.onended = () => { src.disconnect(); vol.disconnect(); if (now?.id === id) { over = true; halt = null; set(null) } }
  const go = () => { if (!over) src.start() }
  // Wer die App noch nicht berührt hat, darf vom Browser aus keinen Ton hören. Dann lieber gar nicht als irgendwann später
  if (a.state === 'running') go()
  else { const t = Date.now(); a.resume().then(() => { if (Date.now() - t < 1500) go(); else if (now?.id === id) stopSong() }).catch(() => {}); setTimeout(() => { if (a.state !== 'running' && now?.id === id) stopSong() }, 1500) }
  set({ id, six, test })
  return true
}
/** Ein Kniffel ist gefallen. six = Sechs Gleiche im 6er-Kniffel */
export function kniffelParty(six: boolean) {
  const mode = songMode(), p = party[six ? sixes : five]
  const s = !soundOn() || mode === 'short' ? null : mode === 'own' && own ? own : p ? { buf: p, bass: false } : null
  fx.kniffel(!!s && start(s, six, s !== own))
}
/** Probehören in den Einstellungen */
export async function testParty(six: boolean) { await prepareSong(); const p = party[six ? sixes : five]; return !!p && start({ buf: p, bass: false }, six, true, true) }
export function testOwn(cut: Float32Array[], rate: number, bass: boolean) { const a = audio(); return !!a && start({ buf: toBuffer(a, cut, rate), bass }, false, false, true) }

/** Einmal beim Start: Ton beim ersten Tippen freischalten, damit auch Zuschauer den Song hören; weg vom Bildschirm = aus */
export function startSong() {
  for (const e of ['pointerup', 'click']) addEventListener(e, () => { audio() }, { passive: true })
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSong() })
}
