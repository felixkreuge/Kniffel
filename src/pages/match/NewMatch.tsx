import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { Sheet, Toggle, useToast } from '../../components/ui'
import { CoinIcon } from '../../components/Coins'
import type { Profile } from '../../lib/types'
import { GAMES, GameKind } from './types'

type Settings = Record<string, unknown>
const DEFAULTS: Record<GameKind, Settings> = {
  ships: { touch: false, again: true, salvo: false },
  schocken: { halves: 2, flip6: true },
  maumau: { seven: true, stack7: true, eight: true, jack: true, ace: false, rounds: 'multi' },
  slf: { rounds: 5, time: 90, cats: ['Stadt', 'Land', 'Fluss', 'Name', 'Tier', 'Beruf'] },
}
export const SLF_EXTRA = ['Marke', 'Fußballverein', 'Essen & Trinken', 'Promi', 'Berliner Kiez', 'Film/Serie', 'Sportart']
const STAKES = [0, 50, 100, 250, 500, 1000]

export function NewMatchSheet({ game, onClose }: { game: GameKind | null; onClose: () => void }) {
  const { profile } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const info = game ? GAMES[game] : null
  const [mode, setMode] = useState<'live' | 'async'>('live')
  const [rawSettings, setSettings] = useState<Settings>({})
  const [stake, setStake] = useState(0)
  const [max, setMax] = useState(2)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Profile[]>([])
  const [recent, setRecent] = useState<{ id: string; name: string }[]>([])
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!game) return
    setSettings({ ...DEFAULTS[game], __game: game }); setPicked([]); setQ(''); setMax(Math.min(GAMES[game].max, game === 'ships' ? 2 : 4))
    supabase.rpc('player_stats').then(({ data }) => setRecent(((data?.opponents ?? []) as { id: string; name: string }[]).slice(0, 6)))
  }, [game])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('profiles').select('*').ilike('username', `%${q.trim().toLowerCase()}%`).neq('id', profile!.id).limit(8)
      setFound((data as Profile[]) ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [q, profile])

  if (!game || !info) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  // Erster Render nach Spielwechsel: Effekt hat Defaults evtl. noch nicht gesetzt
  const settings: Settings = rawSettings.__game === game ? rawSettings : { ...DEFAULTS[game], __game: game }
  const set = (k: string, v: unknown) => setSettings((s) => ({ ...s, [k]: v }))
  const toggle = (f: { id: string; name: string }) => setPicked((ps) => ps.some((p) => p.id === f.id) ? ps.filter((p) => p.id !== f.id) : ps.length >= info.max - 1 ? ps : [...ps, f])

  const create = async (withFriends: boolean) => {
    setBusy(true)
    const { data, error } = await supabase.rpc('match_create', {
      p_game: game, p_mode: mode, p_settings: Object.fromEntries(Object.entries(settings).filter(([k]) => k !== '__game')), p_opponents: withFriends ? picked.map((p) => p.id) : null, p_max: max, p_stake: stake,
    })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    onClose()
    nav(`/match/${data}`)
  }

  const list = q.trim().length >= 2 ? found.map((f) => ({ id: f.id, name: f.display_name })) : recent
  return (
    <Sheet open={!!game} onClose={onClose} title={`${info.icon} ${info.name}`}>
      <div className="flex flex-col gap-3 pb-2" data-testid="new-match">
        {/* Modus */}
        <div className="grid grid-cols-2 gap-2">
          {([['live', '🔴 Live', 'Alle gleichzeitig'], ['async', '⏳ Nebenbei', 'Zug um Zug, wann du willst']] as const).map(([k, t, d]) => (
            <button key={k} type="button" onClick={() => setMode(k)} data-testid={`mode-${k}`}
              className={`rounded-2xl p-3 text-left border-2 ${mode === k ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
              <div className="font-black">{t}</div><div className="text-[11px] text-muted">{d}</div>
            </button>
          ))}
        </div>

        {/* Regeln */}
        <div className="glass rounded-2xl px-4 divide-y divide-white/10">
          {game === 'ships' && <>
            <Toggle on={!settings.touch} onChange={(v) => set('touch', !v)} label="Schiffe dürfen sich nicht berühren" />
            <Toggle on={!!settings.again} onChange={(v) => set('again', v)} label="Treffer = nochmal schießen" />
            <Toggle on={!!settings.salvo} onChange={(v) => set('salvo', v)} label="Salve" hint="So viele Schüsse wie eigene Schiffe schwimmen" />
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
          <div className="text-sm font-bold">Kumpels direkt einladen {info.max > 2 ? `(bis ${info.max - 1})` : ''}</div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Benutzername suchen…" data-testid="match-search" autoCapitalize="none"
            className="h-11 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
          {list.map((f) => {
            const on = picked.some((p) => p.id === f.id)
            return (
              <button key={f.id} type="button" onClick={() => toggle(f)} data-testid={`match-pick-${f.name}`}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 ${on ? 'bg-cyan/20 ring-1 ring-cyan' : 'bg-white/5'}`}>
                <span className="flex-1 text-left font-bold">{f.name}</span><span className="font-black">{on ? '✓' : '+'}</span>
              </button>
            )
          })}
          <motion.button whileTap={{ scale: 0.97 }} disabled={busy || picked.length === 0} onClick={() => create(true)} data-testid="match-go"
            className="h-12 rounded-xl btn-primary font-black disabled:opacity-40">
            {picked.length === 0 ? 'Kumpels auswählen' : `Los mit ${picked.map((p) => p.name).join(', ')}`}
          </motion.button>
        </div>

        {/* oder Code */}
        <div className="glass rounded-2xl p-3 flex flex-col gap-2">
          <div className="text-sm font-bold">… oder mit Code / Link</div>
          {info.max > 2 && (
            <div className="flex gap-1.5">
              {Array.from({ length: info.max - 1 }, (_, i) => i + 2).map((n) => (
                <button key={n} type="button" onClick={() => setMax(n)} data-testid={`match-max-${n}`} className={`flex-1 h-10 rounded-xl font-black ${max === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>
              ))}
            </div>
          )}
          <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => create(false)} data-testid="match-code"
            className="h-12 rounded-xl btn-white font-black">Code erstellen</motion.button>
        </div>
      </div>
    </Sheet>
  )
}
