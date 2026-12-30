import { ReactNode, useState } from 'react'
import { Category, kit, totals } from '../../lib/scoring'
import { Filter, Zettel, inFilter, rangeText } from '../../lib/zettel'
import { Group, groupsOf } from './groups'
import { fx } from '../../lib/fx'

const FILTERS: { k: Filter; t: string }[] = [{ k: 'all', t: 'Alle' }, { k: 'open', t: 'Offen' }, { k: 'done', t: 'Erledigt' }]
export function FilterBar({ value, onChange, prefix }: { value: Filter; onChange: (f: Filter) => void; prefix: string }) {
  return (
    <div className="flex rounded-2xl bg-black/30 p-1" role="group" aria-label="Felder filtern">
      {FILTERS.map((f) => (
        <button key={f.k} type="button" onClick={() => onChange(f.k)} aria-pressed={value === f.k} data-testid={`${prefix}-filter-${f.k}`}
          className={`flex-1 h-12 rounded-xl text-sm font-black transition-colors ${value === f.k ? 'bg-hertha-light text-white' : 'text-muted'}`}>{f.t}</button>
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
      <div className={`text-center text-xs font-semibold h-8 grid place-items-center ${maybe ? 'text-muted' : 'text-loss'}`} data-testid="z-pad-hint">{maybe ? 'Möglich: ' : `${txt} geht hier nicht. Möglich: `}{rangeText(values)}</div>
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

/** Alle Spieler nebeneinander. Name und Spielerzeile bleiben beim Scrollen stehen. */
export function ZettelTable({ z, turn, me }: { z: Zettel; turn: number; me: string }) {
  const [filter, setFilter] = useState<Filter>('all')
  const k = kit(z.rules)
  const sums = z.players.map((p) => totals(p.scores, p.bonus, z.rules))
  const best = Math.max(...sums.map((s) => s.total))
  // Zeile erledigt = alle Spieler haben das Feld ausgefüllt oder gestrichen
  const show = (cs: Category[]) => cs.filter((c) => inFilter(filter, z.players.every((p) => p.scores[c] !== undefined)))
  const [upper, ...lower] = groupsOf(z.rules)
  const nothing = !show(k.cats).length
  const cols = z.players.length + 1
  const stick = 'sticky left-0 z-10 bg-[#04193a]'

  const cell = (v: number | undefined, g: Group) =>
    v === undefined ? <span className="grid place-items-center h-9 rounded-lg border border-dashed border-white/20 text-white/25" data-state="open">·</span>
      : v === 0 ? <span className="grid place-items-center h-9 rounded-lg bg-loss/15 text-loss font-black" data-state="struck">✕</span>
      : <span className={`grid place-items-center h-9 rounded-lg text-white font-black ${g.cell}`} data-state="filled">{v}</span>
  const rows = (g: Group) => show(g.cats).map((c) => (
    <tr key={c} data-testid={`t-row-${c}`}>
      <th scope="row" className={`${stick} text-left font-semibold text-[13px] leading-tight pr-2 pl-3`}><span className={`absolute left-0 inset-y-1 w-1.5 rounded-full ${g.bar}`} />{k.labels[c]}</th>
      {z.players.map((p) => <td key={p.id} className="px-0.5 py-0.5">{cell(p.scores[c], g)}</td>)}
    </tr>
  ))
  const head = (t: string) => <tr><th colSpan={cols} className="text-left pt-3 pb-1"><span className="sticky left-0 text-[11px] font-black tracking-[.2em] text-cyan">{t}</span></th></tr>
  const band = (label: ReactNode, vals: ReactNode[], cls: string, id: string, pin = false) => (
    <tr data-testid={id}>
      <th scope="row" className={`${stick} ${pin ? 'top-[58px] bottom-[54px] z-[15]' : ''} text-left text-[13px] font-black py-1 pr-2`}>{label}</th>
      {vals.map((v, i) => <td key={z.players[i].id} className={`px-0.5 py-1 bg-[#04193a] ${pin ? 'sticky top-[58px] bottom-[54px] z-[12]' : ''}`}><span className={`grid place-items-center min-h-10 rounded-lg px-1 text-center leading-tight ${cls}`}>{v}</span></td>)}
    </tr>
  )

  return (
    <div data-testid="z-table-view">
      <FilterBar value={filter} onChange={setFilter} prefix="t" />
      <div className="overflow-auto max-h-[64dvh] -mx-1 px-1 mt-2 no-scrollbar">
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: 108 + z.players.length * 56 }}>
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 bg-[#04193a] w-[108px]" />
              {z.players.map((p, i) => (
                <th key={p.id} scope="col" className="sticky top-0 z-20 bg-[#04193a] px-0.5 pb-1">
                  <span className={`relative block rounded-xl px-1 py-1.5 ${i === turn ? 'bg-white text-navy' : 'bg-white/10'}`}>
                    <span className={`block mx-auto w-5 h-1 rounded-full mb-1 ${TOP[i]}`} />
                    <span className="block text-[11px] font-black truncate">{p.id === me ? 'Du' : p.name}</span>
                    <span className="block font-mono text-base font-black leading-none mt-0.5">{sums[i].total}</span>
                    {sums[i].total === best && best > 0 && <span className="absolute right-0.5 top-0 text-[11px]" aria-label="führt">👑</span>}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono [&_th]:font-sans">
            {head('OBEN')}
            {rows(upper)}
            {band('Summe oben', sums.map((s) => s.upper), 'bg-white/10 font-black', 't-upper')}
            {/* Bonus trennt oben und unten und bleibt beim Scrollen im Blick */}
            {band(<>Bonus <span className="block text-[10px] font-semibold text-muted">+{k.bonus} ab {k.threshold}</span></>, sums.map((s) => (s.bonus
              ? <span className="font-black">+{s.bonus}</span>
              : <span className="font-bold"><span className="block text-[9px] font-sans leading-none">noch</span>{k.threshold - s.upper}</span>)), 'bg-gold/15 text-gold', 't-bonus', true)}
            {head('UNTEN')}
            {lower.map(rows)}
            {z.rules.extraBonus && z.players.some((p) => p.bonus > 0) && band('Extra-Kniffel', sums.map((s) => (s.kniffelBonus ? `+${s.kniffelBonus}` : '–')), 'bg-gold/15 text-gold font-black', 't-extra')}
            {nothing && <tr><td colSpan={cols} className="py-4 text-center text-muted font-sans">{filter === 'open' ? 'Nichts mehr offen 🎉' : 'Noch keine Zeile ist bei allen ausgefüllt'}</td></tr>}
          </tbody>
          
          <tfoot className="sticky bottom-0 z-20 font-mono [&_th]:font-sans">
            {band('Gesamt', sums.map((s) => <span className="text-lg">{s.total}</span>), 'btn-white font-black', 't-total')}
          </tfoot>
        </table>
      </div>
      <div className="flex justify-center gap-4 py-2 text-[11px] font-semibold text-muted">
        <span><span className="inline-block w-3 h-3 rounded bg-hertha-light/60 align-[-2px] mr-1" />eingetragen (Farbe = Feldart)</span>
        <span><span className="text-loss font-black mr-1">✕</span>gestrichen</span>
        <span><span className="inline-block w-3 h-3 rounded border border-dashed border-white/40 align-[-2px] mr-1" />offen</span>
      </div>
    </div>
  )
}
