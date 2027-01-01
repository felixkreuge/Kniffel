import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { Sheet, Toggle, useToast } from '../../components/ui'
import { CoinIcon } from '../../components/Coins'
import { Mate, findPlayers, loadMates } from '../../lib/friends'
import { OnlineDot } from '../../components/Friends'
import { GAMES, PlayMode, SaalGame } from './types'

type Settings = Record<string, unknown>
const DEFAULTS: Record<SaalGame, Settings> = {
  ships: { touch: false, again: true, salvo: false, specials: true },
  schocken: { halves: 2, flip6: true },
  maumau: { seven: true, stack7: true, eight: true, jack: true, ace: false, rounds: 'multi' },
  slf: { rounds: 5, time: 90, cats: ['Stadt', 'Land', 'Fluss', 'Name', 'Tier', 'Beruf'] },
}
/** Zuletzt gewählter Modus beim Schiffe versenken */
const EXTRAS_KEY = 'ships-extras'
const loadExtras = () => { try { return localStorage.getItem(EXTRAS_KEY) !== '0' } catch { return true } }
const saveExtras = (on: boolean) => { try { localStorage.setItem(EXTRAS_KEY, on ? '1' : '0') } catch { /* egal */ } }
const defaultsOf = (g: SaalGame): Settings => ({ ...DEFAULTS[g], ...(g === 'ships' ? { specials: loadExtras() } : {}), __game: g })
export const SLF_EXTRA = ['Marke', 'Fußballverein', 'Essen & Trinken', 'Promi', 'Berliner Kiez', 'Film/Serie', 'Sportart']
const STAKES = [0, 50, 100, 250, 500, 1000]

export function NewMatchSheet({ game, friend, onClose }: { game: SaalGame | null; friend?: Mate; onClose: () => void }) {
  const { profile } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const info = game ? GAMES[game] : null
  const [mode, setMode] = useState<PlayMode>('live')
  const [bots, setBots] = useState(1)
  const [names, setNames] = useState<string[]>([])
  const [rawSettings, setSettings] = useState<Settings>({})
  const [stake, setStake] = useState(0)
  const [max, setMax] = useState(2)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Mate[]>([])
  const [recent, setRecent] = useState<Mate[]>([])
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!game) return
    setSettings(defaultsOf(game)); setBots(1); setNames([profile?.display_name ?? 'Spieler 1', 'Spieler 2']); setMode((md) => (GAMES[game].modes[md] && !(friend && (md === 'bot' || md === 'local')) ? md : 'live')); setPicked(friend ? [friend] : []); setQ(''); setMax(Math.min(GAMES[game].max, game === 'ships' ? 2 : 4))
    loadMates().then(setRecent)
  }, [game, friend])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      setFound(await findPlayers(q, profile!.id, 8))
    }, 250)
    return () => clearTimeout(t)
  }, [q, profile])

  if (!game || !info) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  // Erster Render nach Spielwechsel: Effekt hat Defaults evtl. noch nicht gesetzt
  const settings: Settings = rawSettings.__game === game ? rawSettings : defaultsOf(game)
  // Schiffe versenken: Duell zu zweit oder Seeschlacht mit 3 bis 6
  const sea = game === 'ships' && !!settings.multi
  const maxP = game === 'ships' && !sea ? 2 : info.max, minP = sea ? 3 : info.min
  const setSea = (on: boolean) => {
    setSettings((s) => ({ ...s, multi: on })); setMax(on ? 4 : 2); setBots(on ? 3 : 1); setPicked((ps) => (on ? ps : ps.slice(0, 1)))
    if (on && mode === 'local') setMode('live')
  }
  const set = (k: string, v: unknown) => setSettings((s) => ({ ...s, [k]: v }))
  const toggle = (f: { id: string; name: string }) => setPicked((ps) => ps.some((p) => p.id === f.id) ? ps.filter((p) => p.id !== f.id) : ps.length >= maxP - 1 ? ps : [...ps, f])

  const cleanSettings = () => Object.fromEntries(Object.entries(settings).filter(([k]) => k !== '__game'))
  const create = async (withFriends: boolean) => {
    setBusy(true)
    const { data, error } = await supabase.rpc('match_create', {
      p_game: game, p_mode: mode, p_settings: cleanSettings(), p_opponents: withFriends ? picked.map((p) => p.id) : null, p_max: max, p_stake: stake,
    })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    onClose()
    nav(`/match/${data}`)
  }

  const createBot = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('match_create', { p_game: game, p_mode: 'bot', p_settings: cleanSettings(), p_opponents: null, p_max: bots + 1, p_stake: 0 })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    onClose()
    nav(`/match/${data}`)
  }
  const startLocal = () => {
    const ns = names.map((n, i) => n.trim() || `Spieler ${i + 1}`)
    try { sessionStorage.setItem('saal-local', JSON.stringify({ game, names: ns, settings: cleanSettings() })) } catch { /* egal */ }
    onClose()
    nav(`/play/${game}`)
  }
  const MODES: [PlayMode, string, string][] = [['live', '🔴 Live', 'Alle gleichzeitig'], ['async', '⏳ Nebenbei', 'Zug um Zug, wann du willst'],
    ['bot', '🤖 Gegen Bot', 'Üben ohne Coins'], ['local', '📱 Pass & Play', 'Ein Handy für alle']]

  const list: Mate[] = q.trim().length >= 2 ? found : recent
  return (
    <Sheet open={!!game} onClose={onClose} title={`${info.icon} ${info.name}`}>
      <div className="flex flex-col gap-3 pb-2" data-testid="new-match">
        {game === 'ships' && (
          <div className="grid grid-cols-2 gap-2">
            {([[false, '⚔️ Duell', 'Eins gegen eins'], [true, '🌊 Seeschlacht', '3 bis 6, jeder gegen jeden']] as const).map(([on, t, d]) => (
              <button key={t} type="button" onClick={() => setSea(on)} aria-pressed={sea === on} data-testid={on ? 'ships-multi' : 'ships-duel'}
                className={`min-h-16 rounded-2xl p-3 text-left border-2 ${sea === on ? 'border-gold bg-gold/10' : 'border-white/10 bg-white/5'}`}>
                <div className="font-black">{t}</div><div className="text-xs text-muted leading-tight">{d}</div>
              </button>
            ))}
          </div>
        )}
        {/* Modus */}
        <div className="grid grid-cols-2 gap-2">
          {MODES.filter(([k]) => (!friend || k === 'live' || k === 'async') && !(sea && k === 'local')).map(([k, t, d]) => (
            <button key={k} type="button" onClick={() => setMode(k)} data-testid={`saal-mode-${k}`} disabled={!info.modes[k]}
              className={`rounded-2xl p-3 text-left border-2 disabled:opacity-30 ${mode === k ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
              <div className="font-black">{t}</div><div className="text-[11px] text-muted">{sea && k === 'async' ? 'Runde um Runde, wann ihr wollt' : d}</div>
            </button>
          ))}
        </div>

        {/* Spielmodus: gleiche Optik, mit oder ohne Extras */}
        {game === 'ships' && (
          <div>
            <div className="text-sm font-bold mb-2">Spielmodus</div>
            <div className="grid grid-cols-2 gap-2">
              {([[false, '⚓ Klassisch', 'Nur schießen, wie auf Papier'], [true, '🚀 Mit Extras', 'Aufklärer, Bombe und Torpedo']] as const).map(([on, t, d]) => (
                <button key={t} type="button" onClick={() => { set('specials', on); saveExtras(on) }} aria-pressed={!!settings.specials === on} data-testid={on ? 'ships-mode-extras' : 'ships-mode-classic'}
                  className={`min-h-16 rounded-2xl p-3 text-left border-2 ${!!settings.specials === on ? 'border-gold bg-gold/10' : 'border-white/10 bg-white/5'}`}>
                  <div className="font-black">{t}</div><div className="text-xs text-muted leading-tight">{d}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Regeln */}
        <div className="glass rounded-2xl px-4 divide-y divide-white/10">
          {game === 'ships' && <>
            <Toggle on={!settings.touch} onChange={(v) => set('touch', !v)} label="Schiffe dürfen sich nicht berühren" />
            {!sea && <><Toggle on={!!settings.again} onChange={(v) => set('again', v)} label="Treffer = nochmal schießen" />
            <Toggle on={!!settings.salvo} onChange={(v) => set('salvo', v)} label="Salve" hint="So viele Schüsse wie eigene Schiffe schwimmen" /></>}
          </>}
          {game === 'schocken' && <>
            <Toggle on={settings.halves === 2} onChange={(v) => set('halves', v ? 2 : 1)} label="Zwei Halbzeiten + Finale" hint="Aus = Kurzvariante mit einer Halbzeit" />
            <Toggle on={!!settings.flip6} onChange={(v) => set('flip6', v)} label="Sechsen drehen" hint="Zwei Sechsen → eine Eins" />
          </>}
          {game === 'maumau' && <>
            <Toggle on={!!settings.seven} onChange={(v) => set('seven', v)} label="7: Nächster zieht 2" />
            <Toggle on={!!settings.stack7} onChange={(v) => set('stack7', v)} label="7er stapeln" hint="Mit eigener 7 weitergeben" />
            <Toggle on={!!settings.eight} onChange={(v) => set('eight', v)} label="8: Aussetzen" />
            <Toggle on={!!settings.jack} onChange={(v) => set('jack', v)} label="Bube wünscht" hint="Auf alles legbar, Farbe wünschen" />
            <Toggle on={!!settings.ace} onChange={(v) => set('ace', v)} label="Ass: nochmal legen" />
            <Toggle on={settings.rounds === 'multi'} onChange={(v) => set('rounds', v ? 'multi' : 'single')} label="Mehrere Runden bis 100 Punkte" hint="Aus = eine Runde" />
          </>}
          {game === 'slf' && <>
            <div className="py-3">
              <div className="font-semibold mb-2">Kategorien</div>
              <div className="flex flex-wrap gap-1.5">
                {['Stadt', 'Land', 'Fluss', 'Name', 'Tier', 'Beruf', ...SLF_EXTRA].map((c) => {
                  const on = (settings.cats as string[]).includes(c)
                  return <button key={c} type="button" onClick={() => {
                    const cats = settings.cats as string[]
                    set('cats', on ? cats.filter((x) => x !== c) : cats.length >= 8 ? cats : [...cats, c])
                  }} className={`text-xs font-bold rounded-full px-3 py-1.5 ${on ? 'bg-cyan text-night' : 'bg-white/10'}`}>{c}</button>
                })}
              </div>
              <div className="text-[11px] text-muted mt-1">5 bis 8 Kategorien</div>
            </div>
            <div className="py-3 flex items-center gap-2">
              <span className="flex-1 font-semibold">Runden</span>
              {[3, 5, 7, 10].map((n) => <button key={n} type="button" onClick={() => set('rounds', n)} data-testid={`slf-rounds-${n}`} className={`w-10 h-9 rounded-xl font-black ${settings.rounds === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>)}
            </div>
            <div className="py-3 flex items-center gap-2">
              <span className="flex-1 font-semibold">Zeit</span>
              {[60, 90, 120].map((n) => <button key={n} type="button" onClick={() => set('time', n)} className={`w-12 h-9 rounded-xl font-black ${settings.time === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}s</button>)}
            </div>
          </>}
        </div>

        {mode === 'bot' && (
          <div className="glass rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-sm font-bold">Wie viele Bots? <span className="text-[11px] text-muted font-normal">· keine Coins, halbe XP</span></div>
            {maxP > 2 && (
              <div className="flex gap-1.5">
                {Array.from({ length: maxP - minP + 1 }, (_, i) => i + minP - 1).map((n) => (
                  <button key={n} type="button" onClick={() => setBots(n)} data-testid={`bots-${n}`} className={`flex-1 h-10 rounded-xl font-black ${bots === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>
                ))}
              </div>
            )}
            <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={createBot} data-testid="match-bot-go" className="h-12 rounded-xl btn-primary font-black disabled:opacity-40">
              Los gegen {bots === 1 ? 'Kalle 🤖' : `${bots} Bots 🤖`}
            </motion.button>
          </div>
        )}
        {mode === 'local' && (
          <div className="glass rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-sm font-bold">Wer spielt mit? <span className="text-[11px] text-muted font-normal">· ohne Coins und Statistik</span></div>
            {names.map((n, i) => (
              <div key={i} className="flex gap-2">
                <input value={n} maxLength={14} onChange={(e) => setNames((ns) => ns.map((x, j) => (j === i ? e.target.value : x)))} data-testid={`local-name-${i}`}
                  className="flex-1 h-11 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
                {names.length > info.min && <button type="button" onClick={() => setNames((ns) => ns.filter((_, j) => j !== i))} className="w-11 h-11 rounded-xl bg-white/10 font-black" aria-label="Entfernen">✕</button>}
              </div>
            ))}
            {names.length < maxP && (
              <button type="button" onClick={() => setNames((ns) => [...ns, `Spieler ${ns.length + 1}`])} data-testid="local-add" className="h-10 rounded-xl border border-dashed border-white/25 font-bold text-sm">+ Mitspieler</button>
            )}
            <motion.button whileTap={{ scale: 0.97 }} onClick={startLocal} data-testid="match-local-go" className="h-12 rounded-xl btn-primary font-black">Los – Handy rumgeben 📱</motion.button>
          </div>
        )}

        {(mode === 'live' || mode === 'async') && <>
        {/* Einsatz */}
        <div className="glass rounded-2xl p-3">
          <div className="text-sm font-bold mb-2 flex items-center gap-1">Um Coins spielen <CoinIcon size={14} /> <span className="text-[11px] text-muted font-normal">· Sieger nimmt den Pott</span></div>
          <div className="flex gap-1.5">
            {STAKES.map((s) => (
              <button key={s} type="button" disabled={s > (profile?.coins ?? 0)} onClick={() => setStake(s)} data-testid={`stake-${s}`}
                className={`flex-1 h-10 rounded-xl font-black text-xs disabled:opacity-30 ${stake === s ? 'bg-gold text-night' : 'bg-white/10'}`}>{s === 0 ? 'Ohne' : s >= 1000 ? `${s / 1000}k` : s}</button>
            ))}
          </div>
        </div>

        {/* Kumpels direkt */}
        <div className="glass rounded-2xl p-3 flex flex-col gap-2">
          <div className="text-sm font-bold">Kumpels direkt einladen {maxP > 2 ? `(${sea ? '2 ' : ''}bis ${maxP - 1})` : ''}</div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name suchen…" data-testid="match-search" autoCapitalize="none"
            className="h-11 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
          {list.map((f) => {
            const on = picked.some((p) => p.id === f.id)
            return (
              <button key={f.id} type="button" onClick={() => toggle({ id: f.id, name: f.name })} data-testid={`match-pick-${f.name}`}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 ${on ? 'bg-cyan/20 ring-1 ring-cyan' : 'bg-white/5'}`}>
                {f.online && <OnlineDot on />}<span className="flex-1 text-left font-bold">{f.name}</span><span className="font-black">{on ? '✓' : '+'}</span>
              </button>
            )
          })}
          <motion.button whileTap={{ scale: 0.97 }} disabled={busy || picked.length < minP - 1} onClick={() => create(true)} data-testid="match-go"
            className="h-12 rounded-xl btn-primary font-black disabled:opacity-40">
            {picked.length === 0 ? 'Kumpels auswählen' : picked.length < minP - 1 ? `Noch ${minP - 1 - picked.length} für die Seeschlacht` : `Los mit ${picked.map((p) => p.name).join(', ')}`}
          </motion.button>
        </div>

        {/* oder per Link */}
        {!friend && <div className="glass rounded-2xl p-3 flex flex-col gap-2">
          <div className="text-sm font-bold">… oder per Link einladen</div>
          {maxP > 2 && (
            <div className="flex gap-1.5">
              {Array.from({ length: maxP - minP + 1 }, (_, i) => i + minP).map((n) => (
                <button key={n} type="button" onClick={() => setMax(n)} data-testid={`match-max-${n}`} className={`flex-1 h-10 rounded-xl font-black ${max === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>
              ))}
            </div>
          )}
          <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => create(false)} data-testid="match-code"
            className="h-12 rounded-xl btn-white font-black">Link erstellen</motion.button>
        </div>}
        </>}
      </div>
    </Sheet>
  )
}
