import { ReactNode, useState } from 'react'
import { fx } from '../lib/fx'
import { setGameFilter, useGameFilter } from '../lib/gameFilter'
import { FilterBar } from '../pages/zettel/parts'
import { Sheet } from './ui'

/** 6er: alle Felder oder nur die offenen */
export function GameFilter({ prefix }: { prefix: string }) {
  return <FilterBar value={useGameFilter()} onChange={(f) => { setGameFilter(f); fx.hold() }} prefix={prefix} />
}

/** ⋯ oben rechts im Spiel: Felder filtern (6er), Punktestand verstecken, aufgeben */
export function GameMenu({ six, children }: { six: boolean; children?: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const filtered = useGameFilter() === 'open' && six
  return (
    <>
      <button type="button" aria-label="Menü" data-testid="menu" onClick={() => setOpen(true)} className={`h-10 w-12 rounded-full glass font-black ${filtered ? 'ring-2 ring-cyan text-cyan' : ''}`}>⋯</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Menü">
        <div className="flex flex-col gap-3 pb-2">
          {six && <div><div className="font-semibold mb-1.5">Welche Felder anzeigen?</div><GameFilter prefix="g" /></div>}
          {children?.(() => setOpen(false))}
        </div>
      </Sheet>
    </>
  )
}
