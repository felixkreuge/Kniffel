import { useLocation } from 'react-router-dom'
import { KLASSEN, SEA, art } from './match/ships/art'
import { ReactNode, useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { BallPic, JerseyPic } from './casino/elfmeter/pics'
import { JUBEL } from './casino/elfmeter/looks'
import { PCard } from './poker/parts'
import { useAuth } from '../lib/auth'
import { Page, Sheet, TopBar, useToast } from '../components/ui'
import { Cup } from '../components/Cup'
import { Die } from '../components/Die'
import { CoinIcon } from '../components/Coins'
import { CoinInfoPill } from '../components/Reward'
import { CARD_BACKS, PTABLES, DECKEL, DICE_PRESETS, FELTS, DiceFinish, DiceStyle, GEAR_SLOTS, PipStyle, TILES, gearOf, resolveDice, type GearSlot } from '../lib/cosmetics'
import { errText, supabase } from '../lib/supabase'
import { fx } from '../lib/fx'
import { revealSong } from '../lib/song'
import { fmt, levelFor } from '../lib/levels'
import type { ShopItem } from '../lib/types'

const WHAT: Record<string, string> = { cup: 'Becher', dice: 'Würfel', bg: 'App-Hintergrund', felt: 'Kniffel-Tisch', cards: 'Kartenrücken', ptable: 'Pokertisch', deck: 'Kartenblatt', trikot: 'Trikot', ball: 'Fußball', jubel: 'Torjubel', fleet: 'Schiffe versenken', deckel: 'Schocken', tiles: 'Stadt-Land-Fluss' }
const SWATCHES = ['#005ca9', '#0a6fd1', '#ffffff', '#0b1a2e', '#e0234e', '#ffc83d', '#39ff88', '#3fd0ff', '#5b2bd6', '#ff7a00', '#ff4fa3', '#2a2f38']
const FINISHES: { k: DiceFinish; l: string }[] = [{ k: 'gloss', l: 'Glanz' }, { k: 'matte', l: 'Matt' }, { k: 'metal', l: 'Metall' }, { k: 'glass', l: 'Glas' }]
const PIPSTYLES: { k: PipStyle; l: string }[] = [{ k: 'pips', l: 'Punkte' }, { k: 'numbers', l: 'Zahlen' }, { k: 'stars', l: 'Sterne' }, { k: 'peaks', l: 'Berge' }, { k: 'skulls', l: 'Pirat' }]
type Tab = 'cup' | 'dice' | 'bg' | 'saal' | 'soelden'
/** Urlaubs-Edition: in jeder Kategorie ein Stück */
const isSoelden = (id: string) => id.endsWith(':soelden')

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16)
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)))
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`
}

export function Preview({ item, big }: { item: ShopItem; big?: boolean }) {
  const [kind, id] = item.id.split(':')
  if (kind === 'cup') return <Cup id={id} size={big ? 110 : 64} />
  if (kind === 'dice') {
    const st = { preset: id, ...DICE_PRESETS[id]?.style } as DiceStyle
    return <div className="flex gap-1.5">{(big ? [6, 5, 4] : [5]).map((v) => <Die key={v} value={v} style={st} size={big ? 64 : 48} />)}</div>
  }
  if (kind === 'bg') {
    return (
      <div className={`relative overflow-hidden rounded-2xl border border-white/20 ${big ? 'w-40 h-64' : 'w-16 h-24'}`}>
        <div className={`app-bg bg-${id}`} style={{ position: 'absolute', zIndex: 0 }} />
      </div>
    )
  }
  if (kind === 'felt') {
    return (
      <div className={`relative overflow-hidden rounded-2xl border border-white/20 flex flex-col justify-end ${big ? 'w-44 h-60 p-3' : 'w-24 h-28 p-1.5'}`} style={{ background: FELTS[id]?.page ?? '#00224a' }}>
        <div className={`rounded-xl flex justify-center gap-1 ${big ? 'p-3' : 'p-1.5'}`} style={{ background: FELTS[id]?.tray }}>{[5, 6].map((v) => <Die key={v} value={v} style={resolveDice({ preset: 'classic' })} size={big ? 50 : 28} />)}</div>
      </div>
    )
  }
  if (kind === 'cards') {
    const w = big ? 70 : 40
    return <div className="flex">{[0, 1, 2].slice(0, big ? 3 : 2).map((i) => <div key={i} className="rounded-lg border-2 border-white/80 shadow-lg" style={{ width: w, height: w * 1.45, marginLeft: i ? -w * 0.45 : 0, transform: `rotate(${(i - 1) * 8}deg)`, background: CARD_BACKS[id] }} />)}</div>
  }
  if (kind === 'ptable') {
    const t = PTABLES[id], w = big ? 220 : 116
    return <div className="shadow-xl" style={{ width: w, height: w * 0.6, borderRadius: w, padding: w * 0.055, background: t?.rail }}>
      <div className="w-full h-full grid place-items-center" style={{ borderRadius: w, background: t?.felt }}><div className="flex gap-0.5">{[0, 25, 37].map((c) => <PCard key={c} c={c} w={w * 0.16} deck="classic" />)}</div></div></div>
  }
  if (kind === 'deck') return <div className="flex">{(big ? [0, 25, 37, 48] : [0, 24]).map((c, i) => <div key={c} style={{ marginLeft: i ? (big ? -14 : -12) : 0, transform: `rotate(${(i - (big ? 1.5 : 0.5)) * 7}deg)` }}><PCard c={c} w={big ? 74 : 50} deck={id} /></div>)}</div>
  if (kind === 'fleet') {
    const c = big ? 34 : 17
    return <div className="flex flex-col rounded-xl overflow-hidden p-1" style={{ background: `url(${SEA}) center/220px` }}>{KLASSEN.filter((_, i) => i !== 3 && i !== 1).map(({ k, len }) => <img key={k} src={art(id, k, 'h')} alt="" loading="lazy" style={{ width: len * c, height: c }} />)}</div>
  }
  if (kind === 'trikot') return <JerseyPic id={id} size={big ? 190 : 104} />
  if (kind === 'ball') return <BallPic id={id} size={big ? 150 : 76} />
  if (kind === 'jubel') return <span className={big ? 'text-8xl' : 'text-5xl'}>{JUBEL[id]?.icon}</span>
  if (kind === 'deckel') {
    const d = DECKEL[id]; const w = big ? 90 : 52
    return <div className="relative" style={{ width: w, height: w * 0.55 + 5 * 4 }}>{Array.from({ length: 5 }, (_, i) => <span key={i} className="absolute left-0 rounded-full border-2" style={{ width: w, height: w * 0.55, bottom: i * 4, background: d?.bg, borderColor: d?.rim }} />)}</div>
  }
  if (kind === 'tiles') {
    return <div className={`${big ? 'w-24 h-24 text-6xl' : 'w-14 h-14 text-4xl'} rounded-2xl grid place-items-center font-black shadow-xl ${TILES[id]}`}>B</div>
  }
  return <span className={big ? 'text-7xl' : 'text-5xl'}>🎨</span>
}

export function Shop() {
  const { profile, updateProfile, patchLocal } = useAuth()
  const toast = useToast()
  const [tab, setTab] = useState<Tab>((useLocation().state as { tab?: Tab } | null)?.tab ?? 'cup')
  const [items, setItems] = useState<ShopItem[]>([])
  const [owned, setOwned] = useState<Set<string>>(new Set())
  const [buying, setBuying] = useState<ShopItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [style, setStyle] = useState<DiceStyle>(resolveDice(profile!.dice))
  const [spin, setSpin] = useState(0)
  const level = levelFor(profile!.xp)

  const load = useCallback(async () => {
    const [{ data: it }, { data: inv }] = await Promise.all([
      supabase.from('shop_items').select('*').order('sort'),
      supabase.from('inventory').select('item_id'),
    ])
    const all = (it as ShopItem[]) ?? []
    setItems(all)
    setOwned(new Set([...all.filter((i) => i.price === 0).map((i) => i.id), ...((inv ?? []) as { item_id: string }[]).map((i) => i.item_id)]))
  }, [])
  useEffect(() => { load() }, [load])

  const hasDesigner = owned.has('feature:designer')
  const myDice = profile!.dice as { preset?: string }
  const equipped = (it: ShopItem) => {
    const [kind, id] = it.id.split(':')
    if (kind === 'cup') return profile!.cup === id
    if (kind === 'bg') return profile!.background === id
    if (kind === 'dice') return myDice.preset === id
    if (GEAR_SLOTS.some((g) => g.slot === kind)) return gearOf(profile!.gear, kind as GearSlot) === id
    return false
  }

  const equip = async (it: ShopItem) => {
    const [kind, id] = it.id.split(':')
    try {
      if (kind === 'cup') await updateProfile({ cup: id })
      if (kind === 'bg') await updateProfile({ background: id })
      if (kind === 'dice') { await updateProfile({ dice: { preset: id } }); setStyle(resolveDice({ preset: id })) }
      if (GEAR_SLOTS.some((g) => g.slot === kind)) await updateProfile({ gear: { ...(profile!.gear ?? {}), [kind]: id } })
      fx.hold()
      if (id === 'soelden' && ['cup', 'dice', 'bg', 'felt'].includes(kind)) revealSong().then((neu) => { if (neu) toast('🤫 Geheimnis entdeckt! Das läuft ab jetzt bei deinem Kniffel', 'good') })
    } catch (e) { toast(errText(e), 'error') }
  }
  const buy = async () => {
    if (!buying || busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('buy_item', { p_item: buying.id })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    patchLocal({ coins: data.coins })
    fx.win()
    toast(`${buying.name} gehört dir! 🎉`, 'good')
    setOwned((o) => new Set([...o, buying.id]))
    if (buying.kind !== 'feature') await equip(buying)
    setBuying(null)
  }
  const tap = (it: ShopItem) => (owned.has(it.id) ? equip(it) : setBuying(it))

  const saveCustom = async () => {
    const { preset: _p, ...rest } = style
    void _p
    try { await updateProfile({ dice: rest as unknown as Record<string, unknown> }); toast('Eigene Würfel ausgerüstet 🎲', 'good'); fx.score() } catch (e) { toast(errText(e), 'error') }
  }
  const setS = (patch: Partial<DiceStyle>) => setStyle((s) => ({ ...s, ...patch, preset: undefined }))

  const list = items.filter((i) => i.kind === tab)
  const designer = items.find((i) => i.id === 'feature:designer')

  const card = (it: ShopItem) => {
            const own = owned.has(it.id)
            const eq = own && equipped(it)
            const locked = !own && level < it.min_level
            return (
              <motion.button
                key={it.id}
                whileTap={{ scale: 0.95 }}
                onClick={() => tap(it)}
                data-testid={`item-${it.id}`}
                className={`glass rounded-3xl p-3 pt-5 flex flex-col items-center gap-2 relative min-h-[180px] ${eq ? 'ring-2 ring-cyan' : ''}`}
              >
                {eq && <Badge cls="bg-cyan text-night">AKTIV</Badge>}
                {own && !eq && <Badge cls="bg-white/15">BESITZT</Badge>}
                {!own && isSoelden(it.id) && <Badge cls="bg-loss text-white">🏔️ SPECIAL</Badge>}
                {locked && <Badge cls="bg-loss/80">🔒 LVL {it.min_level}</Badge>}
                <div className={`flex-1 grid place-items-center ${locked ? 'opacity-40 grayscale' : ''}`}><Preview item={it} /></div>
                <div className="font-black leading-tight text-center">{it.name}</div>
                {own ? (
                  <div className="text-[11px] text-muted font-bold">{eq ? 'Ausgerüstet' : 'Antippen zum Ausrüsten'}</div>
                ) : (
                  <div className="flex items-center gap-1 font-mono font-black text-gold">{it.price === 0 ? 'Gratis' : <><CoinIcon size={16} />{fmt(it.price)}</>}</div>
                )}
              </motion.button>
            )
          }

  return (
    <Page>
      <TopBar title="Shop" right={<CoinInfoPill value={profile!.coins} />} />
      <div className="px-4">
        <div className="glass rounded-3xl p-1 flex mb-4">
          {([['cup', 'Becher'], ['dice', 'Würfel'], ['bg', 'Look'], ['saal', 'Spiele'], ['soelden', '🏔️']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} aria-label={k === 'soelden' ? 'Sölden-Edition' : l} data-testid={`tab-${k}`} className={`${k === 'soelden' ? 'w-12' : 'flex-1'} h-12 rounded-[20px] font-bold text-sm ${tab === k ? 'bg-white text-navy' : 'text-muted'}`}>{l}</button>
          ))}
        </div>

        {tab === 'soelden' ? (
          <div data-testid="shop-soelden">
            <div className="glass rounded-3xl p-4 mb-3">
              <div className="font-black text-xl">🏔️ Sölden-Edition</div>
              <div className="text-sm text-muted">Für den Urlaub: ein Stück aus jeder Kategorie, ohne Level.</div>
            </div>
            <div className="grid grid-cols-2 gap-3">{items.filter((i) => isSoelden(i.id)).map((i) => <div key={i.id} className="flex flex-col gap-1.5"><div className="text-sm font-bold text-center truncate">{WHAT[i.id.split(':')[0]]}</div>{card(i)}</div>)}</div>
          </div>
        ) : tab === 'saal' ? (
          <div className="flex flex-col gap-5" data-testid="shop-saal">
            {GEAR_SLOTS.map((g) => (
              <section key={g.slot}>
                <div className="font-black mb-2">{g.icon} {g.label}</div>
                <div className="grid grid-cols-2 gap-3">{items.filter((i) => i.id.startsWith(g.slot + ':')).map(card)}</div>
              </section>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">{list.map(card)}</div>
        )}

        {tab === 'dice' && designer && (
          <section className="mt-5 mb-4">
            {hasDesigner ? (
              <div className="flex flex-col gap-4">
                <div className="font-black text-lg">🎨 Würfel-Designer</div>
                <button onClick={() => { setSpin((s) => s + 1); fx.roll() }} className="glass rounded-3xl py-5 flex justify-center gap-2" aria-label="Vorschau würfeln">
                  {[1, 2, 3, 5, 6].map((v, i) => <Die key={i} value={v} style={style} size={50} rollKey={spin} />)}
                </button>
                <div className="glass rounded-3xl p-4 flex flex-col gap-4">
                  <Swatches label="Würfelfarbe" value={style.body} onPick={(c) => setS({ body: c, body2: shade(c, 0.6) })} />
                  <Swatches label="Augenfarbe" value={style.pip} round onPick={(c) => setS({ pip: c })} />
                  <Seg label="Material" items={FINISHES} value={style.finish} onChange={(k) => setS({ finish: k })} />
                  <Seg label="Augen-Stil" items={PIPSTYLES} value={style.pipStyle} onChange={(k) => setS({ pipStyle: k })} />
                </div>
                <motion.button whileTap={{ scale: 0.97 }} onClick={saveCustom} data-testid="save-dice" className="h-14 rounded-2xl btn-gold font-black text-lg">Eigene Würfel ausrüsten</motion.button>
              </div>
            ) : (
              <motion.button whileTap={{ scale: 0.97 }} onClick={() => setBuying(designer)} data-testid="item-feature:designer"
                className="w-full glass rounded-3xl p-4 flex items-center gap-4 text-left bg-gradient-to-r from-[#5b2bd6]/40 to-transparent">
                <span className="text-5xl">🎨</span>
                <span className="flex-1">
                  <span className="block font-black text-lg">Würfel-Designer</span>
                  <span className="block text-xs text-muted">Eigene Farben, Material & Augen-Stil – {level < designer.min_level ? `ab Level ${designer.min_level}` : 'jetzt freischalten'}</span>
                </span>
                <span className="flex items-center gap-1 font-mono font-black text-gold"><CoinIcon size={16} />{fmt(designer.price)}</span>
              </motion.button>
            )}
          </section>
        )}
      </div>

      <Sheet open={!!buying} onClose={() => setBuying(null)} title={buying?.name}>
        {buying && (
          <div className="flex flex-col items-center gap-4 pb-2">
            <div className="py-4"><Preview item={buying} big /></div>
            {level < buying.min_level ? (
              <div className="text-loss font-bold">🔒 Erst ab Level {buying.min_level} (du bist Level {level})</div>
            ) : profile!.coins < buying.price ? (
              <div className="text-loss font-bold">Dir fehlen {fmt(buying.price - profile!.coins)} Coins</div>
            ) : null}
            <motion.button
              whileTap={{ scale: 0.97 }}
              disabled={busy || level < buying.min_level || profile!.coins < buying.price}
              onClick={buy}
              data-testid="buy"
              className="w-full h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40 flex items-center justify-center gap-2"
            >
              Kaufen für <CoinIcon size={20} /> {fmt(buying.price)}
            </motion.button>
          </div>
        )}
      </Sheet>
    </Page>
  )
}

function Badge({ children, cls }: { children: ReactNode; cls: string }) {
  return <span className={`absolute top-2 right-2 text-[10px] font-black rounded-full px-2 py-0.5 ${cls}`}>{children}</span>
}

function Swatches({ label, value, onPick, round }: { label: string; value: string; onPick: (c: string) => void; round?: boolean }) {
  const r = round ? 'rounded-full' : 'rounded-xl'
  return (
    <div>
      <div className="text-sm font-bold mb-2">{label}</div>
      <div className="flex flex-wrap gap-2">
        {SWATCHES.map((c) => (
          <button key={c} aria-label={`${label} ${c}`} onClick={() => onPick(c)} className={`w-9 h-9 ${r} border-2 ${value === c ? 'border-cyan scale-110' : 'border-white/20'}`} style={{ background: c }} />
        ))}
        <label className={`w-9 h-9 ${r} border-2 border-dashed border-white/40 grid place-items-center text-xs overflow-hidden relative`}>
          🎨<input type="color" value={value} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
      </div>
    </div>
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
