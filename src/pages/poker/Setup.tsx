// Tisch aufmachen: wer, was, um wie viel. Alles Weitere steckt unter „Mehr Einstellungen“
import { CHAT_MAX, type FromChat } from '../match/NewKniffel'
import { FaceDot } from '../../components/Avatar'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CoinIcon } from '../../components/Coins'
import { OnlineDot } from '../../components/Friends'
import { Sheet, Toggle, useToast } from '../../components/ui'
import { PRESETS, describe, makeLevels, type Growth, type PokerSettings, type PresetKey } from '../../games/poker/rules'
import { useAuth } from '../../lib/auth'
import { Mate, findPlayers, loadMates } from '../../lib/friends'
import { errText, supabase } from '../../lib/supabase'
import { fmt } from './parts'

export type Who = 'friends' | 'code' | 'bots'
interface Form {
  mode: 'live' | 'async'; format: 'tour' | 'cash'; preset: PresetKey | null
  start: number; sb: number; growth: Growth; own: number[]; every: number; unit: 'hands' | 'min'
  ante: boolean; secs: number; rebuys: number; rebuyLevels: number; payout: 1 | 2 | 3; open: boolean; limit: 'nl' | 'pl'
  bots: number; fill: number; botLevel: 1 | 2 | 3; maxHands: number; stake: number; max: number
  /** Cash Game: 1 = 100 Big Blinds, 2 = 50, 4 = 25 */
  cashSb: 1 | 2 | 4
}
const KEY = 'poker-setup'
const START: Form = { mode: 'live', format: 'tour', preset: 'klassisch', ...PRESETS.klassisch.set, own: [], unit: 'hands', ante: false, rebuys: 0, rebuyLevels: 4, payout: 1, open: true, limit: 'nl', bots: 3, fill: 0, botLevel: 3, maxHands: 0, stake: 0, max: 4, cashSb: 1 }
const load = (): Form => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return START } }
const STAKES = [0, 50, 100, 250, 500, 1000]

const cashBlind = (start: number, x: number) => Math.max(1, Math.round(start / 200)) * x

/** Aus dem Formular werden die Einstellungen für den Server */
function toSettings(f: Form, who: Who): PokerSettings {
  const cash = f.format === 'cash', stake = f.stake
  const start = cash ? stake || 1000 : f.start
  const sb = cash ? cashBlind(start, f.cashSb) : f.sb
  const levels = cash || f.every === 0 ? [sb] : f.growth === 'eigene' ? (f.own.length ? f.own : makeLevels(f.sb, 'normal', f.start)) : makeLevels(f.sb, f.growth, f.start)
  return {
    format: f.format, start, levels, every: cash ? 0 : f.every, unit: f.mode === 'async' && who !== 'bots' ? 'hands' : f.unit, ante: f.ante,
    secs: who === 'bots' || f.mode === 'async' ? 0 : f.secs, rebuys: cash ? 99 : f.rebuys, rebuyLevels: f.rebuyLevels, payout: f.payout, open: f.open, limit: f.limit,
    bots: who === 'bots' ? f.bots : f.fill, botLevel: stake ? 3 : f.botLevel, maxHands: cash ? f.maxHands : 0,
  }
}

function Choice<T extends string | number>({ value, options, onPick, id }: { value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void; id: string }) {
  return (
    <div className="flex gap-1.5">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" onClick={() => onPick(v)} aria-pressed={value === v} data-testid={`${id}-${v}`} className={`flex-1 min-w-0 h-12 rounded-xl font-black text-sm px-1 ${value === v ? 'bg-gold text-night' : 'bg-white/10'}`}>{l}</button>
      ))}
    </div>
  )
}
const Row = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <div className="py-3"><div className="font-semibold mb-1.5">{label}{hint && <span className="block text-xs text-muted font-normal">{hint}</span>}</div>{children}</div>
)

export function PokerSetup({ who: first, friend, chat, onClose }: { who: Who | null; friend?: Mate; chat?: FromChat; onClose: () => void }) {
  const { profile } = useAuth()
  const nav = useNavigate(), toast = useToast()
  const [who, setWho] = useState<Who>('friends')
  const [f, setF] = useState<Form>(load)
  const [more, setMore] = useState(false)
  const [picked, setPicked] = useState<Mate[]>([])
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Mate[]>([])
  const [mates, setMates] = useState<Mate[]>([])
  const [busy, setBusy] = useState(false)
  const set = (x: Partial<Form>) => setF((o) => ({ ...o, ...x }))
  /** Blinds oder Stapel von Hand geändert: keine Vorlage mehr */
  const tune = (x: Partial<Form>) => set({ ...x, preset: null })

  useEffect(() => { if (first) { setWho(first); setPicked(friend ? [friend] : []); setQ(''); if (chat) set({ max: CHAT_MAX(chat.n, 6) }); else loadMates().then(setMates) } }, [first, friend]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(f)) } catch { /* egal */ } }, [f])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      setFound(await findPlayers(q, profile!.id, 8))
    }, 250)
    return () => clearTimeout(t)
  }, [q, profile])

  const cfg = useMemo(() => toSettings(f, who), [f, who])
  const cash = f.format === 'cash', bots = who === 'bots', stake = f.stake
  const people = who === 'friends' ? picked.length + 1 : f.max
  const fillMax = 6 - people
  const fill = Math.min(f.fill, Math.max(0, fillMax))
  const list = q.trim().length >= 2 ? found : [...picked.filter((p) => !mates.some((m) => m.id === p.id)), ...mates]
  const tooPoor = stake > (profile?.coins ?? 0)

  const go = async () => {
    if (busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('match_create', {
      p_game: 'poker', p_mode: bots ? 'bot' : f.mode, p_settings: { ...cfg, bots: bots ? f.bots : fill },
      p_opponents: who === 'friends' ? picked.map((p) => p.id) : null, p_max: bots ? f.bots + 1 : f.max, p_stake: stake,
    })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    if (chat) { chat.done(data as string); return }
    onClose()
    nav(`/match/${data}`)
  }

  return (
    <Sheet open={!!first} onClose={onClose} title="Tisch aufmachen">
      <div className="flex flex-col gap-3 pb-2" data-testid="poker-setup">
        {!chat && <Choice id="poker-who" value={who} onPick={setWho} options={[['friends', '👥 Kumpels'], ['code', '🔗 Code'], ['bots', '🤖 Bots']] as const} />}

        {who === 'friends' && (
          <div className="glass rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-sm font-bold">Wer spielt mit? (bis 5)</div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name suchen…" data-testid="match-search" autoCapitalize="none" className="h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
            {list.map((p) => {
              const on = picked.some((x) => x.id === p.id)
              return (
                <button key={p.id} type="button" onClick={() => setPicked((ps) => (on ? ps.filter((x) => x.id !== p.id) : ps.length >= 5 ? ps : [...ps, p]))} data-testid={`match-pick-${p.name}`}
                  className={`h-12 flex items-center gap-2 rounded-xl px-3 ${on ? 'bg-cyan/20 ring-1 ring-cyan' : 'bg-white/5'}`}>
                  <FaceDot id={p.id} name={p.name} />{p.online && <OnlineDot on />}<span className="flex-1 text-left font-bold">{p.name}</span><span className="font-black">{on ? '✓' : '+'}</span>
                </button>
              )
            })}
            {!list.length && <div className="text-sm text-muted text-center py-1">{q.trim().length >= 2 ? 'Niemand gefunden' : 'Tipp den Namen deines Kumpels ein'}</div>}
          </div>
        )}
        {who === 'code' && (
          <div className="glass rounded-2xl p-3"><div className="text-sm font-bold mb-2">Wie viele Leute?</div>
            <Choice id="poker-max" value={f.max} onPick={(max) => set({ max })} options={[2, 3, 4, 5, 6].map((n) => [n, String(n)] as const)} /></div>
        )}
        {bots && (
          <div className="glass rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-sm font-bold">Wie viele Bots? <span className="text-xs text-muted font-normal">· {stake ? 'um Coins spielen sie immer stark' : 'Sieg +20 Coins, ab 5 Händen'}</span></div>
            <Choice id="poker-bots" value={f.bots} onPick={(n) => set({ bots: n })} options={[1, 2, 3, 4, 5].map((n) => [n, String(n)] as const)} />
            {!stake && <Choice id="poker-level" value={f.botLevel} onPick={(botLevel) => set({ botLevel })} options={[[1, 'Leicht'], [2, 'Normal'], [3, 'Stark']] as const} />}
          </div>
        )}

        {/* Turnier oder Cash Game */}
        <div className="grid grid-cols-2 gap-2">
          {([['tour', '🏆 Turnier', 'Blinds steigen, der Letzte gewinnt'], ['cash', '💵 Cash Game', 'Chips sind Coins, aufstehen jederzeit']] as const).map(([k, t, d]) => (
            <button key={k} type="button" onClick={() => set({ format: k })} aria-pressed={f.format === k} data-testid={`poker-format-${k}`} className={`min-h-16 rounded-2xl p-3 text-left border-2 ${f.format === k ? 'border-gold bg-gold/10' : 'border-white/10 bg-white/5'}`}>
              <div className="font-black">{t}</div><div className="text-xs text-muted leading-tight">{d}</div></button>
          ))}
        </div>
        {!cash && (
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
              <button key={k} type="button" onClick={() => set({ ...PRESETS[k].set, preset: k, unit: 'hands' })} aria-pressed={f.preset === k} data-testid={`poker-preset-${k}`} className={`rounded-2xl py-2 text-center border-2 ${f.preset === k ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
                <div className="text-xl">{PRESETS[k].icon}</div><div className="font-black text-sm">{PRESETS[k].name}</div><div className="text-[11px] text-muted">{PRESETS[k].hint}</div></button>
            ))}
          </div>
        )}

          <div className="glass rounded-2xl p-3">
            <div className="text-sm font-bold mb-2 flex items-center gap-1">{cash ? 'Einkauf in Coins' : 'Startgeld'} <CoinIcon size={14} /></div>
            <Choice id="stake" value={f.stake} onPick={(s) => set({ stake: s })} options={STAKES.map((s) => [s, s === 0 ? 'Ohne' : fmt(s)] as const)} />
            {tooPoor && <div className="text-sm text-loss font-bold mt-2">So viele Coins hast du gerade nicht.</div>}
          </div>
        {!bots && fillMax > 0 && (
          <div className="glass rounded-2xl p-3"><div className="text-sm font-bold mb-2">Freie Plätze mit Bots füllen</div>
            <Choice id="poker-fill" value={fill} onPick={(n) => set({ fill: n })} options={Array.from({ length: fillMax + 1 }, (_, n) => [n, n ? String(n) : 'Keine'] as const)} />
            {fill > 0 && !stake && <div className="mt-2"><Choice id="poker-level" value={f.botLevel} onPick={(botLevel) => set({ botLevel })} options={[[1, 'Leicht'], [2, 'Normal'], [3, 'Stark']] as const} /></div>}
          </div>
        )}

        <button type="button" onClick={() => setMore(!more)} data-testid="poker-more" className="h-12 rounded-2xl bg-white/8 font-bold flex items-center justify-between px-4"><span>⚙️ Blinds & Regeln einstellen</span><span>{more ? '▴' : '▾'}</span></button>
        {more && (
          <div className="glass rounded-2xl px-3 divide-y divide-white/10" data-testid="poker-advanced">
            {!cash ? <>
              <Row label="Startchips"><Choice id="poker-start" value={f.start} onPick={(start) => tune({ start })} options={[500, 1000, 1500, 3000, 5000, 10000].map((n) => [n, n >= 10000 ? '10k' : fmt(n)] as const)} /></Row>
              <Row label="Erste Blinds"><Choice id="poker-sb" value={f.sb} onPick={(sb) => tune({ sb, own: [] })} options={[5, 10, 25, 50, 100].map((n) => [n, `${n}/${n * 2}`] as const)} /></Row>
              <Row label="Blinds steigen alle …">
                <Choice id="poker-every" value={f.every} onPick={(every) => tune({ every })} options={f.unit === 'min' ? [[0, 'Nie'], [3, '3'], [5, '5'], [10, '10'], [15, '15'], [20, '20']] : [[0, 'Nie'], [4, '4'], [6, '6'], [8, '8'], [12, '12'], [20, '20']]} />
                {f.every > 0 && (bots || f.mode === 'live') && <div className="mt-1.5"><Choice id="poker-unit" value={f.unit} onPick={(unit) => tune({ unit, every: unit === 'min' ? 10 : 8 })} options={[['hands', 'Hände'], ['min', 'Minuten']] as const} /></div>}
              </Row>
              {f.every > 0 && (
                <Row label="Wie stark?">
                  <Choice id="poker-growth" value={f.growth} onPick={(growth) => tune({ growth, own: growth === 'eigene' && !f.own.length ? makeLevels(f.sb, f.growth === 'eigene' ? 'normal' : f.growth, f.start).slice(0, 10) : f.own })} options={[['sanft', 'Sanft'], ['normal', 'Normal'], ['doppelt', 'Doppelt'], ['eigene', 'Eigene']] as const} />
                  {f.growth === 'eigene' ? <OwnLevels own={f.own} onChange={(own) => tune({ own, sb: own[0] ?? f.sb })} />
                    : <div className="mt-2 text-sm text-muted leading-snug" data-testid="poker-levels">{cfg.levels.slice(0, 8).map((l) => `${fmt(l)}/${fmt(l * 2)}`).join(' › ')}{cfg.levels.length > 8 ? ' …' : ''}</div>}
                </Row>
              )}
              <Row label="Nachkaufen" hint="Wer pleite ist, darf neu einsteigen">
                <Choice id="poker-rebuys" value={f.rebuys} onPick={(rebuys) => set({ rebuys })} options={[[0, 'Nein'], [1, '1×'], [2, '2×'], [99, 'Beliebig']] as const} />
                {f.rebuys > 0 && f.every > 0 && <div className="mt-1.5"><Choice id="poker-rlevels" value={f.rebuyLevels} onPick={(rebuyLevels) => set({ rebuyLevels })} options={[[2, 'bis Stufe 2'], [4, 'Stufe 4'], [6, 'Stufe 6']] as const} /></div>}
              </Row>
              {stake > 0 && <Row label="Preisgeld" hint="Zwei Preise ab 3 Leuten, drei Preise ab 4"><Choice id="poker-payout" value={f.payout} onPick={(payout) => set({ payout })} options={[[1, 'Sieger alles'], [2, '70/30'], [3, '50/30/20']] as const} /></Row>}
            </> : <>
              <Row label="Blinds"><Choice id="poker-cashsb" value={f.cashSb} onPick={(cashSb) => set({ cashSb })} options={([1, 2, 4] as const).map((x) => { const sb = cashBlind(cfg.start, x); return [x, `${sb}/${sb * 2}`] as const })} /></Row>
              <Row label="Schluss nach"><Choice id="poker-hands" value={f.maxHands} onPick={(maxHands) => set({ maxHands })} options={[[0, 'Offen'], [20, '20 Hände'], [40, '40 Hände'], [80, '80 Hände']] as const} /></Row>
            </>}
            {!bots && <Row label="Tempo"><Choice id="poker-mode" value={f.mode} onPick={(mode) => set({ mode })} options={[['live', '🔴 Live'], ['async', '⏳ Nebenbei']] as const} /></Row>}
            {!bots && f.mode === 'live' && <Row label="Zeit pro Zug" hint="Dazu zweimal +30 Sekunden pro Person"><Choice id="poker-secs" value={f.secs} onPick={(secs) => set({ secs })} options={[[15, '15 s'], [30, '30 s'], [45, '45 s'], [60, '60 s'], [0, 'Egal']] as const} /></Row>}
            <Row label="Einsätze"><Choice id="poker-limit" value={f.limit} onPick={(limit) => set({ limit })} options={[['nl', 'No-Limit'], ['pl', 'Pot-Limit']] as const} /><div className="text-xs text-muted mt-1.5">{f.limit === 'nl' ? 'All-in geht immer.' : 'Höchstens so viel erhöhen, wie im Pott liegt.'}</div></Row>
            <div><Toggle on={f.ante} onChange={(ante) => set({ ante })} label="Ante" hint="Der Big Blind legt jede Hand einen Big Blind extra in den Pott" /></div>
            <div><Toggle on={f.open} onChange={(open) => set({ open })} label="Beim Showdown zeigen alle" hint="Aus = wer verliert, darf verdeckt wegwerfen" /></div>
          </div>
        )}

        <div className="text-xs text-muted leading-snug px-1" data-testid="poker-summary">{describe({ ...cfg, bots: bots ? f.bots : fill }, stake).join(' · ')}</div>
        <motion.button whileTap={{ scale: 0.97 }} disabled={busy || tooPoor || (who === 'friends' && !picked.length)} onClick={go} data-testid="poker-go" className="h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">
          {bots ? `Los gegen ${f.bots} ${f.bots === 1 ? 'Bot' : 'Bots'}` : chat ? 'In den Chat stellen' : who === 'code' ? 'Code erstellen' : picked.length ? `Los mit ${picked.map((p) => p.name).join(', ')}` : 'Kumpels auswählen'}
        </motion.button>
      </div>
    </Sheet>
  )
}

/** Eigene Blindstufen: antippen und Zahl ändern */
function OwnLevels({ own, onChange }: { own: number[]; onChange: (l: number[]) => void }) {
  const put = (i: number, v: number) => onChange(own.map((x, k) => (k === i ? v : x)))
  const tidy = () => onChange(own.reduce<number[]>((a, x) => [...a, Math.max(1, x || 0, a[a.length - 1] ?? 0)], []))
  return (
    <div className="mt-2 flex flex-col gap-1.5" data-testid="poker-own">
      {own.map((l, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-16 text-sm text-muted font-bold">Stufe {i + 1}</span>
          <input inputMode="numeric" value={l || ''} onChange={(e) => put(i, Math.min(100000, Number(e.target.value.replace(/\D/g, ''))))} onBlur={tidy} aria-label={`Small Blind Stufe ${i + 1}`} data-testid={`own-${i}`} className="w-24 h-12 rounded-xl bg-white/10 px-3 font-mono font-black text-center outline-none focus:ring-2 ring-cyan" />
          <span className="flex-1 font-mono text-muted">/ {fmt(l * 2)}</span>
          {own.length > 1 && <button type="button" onClick={() => onChange(own.filter((_, k) => k !== i))} aria-label={`Stufe ${i + 1} löschen`} className="w-12 h-12 rounded-xl bg-white/10 font-black">✕</button>}
        </div>
      ))}
      {own.length < 20 && <button type="button" onClick={() => onChange([...own, Math.max(1, (own[own.length - 1] ?? 5) * 2)])} data-testid="own-add" className="h-12 rounded-xl border border-dashed border-white/25 font-bold text-sm">+ Stufe</button>}
    </div>
  )
}
