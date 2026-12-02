import { useState } from 'react'
import { motion } from 'framer-motion'
import { useAuth } from '../lib/auth'
import { Page, TopBar, useToast } from '../components/ui'
import { Cup } from '../components/Cup'
import { Die } from '../components/Die'
import { CUPS, DICE_PRESETS, DiceFinish, DiceStyle, PipStyle, resolveDice } from '../lib/cosmetics'
import { errText } from '../lib/supabase'
import { fx } from '../lib/fx'

const SWATCHES = ['#005ca9', '#0a6fd1', '#ffffff', '#0b1a2e', '#e0234e', '#ffc83d', '#39ff88', '#3fd0ff', '#5b2bd6', '#ff7a00', '#ff4fa3', '#2a2f38']
const FINISHES: { k: DiceFinish; l: string }[] = [{ k: 'gloss', l: 'Glanz' }, { k: 'matte', l: 'Matt' }, { k: 'metal', l: 'Metall' }, { k: 'glass', l: 'Glas' }]
const PIPSTYLES: { k: PipStyle; l: string }[] = [{ k: 'pips', l: 'Punkte' }, { k: 'numbers', l: 'Zahlen' }, { k: 'stars', l: 'Sterne' }]

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16)
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)))
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`
}

export function Locker() {
  const { profile, updateProfile } = useAuth()
  const toast = useToast()
  const [tab, setTab] = useState<'cup' | 'dice'>('cup')
  const [style, setStyle] = useState<DiceStyle>(resolveDice(profile!.dice))
  const [spin, setSpin] = useState(0)
  const [shakeCup, setShakeCup] = useState<string | null>(null)
  const canon = (d: DiceStyle) => JSON.stringify([d.body, d.body2, d.pip, d.finish, d.pipStyle])
  const dirty = canon(style) !== canon(resolveDice(profile!.dice))

  const pickCup = async (id: string) => {
    setShakeCup(id); fx.shake()
    setTimeout(() => setShakeCup(null), 700)
    try { await updateProfile({ cup: id }) } catch (e) { toast(errText(e), 'error') }
  }
  const saveDice = async () => {
    try { await updateProfile({ dice: style as unknown as Record<string, unknown> }); toast('Würfel gespeichert 🎲', 'good'); fx.score() } catch (e) { toast(errText(e), 'error') }
  }
  const set = (patch: Partial<DiceStyle>) => setStyle((s) => ({ ...s, ...patch, preset: patch.preset ?? undefined }))

  return (
    <Page>
      <TopBar title="Kabine" />
      <div className="px-4">
        <div className="glass rounded-3xl p-1 flex mb-4">
          {([['cup', 'Würfelbecher'], ['dice', 'Würfel']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`flex-1 py-2.5 rounded-[20px] font-bold text-sm ${tab === k ? 'bg-white text-navy' : 'text-muted'}`}>{l}</button>
          ))}
        </div>

        {tab === 'cup' ? (
          <div className="grid grid-cols-2 gap-3">
            {CUPS.map((c) => {
              const active = profile!.cup === c.id
              return (
                <motion.button
                  key={c.id}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => pickCup(c.id)}
                  data-testid={`cup-${c.id}`}
                  className={`glass rounded-3xl p-3 flex flex-col items-center gap-1 relative ${active ? 'ring-2 ring-cyan' : ''}`}
                >
                  {active && <span className="absolute top-2 right-2 text-[10px] font-black bg-cyan text-night rounded-full px-2 py-0.5">AKTIV</span>}
                  <Cup id={c.id} size={74} shaking={shakeCup === c.id} />
                  <div className="font-black">{c.name}</div>
                  <div className="text-[11px] text-muted text-center leading-tight">{c.tagline}</div>
                </motion.button>
              )
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <button onClick={() => { setSpin((s) => s + 1); fx.roll() }} className="glass rounded-3xl py-6 flex justify-center gap-2" aria-label="Vorschau würfeln">
              {[1, 2, 3, 5, 6].map((v, i) => <Die key={i} value={v} style={style} size={54} rollKey={spin} />)}
            </button>
            <div className="text-center text-[11px] text-muted -mt-2">Antippen zum Probewürfeln</div>

            <section>
              <div className="font-black mb-2">Vorlagen</div>
              <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
                {Object.entries(DICE_PRESETS).map(([k, p]) => (
                  <button key={k} onClick={() => { setStyle({ preset: k, ...p.style }); setSpin((s) => s + 1) }} data-testid={`preset-${k}`}
                    className={`shrink-0 glass rounded-2xl p-2 flex flex-col items-center gap-1 w-20 ${style.preset === k ? 'ring-2 ring-cyan' : ''}`}>
                    <Die value={5} style={{ preset: k, ...p.style }} size={40} />
                    <span className="text-[11px] font-bold">{p.name}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="glass rounded-3xl p-4 flex flex-col gap-4">
              <div>
                <div className="text-sm font-bold mb-2">Würfelfarbe</div>
                <div className="flex flex-wrap gap-2">
                  {SWATCHES.map((c) => (
                    <button key={c} aria-label={`Farbe ${c}`} onClick={() => set({ body: c, body2: shade(c, 0.6) })}
                      className={`w-9 h-9 rounded-xl border-2 ${style.body === c ? 'border-cyan scale-110' : 'border-white/20'}`} style={{ background: c }} />
                  ))}
                  <label className="w-9 h-9 rounded-xl border-2 border-dashed border-white/40 grid place-items-center text-xs overflow-hidden relative">
                    🎨<input type="color" value={style.body} onChange={(e) => set({ body: e.target.value, body2: shade(e.target.value, 0.6) })} className="absolute inset-0 opacity-0" />
                  </label>
                </div>
              </div>
              <div>
                <div className="text-sm font-bold mb-2">Augenfarbe</div>
                <div className="flex flex-wrap gap-2">
                  {SWATCHES.map((c) => (
                    <button key={c} aria-label={`Augen ${c}`} onClick={() => set({ pip: c })}
                      className={`w-9 h-9 rounded-full border-2 ${style.pip === c ? 'border-cyan scale-110' : 'border-white/20'}`} style={{ background: c }} />
                  ))}
                  <label className="w-9 h-9 rounded-full border-2 border-dashed border-white/40 grid place-items-center text-xs overflow-hidden relative">
                    🎨<input type="color" value={style.pip} onChange={(e) => set({ pip: e.target.value })} className="absolute inset-0 opacity-0" />
                  </label>
                </div>
              </div>
              <Seg label="Material" items={FINISHES} value={style.finish} onChange={(k) => set({ finish: k })} />
              <Seg label="Augen-Stil" items={PIPSTYLES} value={style.pipStyle} onChange={(k) => set({ pipStyle: k })} />
            </section>

            <div className="h-20" />
            <div className="fixed inset-x-0 bottom-[88px] z-20 px-4 pointer-events-none">
              <motion.button
                initial={false}
                animate={{ y: dirty ? 0 : 120, opacity: dirty ? 1 : 0 }}
                whileTap={{ scale: 0.97 }}
                disabled={!dirty}
                onClick={saveDice}
                data-testid="save-dice"
                className="pointer-events-auto w-full max-w-md mx-auto block h-14 rounded-2xl btn-gold font-black text-lg"
              >
                {dirty ? 'Würfel speichern' : 'Gespeichert ✓'}
              </motion.button>
            </div>
          </div>
        )}
      </div>
    </Page>
  )
}

function Seg<K extends string>({ label, items, value, onChange }: { label: string; items: { k: K; l: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div>
      <div className="text-sm font-bold mb-2">{label}</div>
      <div className="flex bg-white/5 rounded-2xl p-1">
        {items.map((i) => (
          <button key={i.k} onClick={() => onChange(i.k)} className={`flex-1 py-2 rounded-xl text-sm font-bold ${value === i.k ? 'bg-hertha text-white' : 'text-muted'}`}>{i.l}</button>
        ))}
      </div>
    </div>
  )
}
