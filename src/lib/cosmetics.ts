export type DiceFinish = 'matte' | 'gloss' | 'metal' | 'glass'
export type PipStyle = 'pips' | 'numbers' | 'stars'

export interface DiceStyle {
  preset?: string
  body: string
  body2: string
  pip: string
  finish: DiceFinish
  pipStyle: PipStyle
}

export const DICE_PRESETS: Record<string, { name: string; style: DiceStyle }> = {
  hertha: { name: 'Blau-Weiß', style: { body: '#0a6fd1', body2: '#004a8f', pip: '#ffffff', finish: 'gloss', pipStyle: 'pips' } },
  classic: { name: 'Klassik', style: { body: '#ffffff', body2: '#dfe6ef', pip: '#0b1a2e', finish: 'gloss', pipStyle: 'pips' } },
  neon: { name: 'Neon', style: { body: '#0d0d1a', body2: '#1a0b2e', pip: '#3fd0ff', finish: 'glass', pipStyle: 'pips' } },
  gold: { name: 'Gold', style: { body: '#ffd76a', body2: '#b8860b', pip: '#3a2600', finish: 'metal', pipStyle: 'pips' } },
  carbon: { name: 'Carbon', style: { body: '#2a2f38', body2: '#0e1116', pip: '#ff4d6d', finish: 'matte', pipStyle: 'pips' } },
  ice: { name: 'Eis', style: { body: '#bfe9ff', body2: '#5bb6e8', pip: '#002d5a', finish: 'glass', pipStyle: 'pips' } },
  ruby: { name: 'Rubin', style: { body: '#e0234e', body2: '#7a0820', pip: '#ffffff', finish: 'gloss', pipStyle: 'pips' } },
  toxic: { name: 'Toxic', style: { body: '#39ff88', body2: '#0a8f45', pip: '#062b16', finish: 'gloss', pipStyle: 'numbers' } },
  galaxy: { name: 'Galaxie', style: { body: '#5b2bd6', body2: '#120638', pip: '#ffd76a', finish: 'glass', pipStyle: 'stars' } },
  chrome: { name: 'Chrom', style: { body: '#f2f5f9', body2: '#7d8794', pip: '#005ca9', finish: 'metal', pipStyle: 'numbers' } },
  diamond: { name: 'Diamant', style: { body: '#e8fbff', body2: '#7fd8ff', pip: '#b5179e', finish: 'glass', pipStyle: 'stars' } },
}

export const DEFAULT_DICE: DiceStyle = { preset: 'hertha', ...DICE_PRESETS.hertha.style }

export function resolveDice(raw: unknown): DiceStyle {
  const r = (raw ?? {}) as Partial<DiceStyle>
  const base = DICE_PRESETS[r.preset ?? '']?.style ?? DEFAULT_DICE
  return { ...base, ...r } as DiceStyle
}

export interface CupDef { id: string; name: string; tagline: string }
export const CUPS: CupDef[] = [
  { id: 'hertha', name: 'Ostkurve', tagline: 'Blau-weiß gestreift, Leder innen' },
  { id: 'leder', name: 'Kneipe', tagline: 'Klassisches Leder, abgewetzt' },
  { id: 'neon', name: 'Neon Nights', tagline: 'Leuchtet im Club' },
  { id: 'gold', name: 'Pokal', tagline: 'Für Meister' },
  { id: 'carbon', name: 'Carbon', tagline: 'Leicht. Schnell. Böse.' },
  { id: 'holz', name: 'Eiche', tagline: 'Handgedrechselt' },
  { id: 'galaxy', name: 'Galaxie', tagline: 'Würfeln im All' },
  { id: 'eis', name: 'Eisbecher', tagline: 'Cool bleiben' },
  { id: 'diamant', name: 'Diamant', tagline: 'Für die ganz Großen' },
]

export function finishBackground(s: DiceStyle) {
  switch (s.finish) {
    case 'matte':
      return `linear-gradient(145deg, ${s.body}, ${s.body2})`
    case 'gloss':
      return `radial-gradient(120% 90% at 25% 15%, rgba(255,255,255,.55), transparent 42%), linear-gradient(145deg, ${s.body}, ${s.body2})`
    case 'metal':
      return `linear-gradient(135deg, rgba(255,255,255,.7) 0%, transparent 28%, rgba(255,255,255,.35) 52%, transparent 70%), linear-gradient(145deg, ${s.body}, ${s.body2})`
    case 'glass':
      return `radial-gradient(100% 80% at 30% 20%, rgba(255,255,255,.35), transparent 45%), linear-gradient(145deg, ${s.body}cc, ${s.body2}e6)`
  }
}

export const BACKGROUNDS: { id: string; name: string }[] = [
  { id: 'hertha', name: 'Blau-Weiß' }, { id: 'night', name: 'Flutlicht' }, { id: 'sunset', name: 'Spree-Sunset' },
  { id: 'neon', name: 'Neon-Grid' }, { id: 'forest', name: 'Grunewald' }, { id: 'galaxy', name: 'Galaxie' }, { id: 'gold', name: 'Goldrausch' },
]

// ───────────── Spielesaal-Designs (Shop-Kategorie „saal“, Profil-Spalte gear) ─────────────
export type GearSlot = 'cards' | 'fleet' | 'deckel' | 'tiles'
export const GEAR_SLOTS: { slot: GearSlot; label: string; icon: string }[] = [
  { slot: 'cards', label: 'Mau-Mau · Kartenrücken', icon: '🃏' },
  { slot: 'fleet', label: 'Schiffe versenken · Flotte', icon: '⚓' },
  { slot: 'deckel', label: 'Schocken · Bierdeckel', icon: '🍺' },
  { slot: 'tiles', label: 'Stadt-Land-Fluss · Buchstabe', icon: '✍️' },
]

export const CARD_BACKS: Record<string, string> = {
  classic: 'repeating-linear-gradient(45deg,#005ca9 0 5px,#0a6fd1 5px 10px)',
  kiez: 'repeating-linear-gradient(90deg,#ffffff 0 6px,#005ca9 6px 12px)',
  neon: 'radial-gradient(circle at 50% 50%,#3fd0ff55,transparent 60%),repeating-linear-gradient(135deg,#0d0d1a 0 4px,#1a0b2e 4px 8px)',
  gold: 'radial-gradient(circle at 30% 25%,#fff6,transparent 40%),repeating-linear-gradient(45deg,#ffd76a 0 5px,#b8860b 5px 10px)',
}
export const FLEETS: Record<string, { hull: string; flat: string }> = {
  grau: { hull: 'linear-gradient(135deg,#c0c8d4,#5a6575)', flat: '#c0c8d4' },
  spree: { hull: 'linear-gradient(135deg,#ffffff,#0a6fd1)', flat: '#7fb8f0' },
  rost: { hull: 'linear-gradient(135deg,#e08a4a,#6b2a0c)', flat: '#c26a32' },
  gold: { hull: 'linear-gradient(135deg,#fff1b0,#b8860b)', flat: '#ffd76a' },
}
export const DECKEL: Record<string, { bg: string; rim: string }> = {
  classic: { bg: 'radial-gradient(circle at 40% 35%,#f5deb3,#d2a46a)', rim: '#7a4a1a' },
  kiez: { bg: 'radial-gradient(circle at 40% 35%,#ffffff,#0a6fd1)', rim: '#002d5a' },
  retro: { bg: 'repeating-radial-gradient(circle at 50% 50%,#e0234e 0 2px,#fff 2px 4px)', rim: '#7a0820' },
  gold: { bg: 'radial-gradient(circle at 40% 35%,#fff6c8,#d4a017)', rim: '#7a5a00' },
}
export const TILES: Record<string, string> = {
  classic: 'bg-gradient-to-br from-gold to-[#ff8a00] text-night',
  kreide: 'bg-[#1f3a2a] text-white border-4 border-[#8b5a2b] font-mono',
  neon: 'bg-night text-cyan ring-2 ring-cyan shadow-[0_0_24px_#3fd0ff]',
  gold: 'bg-gradient-to-br from-[#fff1b0] via-gold to-[#b8860b] text-night ring-2 ring-white',
}
export const GEAR_DEFAULT: Record<GearSlot, string> = { cards: 'classic', fleet: 'grau', deckel: 'classic', tiles: 'classic' }
export function gearOf(raw: unknown, slot: GearSlot): string {
  const v = ((raw ?? {}) as Record<string, string>)[slot]
  const tbl: Record<GearSlot, Record<string, unknown>> = { cards: CARD_BACKS, fleet: FLEETS, deckel: DECKEL, tiles: TILES }
  return v && v in tbl[slot] ? v : GEAR_DEFAULT[slot]
}
