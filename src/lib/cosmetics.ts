import bergeTag from '../assets/shop/berge-tag.svg?url'

export type DiceFinish = 'matte' | 'gloss' | 'metal' | 'glass'
export type PipStyle = 'pips' | 'numbers' | 'stars' | 'peaks' | 'skulls'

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
  soelden: { name: 'Sölden', style: { body: '#ffffff', body2: '#cfe3f7', pip: '#d81f2a', finish: 'gloss', pipStyle: 'peaks' } },
  gletscher: { name: 'Gletscher', style: { body: '#dff4ff', body2: '#7cc4ee', pip: '#0a4f8a', finish: 'glass', pipStyle: 'peaks' } },
  mandarine: { name: 'Mandarine', style: { body: '#ffa033', body2: '#e85d04', pip: '#ffffff', finish: 'gloss', pipStyle: 'pips' } },
  flamingo: { name: 'Flamingo', style: { body: '#ff9ec7', body2: '#f0468a', pip: '#ffffff', finish: 'gloss', pipStyle: 'pips' } },
  karibik: { name: 'Karibik', style: { body: '#2fe0d0', body2: '#0a8f9e', pip: '#fff3c4', finish: 'gloss', pipStyle: 'pips' } },
  holz: { name: 'Eiche', style: { body: '#d9a066', body2: '#8a5530', pip: '#2b160a', finish: 'matte', pipStyle: 'pips' } },
  lila: { name: 'Lila Laune', style: { body: '#a96bff', body2: '#5b2bd6', pip: '#ffffff', finish: 'gloss', pipStyle: 'pips' } },
  smaragd: { name: 'Smaragd', style: { body: '#1fbf7a', body2: '#04553a', pip: '#e9fff5', finish: 'glass', pipStyle: 'pips' } },
  pirat: { name: 'Pirat', style: { body: '#1c1c22', body2: '#050507', pip: '#ffffff', finish: 'matte', pipStyle: 'skulls' } },
  melone: { name: 'Melone', style: { body: '#ff5a6e', body2: '#d8243f', pip: '#1c1c22', finish: 'gloss', pipStyle: 'pips' } },
  lava: { name: 'Lava', style: { body: '#3a0d05', body2: '#120302', pip: '#ff7a1a', finish: 'gloss', pipStyle: 'pips' } },
  mitternacht: { name: 'Mitternacht', style: { body: '#14284f', body2: '#050b1c', pip: '#ffd76a', finish: 'metal', pipStyle: 'stars' } },
  nordlicht: { name: 'Nordlicht', style: { body: '#19e0a0', body2: '#4a1fa8', pip: '#ffffff', finish: 'glass', pipStyle: 'stars' } },
}

export const DEFAULT_DICE: DiceStyle = { preset: 'hertha', ...DICE_PRESETS.hertha.style }

export function resolveDice(raw: unknown): DiceStyle {
  const r = (raw ?? {}) as Partial<DiceStyle>
  const base = DICE_PRESETS[r.preset ?? '']?.style ?? DEFAULT_DICE
  return { ...base, ...r } as DiceStyle
}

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

/** Helle oder bunte Hintergründe: dafür werden Karten dunkler und Nebentexte heller (Klasse „hell“ in index.css) */
const HELL = ['soelden', 'himmel', 'schnee', 'karibik', 'mandarine', 'minze', 'zucker', 'lavendel', 'kirsche', 'gluehen', 'huette']
export const isBright = (bg?: string) => HELL.includes(bg ?? '')

// ───────────── Spielesaal-Designs (Shop-Kategorie „saal“, Profil-Spalte gear) ─────────────
export type GearSlot = 'felt' | 'cards' | 'fleet' | 'deckel' | 'tiles'
export const GEAR_SLOTS: { slot: GearSlot; label: string; icon: string }[] = [
  { slot: 'felt', label: 'Kniffel · Würfeltisch', icon: '🎲' },
  { slot: 'cards', label: 'Mau-Mau · Kartenrücken', icon: '🃏' },
  { slot: 'fleet', label: 'Schiffe versenken · Flotte', icon: '⚓' },
  { slot: 'deckel', label: 'Schocken · Bierdeckel', icon: '🍺' },
  { slot: 'tiles', label: 'Stadt-Land-Fluss · Buchstabe', icon: '✍️' },
]

/** Bergbild für kleine Flächen */
const BERGE = `url("${bergeTag}") 50% 100%/cover no-repeat,linear-gradient(#3f9be8,#a9d6fa)`
const KARO = 'repeating-linear-gradient(0deg,#c81e2ab3 0 6px,transparent 6px 12px),repeating-linear-gradient(90deg,#c81e2ab3 0 6px,transparent 6px 12px),#fff'

/** Würfeltisch beim Kniffel: ganze Seite und Würfelschale. classic = App-Hintergrund bleibt */
export const FELTS: Record<string, { page?: string; tray: string }> = {
  classic: { tray: '#2b8cff33' },
  soelden: { page: `linear-gradient(#0d3f7599,#0a2c54d9),${BERGE}`, tray: 'linear-gradient(170deg,#f4faff,#a9cdee)' },
  gruen: { page: 'radial-gradient(120% 70% at 50% 20%,#137a4a,#063a22 75%)', tray: 'radial-gradient(circle at 50% 40%,#1f9a60,#0b5a35)' },
  stammtisch: { page: 'repeating-linear-gradient(90deg,#0003 0 2px,transparent 2px 64px),linear-gradient(180deg,#6e4320,#3a200d)', tray: 'linear-gradient(180deg,#b57a42,#7a4a22)' },
  rot: { page: 'radial-gradient(120% 70% at 50% 20%,#8f1230,#3f0614 75%)', tray: 'radial-gradient(circle at 50% 40%,#c2203f,#7a0c26)' },
  meer: { page: 'linear-gradient(180deg,#0b7f8c,#053a4a)', tray: 'linear-gradient(170deg,#3fdccf,#0b8f9e)' },
  lila: { page: 'radial-gradient(120% 70% at 50% 10%,#5a2fb0,#1f0d4a 80%)', tray: 'radial-gradient(circle at 50% 40%,#8a55ee,#4a22a0)' },
  flamingo: { page: 'linear-gradient(180deg,#a82a66,#4d0f35)', tray: 'linear-gradient(170deg,#ff9ec7,#e0457f)' },
  neon: { page: 'repeating-linear-gradient(0deg,#ff3fd026 0 2px,transparent 2px 40px),repeating-linear-gradient(90deg,#3fd0ff26 0 2px,transparent 2px 40px),#0b0221', tray: 'linear-gradient(90deg,#ff3fd066,#3fd0ff66),#12062e' },
  gold: { page: 'radial-gradient(90% 50% at 50% 0%,#a87a1a,transparent 70%),linear-gradient(180deg,#4a3300,#1c1200)', tray: 'linear-gradient(135deg,#ffe28a,#c8901a 60%,#ffd76a)' },
}

export const CARD_BACKS: Record<string, string> = {
  classic: 'repeating-linear-gradient(45deg,#005ca9 0 5px,#0a6fd1 5px 10px)',
  kiez: 'repeating-linear-gradient(90deg,#ffffff 0 6px,#005ca9 6px 12px)',
  neon: 'radial-gradient(circle at 50% 50%,#3fd0ff55,transparent 60%),repeating-linear-gradient(135deg,#0d0d1a 0 4px,#1a0b2e 4px 8px)',
  gold: 'radial-gradient(circle at 30% 25%,#fff6,transparent 40%),repeating-linear-gradient(45deg,#ffd76a 0 5px,#b8860b 5px 10px)',
  soelden: BERGE,
  karo: KARO,
  wald: 'repeating-conic-gradient(from 45deg at 50% 0%,#0f6b43 0 25%,#0a4a2e 0 50%) 0 0/16px 16px',
  flamingo: 'repeating-radial-gradient(circle at 50% 110%,#ff9ec7 0 6px,#f0468a 6px 12px)',
  karibik: 'repeating-linear-gradient(170deg,#2fe0d0 0 7px,#0a8f9e 7px 14px)',
  royal: 'radial-gradient(circle,#ffd76a 0 1.5px,transparent 2px) 0 0/12px 12px,linear-gradient(135deg,#5b2bd6,#2a0f6e)',
  galaxy: 'radial-gradient(1px 1px at 8px 10px,#fff,transparent) 0 0/22px 26px,radial-gradient(circle at 65% 30%,#c77dff,transparent 55%),radial-gradient(circle at 25% 80%,#4cc9f0,transparent 50%),#07031a',
}
/** Flotten mit gerenderten Bildern (src/assets/ships, scripts/schiffe) */
export const FLEETS = ['grau', 'spree', 'rost', 'gold', 'soelden', 'weiss', 'rot', 'retter', 'karibik', 'camo', 'flamingo', 'lila', 'pirat']
export const DECKEL: Record<string, { bg: string; rim: string }> = {
  classic: { bg: 'radial-gradient(circle at 40% 35%,#f5deb3,#d2a46a)', rim: '#7a4a1a' },
  kiez: { bg: 'radial-gradient(circle at 40% 35%,#ffffff,#0a6fd1)', rim: '#002d5a' },
  retro: { bg: 'repeating-radial-gradient(circle at 50% 50%,#e0234e 0 2px,#fff 2px 4px)', rim: '#7a0820' },
  gold: { bg: 'radial-gradient(circle at 40% 35%,#fff6c8,#d4a017)', rim: '#7a5a00' },
  soelden: { bg: BERGE, rim: '#d81f2a' },
  karo: { bg: KARO, rim: '#8a0f1a' },
  holz: { bg: 'repeating-radial-gradient(circle at 48% 50%,#e2b27a 0 3px,#b57a42 3px 5px)', rim: '#4a2a0c' },
  melone: { bg: 'radial-gradient(circle,#ff5a6e 0 58%,#fff 60% 64%,#1f9a4a 66%)', rim: '#0b5a2a' },
  orange: { bg: 'repeating-conic-gradient(#ffb347 0 40deg,#fff1d6 40deg 45deg)', rim: '#e85d04' },
  neon: { bg: 'radial-gradient(circle,#0b0221 0 45%,#ff3fd0 47% 52%,#0b0221 54%)', rim: '#3fd0ff' },
}
export const TILES: Record<string, string> = {
  classic: 'bg-gradient-to-br from-gold to-[#ff8a00] text-night',
  kreide: 'bg-[#1f3a2a] text-white border-4 border-[#8b5a2b] font-mono',
  neon: 'bg-night text-cyan ring-2 ring-cyan shadow-[0_0_24px_#3fd0ff]',
  gold: 'bg-gradient-to-br from-[#fff1b0] via-gold to-[#b8860b] text-night ring-2 ring-white',
  soelden: 'bg-gradient-to-b from-[#3f9be8] to-white text-[#c4141f] border-4 border-[#d81f2a]',
  holz: 'bg-gradient-to-b from-[#d9a066] to-[#8a5530] text-[#2b160a] border-4 border-[#5a3211]',
  eis: 'bg-gradient-to-br from-white via-[#bfe9ff] to-[#5bb6e8] text-[#0a4f8a] ring-2 ring-white',
  flamingo: 'bg-gradient-to-br from-[#ffb3d3] to-[#f0468a] text-white ring-2 ring-white',
  karibik: 'bg-gradient-to-br from-[#2fe0d0] to-[#0a7f9e] text-[#fff3c4]',
  lava: 'bg-gradient-to-br from-[#120302] to-[#5a1206] text-[#ff8a2a] ring-2 ring-[#ff5a1a]',
}
export const GEAR_DEFAULT: Record<GearSlot, string> = { felt: 'classic', cards: 'classic', fleet: 'grau', deckel: 'classic', tiles: 'classic' }
export function gearOf(raw: unknown, slot: GearSlot): string {
  const v = ((raw ?? {}) as Record<string, string>)[slot]
  const tbl: Record<GearSlot, string[]> = { felt: Object.keys(FELTS), cards: Object.keys(CARD_BACKS), fleet: FLEETS, deckel: Object.keys(DECKEL), tiles: Object.keys(TILES) }
  return v && tbl[slot].includes(v) ? v : GEAR_DEFAULT[slot]
}
