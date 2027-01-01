import { useState } from 'react'
import { fx } from '../lib/fx'
import { InputMode, InputPart, loadInput, saveInput } from '../lib/zettel'
import { setSecret, useSecret } from '../lib/secret'
import type { Rules } from '../lib/scoring'
import { Toggle } from './ui'

/** Punktestände verstecken, bis alle fertig sind (Zettel und normales Spiel) */
export function SecretToggle() {
  const on = useSecret()
  return <div data-testid="secret-toggle" data-on={on ? '1' : '0'}><Toggle on={on} onChange={(v) => { setSecret(v); fx.hold() }} label="Spannend bis zum Schluss" hint="Punktestand erst zeigen, wenn alle fertig sind. In Runden, die du erstellst, gilt das für alle" /></div>
}

/** Dasselbe mitten in einer Runde: der Ersteller schaltet für alle, die anderen höchstens für sich */
export function RoundSecret({ rules, boss, by, onSet }: { rules: Rules; boss: boolean; by?: string; onSet: (on: boolean) => Promise<boolean> | boolean }) {
  const own = useSecret()
  const [busy, setBusy] = useState(false)
  if (!boss && rules.secret) return <div className="py-3" data-testid="secret-by-boss"><div className="font-semibold">🤫 Spannend bis zum Schluss</div><div className="text-xs text-muted">{by ?? 'Der Ersteller'} hat eingestellt: Punktestand erst, wenn alle fertig sind</div></div>
  const on = boss ? !!rules.secret : own
  const change = async (v: boolean) => {
    fx.hold()
    if (!boss) return setSecret(v)
    if (busy) return
    setBusy(true)
    if (await onSet(v)) setSecret(v)
    setBusy(false)
  }
  return <div data-testid="secret-toggle" data-on={on ? '1' : '0'}><Toggle on={on} onChange={change} label="Spannend bis zum Schluss"
    hint={!boss ? 'Punktestand erst am Ende zeigen, nur bei dir' : own && !on ? 'Gerade nur bei dir versteckt. Einschalten = für alle in der Runde' : 'Punktestand erst am Ende zeigen, für alle in der Runde'} /></div>
}

/** Eingabe auf dem Zettel, oben und unten getrennt */
export function InputSettings() {
  const [mode, setMode] = useState<Record<InputPart, InputMode>>(() => ({ upper: loadInput('upper'), lower: loadInput('lower') }))
  return (
    <div data-testid="zettel-input" className="flex flex-col gap-3">
      <div className="font-semibold">📝 Punkte eintragen</div>
      {([['upper', 'Oben', 'Einser bis Sechser'], ['lower', 'Unten', 'Pasche, Straßen, Kniffel …']] as const).map(([part, t, d]) => (
        <div key={part}>
          <div className="text-sm mb-1.5"><b>{t}</b> <span className="text-muted">{d}</span></div>
          <div className="grid grid-cols-2 gap-2">
            {([['buttons', part === 'upper' ? 'Anzahl wählen' : 'Auswahl'], ['keypad', 'Ziffern tippen']] as const).map(([m, label]) => (
              <button key={m} type="button" aria-pressed={mode[part] === m} onClick={() => { saveInput(part, m); setMode({ ...mode, [part]: m }); fx.hold() }} data-testid={`zettel-input-${part}-${m}`}
                className={`h-12 rounded-xl font-black border-2 ${mode[part] === m ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>{label}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
