import { ReactNode, useState } from 'react'
import { Category, Rules, kit, totals } from '../../lib/scoring'
import { Filter, ZPlayer, inFilter, rangeText } from '../../lib/zettel'
import { Group, groupsOf } from './groups'
import { fx } from '../../lib/fx'
import { useLongPress } from '../../lib/press'

const FILTERS: { k: Filter; t: string }[] = [{ k: 'all', t: 'Alle' }, { k: 'open', t: 'Offen' }]
export function FilterBar({ value, onChange, prefix }: { value: Filter; onChange: (f: Filter) => void; prefix: string }) {
  return (
    <div className="flex rounded-2xl bg-black/30 p-1" role="group" aria-label="Felder filtern">
      {FILTERS.map((f) => (
        <button key={f.k} type="button" onClick={() => onChange(f.k)} aria-pressed={value === f.k} data-testid={`${prefix}-filter-${f.k}`}
          className={`flex-1 h-12 rounded-xl text-base font-black transition-colors ${value === f.k ? 'bg-hertha-light text-white' : 'text-muted'}`}>{f.t}</button>
      ))}
    </div>
  )
}

/** Wert selbst tippen; annehmen lässt sich nur, was in dem Feld möglich ist */
export function Keypad({ values, onOk }: { values: number[]; onOk: (v: number) => void }) {
  const [txt, setTxt] = useState('')
  const ok = values.includes(Number(txt)) && txt !== ''
  // Kann daraus noch ein gültiger Wert werden?
  const maybe = txt === '' || values.some((v) => String(v).startsWith(txt))
  const key = (d: string) => { fx.hold(); setTxt((t) => (t + d).replace(/^0+/, '').slice(0, 3)) }
  const btn = 'h-14 rounded-2xl font-mono font-black text-2xl'
  return (
    <div data-testid="z-keypad">
      <div className={`h-16 rounded-2xl grid place-items-center font-mono font-black text-4xl border-2 ${ok ? 'border-win/70 text-win' : maybe ? 'border-white/15' : 'border-loss/70 text-loss'} bg-black/30`} data-testid="z-pad-value">{txt || <span className="text-white/25">–</span>}</div>
      <div className={`text-center text-base font-semibold min-h-10 grid place-items-center ${maybe ? 'text-muted' : 'text-loss'}`} data-testid="z-pad-hint">{maybe ? 'Möglich: ' : `${txt} geht hier nicht. Möglich: `}{rangeText(values)}</div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" onClick={() => key(d)} data-testid={`z-key-${d}`} className={`${btn} bg-white/12`}>{d}</button>)}
        <button type="button" onClick={() => setTxt(txt.slice(0, -1))} aria-label="Löschen" data-testid="z-key-back" className={`${btn} bg-white/5`}>⌫</button>
        <button type="button" onClick={() => key('0')} data-testid="z-key-0" className={`${btn} bg-white/12`}>0</button>
        <button type="button" disabled={!ok} onClick={() => onOk(Number(txt))} aria-label="Eintragen" data-testid="z-key-ok" className={`${btn} btn-gold disabled:opacity-25`}>✓</button>
      </div>
    </div>
  )
}

const TOP = ['bg-hertha-light', 'bg-loss', 'bg-gold', 'bg-win', 'bg-cyan', 'bg-[#b07cff]', 'bg-white', 'bg-[#ff8a00]']

/** Alle Spieler nebeneinander, jedes Feld lässt sich antippen. Namen, Bonus und Gesamt bleiben beim Scrollen stehen. */
export function ZettelTable({ z, turn, me, filter, flash, onTap, onHold, onPick, pots, secret }: {
  z: { rules: Rules; players: Pick<ZPlayer, 'id' | 'name' | 'scores' | 'bonus'>[] }; turn: number; me?: string; filter: Filter; flash: { p: string; c: Category } | null; onTap: (c: Category, player: string) => void; onPick: (player: string) => void
  /** Offenes Feld lange gedrückt */
  onHold?: (c: Category, player: string) => void
  /** Punktestand noch nicht verraten */
  secret?: boolean
  /** Beim Würfeln am Handy: was der Wurf je Spieler bringen würde */
  pots?: Record<string, Partial<Record<Category, number>>>
}) {
  const k = kit(z.rules)
  const press = useLongPress()
  const sums = z.players.map((p) => totals(p.scores, p.bonus, z.rules))
  const best = Math.max(...sums.map((s) => s.total))
  // Gefiltert wird jedes Feld einzeln; eine Zeile bleibt, solange sie bei mindestens einem Spieler passt
  const fits = (p: Pick<ZPlayer, 'id' | 'scores'>, c: Category) => (flash?.c === c && flash.p === p.id) || inFilter(filter, p.scores[c] !== undefined)
  const show = (cs: Category[]) => cs.filter((c) => z.players.some((p) => fits(p, c)))
  const [upper, ...lower] = groupsOf(z.rules)
  const nothing = !show(k.cats).length
  const cols = z.players.length + 1
  const bg = 'bg-night'
  const stick = `sticky left-0 z-10 ${bg}`

  const cell = (p: Pick<ZPlayer, 'id' | 'name' | 'scores'>, i: number, c: Category) => {
    if (!fits(p, c)) return <span className="block h-12" data-testid={`t-${c}-${i}`} data-state="hidden" />
    const v = p.scores[c]
    const hot = flash?.c === c && flash.p === p.id
    const state = v === undefined ? 'open' : v === 0 ? 'struck' : 'filled'
    const mine = i === turn
    // Ausgefüllt = grün mit Haken, gestrichen = rotes Kreuz, offen = leerer Rahmen. Wer dran ist, hat blaue Rahmen
    const look = hot ? (v === 0 ? 'border-loss bg-loss text-white' : 'border-white bg-white text-navy')
      : state === 'filled' ? 'border-win/70 bg-win/20 text-win'
      : state === 'struck' ? 'border-loss/45 bg-loss/12 text-loss'
      : mine ? 'border-hertha-light bg-hertha/30 text-white' : 'border-white/12 bg-white/4 text-white/35'
    const pot = pots?.[p.id]?.[c]
    return (
      <button type="button" onClick={() => onTap(c, p.id)} {...(onHold && v === undefined ? press(() => onHold(c, p.id)) : {})} data-testid={`t-${c}-${i}`} data-state={state} data-flash={hot ? '1' : undefined}
        aria-label={`${p.name}, ${k.labels[c]}: ${v === undefined ? 'offen' : v === 0 ? 'gestrichen' : v}`}
        className={`relative block w-full h-12 rounded-xl border-2 text-xl font-black active:scale-95 transition-transform ${look}`}>
        {v === undefined ? (pot ? <span className="text-cyan">{pot}</span> : '–') : v === 0 ? '✕' : v}
        {state === 'filled' && !hot && <svg aria-hidden viewBox="0 0 14 14" className="absolute top-0.5 right-0.5 w-3.5 h-3.5"><circle cx="7" cy="7" r="7" className="fill-win" /><path d="m4 7.2 2 2 4-4.4" className="stroke-night" strokeWidth="1.8" fill="none" /></svg>}
      </button>
    )
  }
  const rows = (g: Group) => show(g.cats).map((c) => (
    <tr key={c} data-testid={`t-row-${c}`}>
      <th scope="row" className={`${stick} text-left font-semibold text-base text-white leading-tight pr-1 pl-3`}><span className={`absolute left-0 inset-y-2 w-1 rounded-full ${g.bar}`} />{k.labels[c]}</th>
      {z.players.map((p, i) => <td key={p.id} className="p-0.5">{cell(p, i, c)}</td>)}
    </tr>
  ))
  /** Summenzeile ohne Rahmen; die Spalte von dem, der dran ist, bleibt blau hinterlegt */
  const band = (label: ReactNode, vals: ReactNode[], id: string, pin = '') => (
    <tr data-testid={id}>
      <th scope="row" className={`${stick} ${pin && `${pin} z-[15]`} text-left text-base font-black py-1 pr-1 pl-3 leading-tight`}>{label}</th>
      {vals.map((v, i) => <td key={z.players[i].id} className={`p-0.5 ${bg} ${pin && `sticky ${pin} z-[12]`}`}><span className={`grid place-items-center h-11 rounded-xl px-1 text-center text-lg font-black leading-none ${i === turn ? 'bg-hertha/45' : ''}`}>{v}</span></td>)}
    </tr>
  )
  /** Feine Linie zwischen den Blöcken */
  const line = (id: string) => <tr key={id} aria-hidden><td colSpan={cols} className="py-1.5"><div className="h-px bg-white/15" /></td></tr>

  return (
    <div data-testid="z-table-view" className={`flex-1 min-h-0 overflow-auto no-scrollbar mx-2 px-1 rounded-t-2xl ${bg}`}>
      <table className="w-full table-fixed border-separate border-spacing-0" style={{ minWidth: 122 + z.players.length * 58 }}>
        <thead>
          <tr>
            <th className={`sticky left-0 top-0 z-30 ${bg} w-[122px] pl-3 text-left text-base font-semibold text-muted`}>Spieler</th>
            {z.players.map((p, i) => (
              <th key={p.id} scope="col" className={`sticky top-0 z-20 ${bg} px-0.5 py-1`}>
                <button type="button" onClick={() => onPick(p.id)} aria-pressed={i === turn} data-testid={`t-player-${i}`} className={`w-full flex flex-col justify-center h-14 rounded-xl px-1 ${i === turn ? 'bg-hertha text-white ring-2 ring-inset ring-hertha-light' : 'bg-white/8'}`}>
                  <span className="block text-base font-black truncate">{!secret && sums[i].total === best && best > 0 && '👑'}{p.id === me ? 'Du' : p.name}</span>
                  <span className="block font-mono text-xl font-black leading-none">{secret ? '?' : sums[i].total}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono [&_th]:font-sans">
          {rows(upper)}
          {line('l-oben')}
          {band('Summe oben', sums.map((s) => s.upper), 't-upper')}
          {/* Bleibt beim Scrollen im Blick */}
          {band(<>Bonus +{k.bonus}<span className="block text-xs font-semibold text-muted">ab {k.threshold} Punkten</span></>, sums.map((s) => (s.bonus
            ? <span className="text-win">+{s.bonus}</span>
            : <span className="text-gold"><span className="block text-[11px] font-sans font-bold opacity-80">noch</span>{k.threshold - s.upper}</span>)), 't-bonus', 'top-16 bottom-0')}
          {line('l-unten')}
          {lower.map(rows)}
          {z.rules.extraBonus && z.players.some((p) => p.bonus > 0) && band('Extra', sums.map((s) => (s.kniffelBonus ? `+${s.kniffelBonus}` : '–')), 't-extra')}
          {nothing && <tr><td colSpan={cols} className="py-6 text-center text-muted font-sans">Nichts mehr offen 🎉</td></tr>}
        </tbody>
      </table>
    </div>
  )
}
