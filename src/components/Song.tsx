import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import confetti from 'canvas-confetti'
import { useAuth } from '../lib/auth'
import { audio, fx, soundOn } from '../lib/fx'
import { cutSong, hasSoelden, dropOwn, loadOwn, prepareSong, saveOwn, setSongMode, SongMode, songMode, SONG_SEC, stopSong, testOwn, testParty, useSong } from '../lib/song'
import { Sheet, Spinner, Toggle, useToast } from './ui'

/** Takt des Songs: 140 BPM, erster Schlag bei 0,07 s */
const BEAT = 60 / 140, FIRST = 0.07
const COLORS = ['#005ca9', '#ffffff', '#3fd0ff', '#ffc83d']
const Bars = () => <span className="flex items-end gap-[3px] h-5" aria-hidden>{[0, 1, 2, 3].map((i) => <i key={i} className="song-bar w-1 h-5 rounded-full bg-gold origin-bottom" style={{ animationDelay: `${FIRST - BEAT * (1 + i * 0.3)}s` }} />)}</span>

/** Solange der Song läuft: Lichter, Konfetti im Takt und oben der Knopf zum Ausmachen */
export function SongParty() {
  const song = useSong()
  useEffect(() => {
    if (!song || song.test) return
    const shots = [8, 16, 25].map((n) => setTimeout(() => {
      for (const x of [0, 1]) confetti({ particleCount: 90, angle: x ? 120 : 60, spread: 75, startVelocity: 55, origin: { x, y: 0.75 }, colors: COLORS, disableForReducedMotion: true })
    }, (FIRST + n * BEAT) * 1000))
    return () => shots.forEach(clearTimeout)
  }, [song])
  return (
    <AnimatePresence>
      {song && !song.test && (
        <motion.div key={song.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 pointer-events-none overflow-hidden" data-testid="song-show">
          <div className="song-lights absolute inset-0" aria-hidden>{[0, 1, 2, 3].map((i) => <i key={i} className={`song-beam song-beam-${i}`} />)}</div>
          <div className="absolute inset-x-0 top-0 pt-safe flex justify-center">
            <motion.button type="button" initial={{ y: -60 }} animate={{ y: 0 }} onClick={stopSong} data-testid="song-stop" aria-label="Song ausmachen"
              className="pointer-events-auto h-12 px-4 rounded-full bg-navy border-2 border-gold flex items-center gap-3 font-black shadow-xl"><Bars />{song.title}<span className="text-xl">🔇</span></motion.button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
interface Loaded { name: string; file: Blob; ch: Float32Array[]; rate: number; length: number }
async function decode(file: Blob, name: string): Promise<Loaded> {
  const a = audio() ?? new AudioContext()
  const b = await a.decodeAudioData(await file.arrayBuffer())
  return { name, file, rate: b.sampleRate, length: b.duration, ch: Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i)) }
}

const MODES: { id: SongMode; icon: string; t: string; d: string }[] = [
  { id: 'party', icon: '🍻', t: 'Oh Oh Tirol', d: 'Dein Geheimnis: läuft, solange du Sölden trägst, für alle am Tisch' },
  { id: 'own', icon: '🎵', t: 'Eigener Song', d: 'Musikdatei von deinem Handy, mit Superbass' },
  { id: 'short', icon: '🔔', t: 'Immer nur Fanfare', d: 'Nie ein Song, egal wer würfelt' },
]
/** Ohne Sölden: nichts verraten */
const NORMAL: (typeof MODES)[number] = { id: 'party', icon: '🎲', t: 'Standard', d: 'Kurze Fanfare' }
/** Zeile im Profil + Fenster: was läuft beim Kniffel? */
export function SongSettings() {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState(songMode)
  const soelden = hasSoelden(useAuth().profile)
  const close = () => { stopSong(); setOpen(false); setMode(songMode()) }
  return (
    <>
      <button type="button" onClick={() => { fx.hold(); setMode(songMode()); setOpen(true) }} data-testid="song-open" className="w-full flex items-center gap-3 py-3 text-left">
        <div className="flex-1"><div className="font-semibold">Kniffel-Song</div><div className="text-xs text-muted">{(!soelden && mode === 'party' ? NORMAL : MODES.find((m) => m.id === mode)!).t}, bei jedem Kniffel am Tisch</div></div>
        <span className="text-muted text-xl">›</span>
      </button>
      <Sheet open={open} onClose={close} title="Kniffel-Song 🎶">{open && <Pick mode={mode} setMode={setMode} soelden={soelden} />}</Sheet>
    </>
  )
}

function Pick({ mode, setMode, soelden }: { soelden: boolean; mode: SongMode; setMode: (m: SongMode) => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const song = useSong()
  const pick = useRef<HTMLInputElement>(null)
  const [src, setSrc] = useState<Loaded | null>(null)
  const [start, setStart] = useState(0)
  const [bass, setBass] = useState(true)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    loadOwn().then(async (o) => {
      if (!o) return
      const l = await decode(o.file, o.name)
      if (alive.current) { setSrc((s) => s ?? l); setStart(o.start); setBass(o.bass); setSaved(true) }
    }).catch(() => {})
    return () => { alive.current = false }
  }, [])
  const last = src ? Math.max(0, src.length - SONG_SEC) : 0
  const choose = (m: SongMode) => { stopSong(); fx.hold(); setMode(m); if (m !== 'own' || saved) { setSongMode(m); prepareSong(false) } }
  const change = (f: () => void) => { stopSong(); f(); setSaved(false) }
  const open = async (f?: File) => {
    if (!f) return
    if (f.size > 40e6) return toast('Die Datei ist zu groß (höchstens 40 MB)', 'error')
    setBusy(true); stopSong()
    try { const l = await decode(f, f.name.replace(/\.[^.]+$/, '')); setSrc(l); setStart(0); setSaved(false) } catch { toast('Diese Datei lässt sich nicht abspielen', 'error') }
    setBusy(false)
  }
  const listen = () => { if (song) stopSong(); else if (!soundOn()) toast('Schalte erst „Sound & Vibration“ ein'); else if (src) testOwn(cutSong(src.ch, src.rate, start), src.rate, bass) }
  const party = () => { if (song) stopSong(); else if (!soundOn()) toast('Schalte erst „Sound & Vibration“ ein'); else testParty().then((ok) => { if (!ok) toast('Song lädt gerade nicht, nochmal versuchen', 'error') }) }
  const save = async () => {
    if (!src) return
    setBusy(true)
    try {
      await saveOwn({ name: src.name, file: src.file, start, bass, length: src.length, rate: src.rate, cut: cutSong(src.ch, src.rate, start) })
      setSongMode('own'); setSaved(true); await prepareSong(false); toast('Läuft ab jetzt bei jedem Kniffel 🎶', 'good')
    } catch { toast('Auf dem Handy ist kein Platz dafür', 'error') }
    setBusy(false)
  }
  const drop = async () => { stopSong(); await dropOwn().catch(() => {}); setSrc(null); setSaved(false); setSongMode('party'); setMode('party') }

  return (
    <div className="flex flex-col gap-2 pb-2">
      {MODES.map((m) => (m.id === 'party' && !soelden ? NORMAL : m)).map((m) => (
        <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => choose(m.id)} data-testid={`song-${m.id}`}
          className={`flex items-center gap-3 text-left rounded-2xl px-4 py-3 border-2 ${mode === m.id ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
          <span className="text-2xl">{m.icon}</span><span className="flex-1"><b className="block">{m.t}</b><span className="text-xs text-muted">{m.d}</span></span>
        </button>
      ))}
      {mode === 'party' && soelden && (
        <button type="button" onClick={party} data-testid="song-test" className="mt-1 h-14 rounded-2xl btn-gold font-black">{song ? '■ Stopp' : '▶ Anhören'}</button>
      )}
      {((mode === 'party' && soelden) || (mode === 'own' && saved)) && (
        <div className="order-last mt-1 flex flex-col gap-2">
          <div className="text-sm"><b>Im Spiel testen</b> <span className="text-muted">Gegen den Bot, jeder deiner Würfe ist ein Kniffel. Ohne Coins und Statistik.</span></div>
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((six) => <button key={String(six)} type="button" onClick={() => { if (!soundOn()) return toast('Schalte erst „Sound & Vibration“ ein'); stopSong(); nav(`/local/bot?test=1${six ? '&v=six' : ''}`) }} data-testid={six ? 'song-game6' : 'song-game'} className="h-14 rounded-2xl btn-primary font-black">{six ? '🎲 6er-Kniffel' : '🎲 Kniffel'}</button>)}
          </div>
        </div>
      )}
      {mode === 'own' && (
        <div className="flex flex-col gap-3 mt-1">
          <input ref={pick} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" className="hidden" data-testid="song-file" onChange={(e) => { open(e.target.files?.[0]); e.target.value = '' }} />
          {src && <>
            <div className="font-bold truncate" data-testid="song-name">{src.name}</div>
            <Wave src={src} start={start} last={last} onStart={(s) => change(() => setStart(s))} />
            <Toggle on={bass} onChange={(v) => change(() => setBass(v))} label="Superbass" hint="Drückt auch aus der kleinen Handy-Box" />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={listen} data-testid="song-listen" className="h-14 rounded-2xl glass font-black">{song ? '■ Stopp' : '▶ Anhören'}</button>
              <button type="button" onClick={save} disabled={busy || saved} data-testid="song-save" className="h-14 rounded-2xl btn-gold font-black disabled:opacity-60">{saved ? 'Gespeichert ✓' : 'Nehmen'}</button>
            </div>
          </>}
          <button type="button" onClick={() => pick.current?.click()} disabled={busy} data-testid="song-pick" className={`h-14 rounded-2xl font-black grid place-items-center ${src ? 'glass' : 'btn-primary'}`}>{busy ? <Spinner /> : src ? 'Andere Datei wählen' : 'Musikdatei wählen'}</button>
          {src && <button type="button" onClick={drop} data-testid="song-drop" className="h-12 font-bold text-loss">Eigenen Song löschen</button>}
          <p className="text-xs text-muted">Die Datei bleibt auf deinem Handy und wird nirgends hochgeladen. Nur du hörst sie, die anderen hören ihren eigenen Song.</p>
        </div>
      )}
    </div>
  )
}

/** Das ganze Lied als Balken, das goldene Stück läuft beim Kniffel */
function Wave({ src, start, last, onStart }: { src: Loaded; start: number; last: number; onStart: (s: number) => void }) {
  const bars = useMemo(() => {
    const c = src.ch[0], n = 64, w = Math.floor(c.length / n), step = Math.max(1, Math.floor(w / 400))
    const v = Array.from({ length: n }, (_, i) => { let m = 0; for (let k = i * w; k < (i + 1) * w; k += step) m += c[k] * c[k]; return Math.sqrt(m) })
    const top = Math.max(...v, 1e-6)
    return v.map((x) => Math.max(0.08, x / top))
  }, [src])
  const end = Math.min(src.length, start + SONG_SEC)
  const nudge = (d: number) => onStart(Math.min(last, Math.max(0, Math.round((start + d) * 2) / 2)))
  return (
    <div>
      <div className="relative h-16">
        <div className="absolute inset-0 flex items-center gap-[2px]" aria-hidden>{bars.map((b, i) => { const t = ((i + 0.5) / bars.length) * src.length; return <i key={i} className={`flex-1 rounded-full ${t >= start && t <= end ? 'bg-gold' : 'bg-white/20'}`} style={{ height: `${b * 100}%` }} /> })}</div>
        {last > 0 && <input type="range" min={0} max={last} step={0.5} value={start} onChange={(e) => onStart(Number(e.target.value))} aria-label="Startpunkt" data-testid="song-start" className="absolute inset-0 w-full h-full opacity-0" />}
      </div>
      <div className="flex items-center justify-between mt-2">
        <button type="button" onClick={() => nudge(-0.5)} disabled={start <= 0} aria-label="Früher" data-testid="song-minus" className="w-14 h-12 rounded-xl glass font-black disabled:opacity-30">‹</button>
        <span className="font-mono font-bold" data-testid="song-range">{time(start)}{start % 1 ? ',5' : ''} bis {time(end)}{end % 1 >= 0.5 ? ',5' : ''}</span>
        <button type="button" onClick={() => nudge(0.5)} disabled={start >= last} aria-label="Später" data-testid="song-plus" className="w-14 h-12 rounded-xl glass font-black disabled:opacity-30">›</button>
      </div>
    </div>
  )
}
