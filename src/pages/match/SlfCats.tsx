import { useState } from 'react'
import { useToast } from '../../components/ui'
import { fx } from '../../lib/fx'
import { CAT_LEN, MAX_CATS, MIN_CATS, cleanCats } from '../../games/slf/rules'
import { SLF_CATS, loadOwn, saveOwn } from '../../lib/slfCats'

/** Kategorien für Stadt, Land, Fluss auswählen und eigene hinzufügen */
export function SlfCats({ cats, onChange, bot }: { cats: string[]; onChange: (c: string[]) => void; bot: boolean }) {
  const toast = useToast()
  const [own, setOwn] = useState(loadOwn)
  const [text, setText] = useState('')
  const keep = (l: string[]) => { setOwn(l); saveOwn(l) }
  const few = () => toast(`Mindestens ${MIN_CATS} Kategorien`, 'error')
  const full = () => toast(`Höchstens ${MAX_CATS}: tipp erst eine andere weg`, 'error')
  const toggle = (c: string) => {
    if (cats.includes(c)) { if (cats.length <= MIN_CATS) return few(); onChange(cats.filter((x) => x !== c)) }
    else { if (cats.length >= MAX_CATS) return full(); onChange([...cats, c]) }
    fx.tick()
  }
  const add = () => {
    const [c] = cleanCats([text])
    if (!c) return
    const all = [...SLF_CATS, ...own], have = all.find((x) => x.toLowerCase() === c.toLowerCase()) ?? c
    if (!all.includes(have)) keep([...own, have])
    setText('')
    if (cats.includes(have)) return toast(`„${have}“ ist schon dabei`)
    if (cats.length >= MAX_CATS) return full()
    onChange([...cats, have]); fx.hold()
  }
  const drop = (c: string) => {
    if (cats.includes(c)) { if (cats.length <= MIN_CATS) return few(); onChange(cats.filter((x) => x !== c)) }
    keep(own.filter((x) => x !== c)); fx.tick()
  }
  const color = (on: boolean) => (on ? 'bg-cyan text-night' : 'bg-white/10')
  return (
    <div className="py-3" data-testid="slf-cats">
      <div className="font-semibold mb-2">Kategorien <span className="text-xs text-muted font-normal">· {cats.length} von {MAX_CATS}</span></div>
      <div className="flex flex-wrap gap-1.5">
        {SLF_CATS.map((c) => <button key={c} type="button" aria-pressed={cats.includes(c)} onClick={() => toggle(c)} className={`text-sm font-bold rounded-full px-3.5 h-10 ${color(cats.includes(c))}`}>{c}</button>)}
        {own.map((c) => (
          <span key={c} className={`rounded-full h-10 flex items-center max-w-full ${color(cats.includes(c))}`} data-testid="slf-own">
            <button type="button" aria-pressed={cats.includes(c)} onClick={() => toggle(c)} className="text-sm font-bold h-10 pl-3.5 pr-1 min-w-0 truncate">✏️ {c}</button>
            <button type="button" aria-label={`${c} löschen`} onClick={() => drop(c)} className="w-10 h-10 shrink-0 font-black opacity-60">✕</button>
          </span>
        ))}
      </div>
      <div className="flex gap-2 mt-3">
        <input value={text} maxLength={CAT_LEN} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} enterKeyHint="done"
          placeholder="Eigene Kategorie …" aria-label="Eigene Kategorie" data-testid="slf-own-text" className="flex-1 min-w-0 h-12 rounded-2xl bg-white/10 px-4 text-base font-bold outline-none focus:ring-2 focus:ring-cyan" />
        <button type="button" disabled={!text.trim()} onClick={add} aria-label="Kategorie hinzufügen" data-testid="slf-own-add" className="h-12 w-14 rounded-2xl btn-primary font-black text-xl disabled:opacity-40">+</button>
      </div>
      {bot && cats.some((c) => !SLF_CATS.includes(c)) && <div className="text-xs text-muted mt-2">Bots kennen deine eigenen Kategorien nicht und lassen sie leer.</div>}
    </div>
  )
}
