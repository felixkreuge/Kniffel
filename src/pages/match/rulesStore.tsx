// Kniffel-Regeln, die man beim Start einstellt. Bleiben auf dem Handy gemerkt
import { Toggle } from '../../components/ui'
import { DEFAULT_RULES, Rules, newRules } from '../../lib/scoring'

const KEY = 'kniffel-rules', SIX_KEY = 'kniffel6-extra'
export function loadRules(): Rules {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Rules>
    return newRules(false, r.extraBonus ?? true, r.joker ?? true)
  } catch { return DEFAULT_RULES }
}
export const saveRules = (r: Rules) => { try { localStorage.setItem(KEY, JSON.stringify({ extraBonus: r.extraBonus, joker: r.joker })) } catch { /* egal */ } }
/** 6er: +75 für jeden weiteren 6er-Kniffel, von Haus aus aus */
export const loadSixExtra = () => { try { return localStorage.getItem(SIX_KEY) === '1' } catch { return false } }
export const saveSixExtra = (on: boolean) => { try { localStorage.setItem(SIX_KEY, on ? '1' : '0') } catch { /* egal */ } }

export const ExtraToggle = ({ six, on, onChange }: { six: boolean; on: boolean; onChange: (v: boolean) => void }) => (
  <div data-testid="extra-toggle">
    <Toggle on={on} onChange={onChange} label={six ? 'Weiterer 6er-Kniffel +75' : 'Weiterer Kniffel +50'}
      hint={six ? 'Jeder weitere 6er-Kniffel gibt extra, ein weiterer Kniffel (5 Gleiche) nie' : 'Nur wenn im Kniffel-Feld schon 50 stehen'} />
  </div>
)
