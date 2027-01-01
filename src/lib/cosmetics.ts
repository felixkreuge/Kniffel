import { BALLS, JERSEYS, JUBEL } from '../pages/casino/elfmeter/looks'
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
  soelden: { name: 'Sölden', style: { body: '#ffffff', body2: '#cfe3f7', pip: '#0b5a2b', finish: 'gloss', pipStyle: 'peaks' } },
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
export type GearSlot = 'felt' | 'cards' | 'fleet' | 'deckel' | 'tiles' | 'ptable' | 'deck' | 'trikot' | 'ball' | 'jubel'
export const GEAR_SLOTS: { slot: GearSlot; label: string; icon: string }[] = [
  { slot: 'trikot', label: 'Elfmeter · Trikot', icon: '👕' },
  { slot: 'ball', label: 'Elfmeter · Ball', icon: '⚽' },
  { slot: 'jubel', label: 'Elfmeter · Torjubel', icon: '🎉' },
  { slot: 'felt', label: 'Kniffel · Würfeltisch', icon: '🎲' },
  { slot: 'ptable', label: 'Poker · Tisch', icon: '♠\uFE0E' },
  { slot: 'deck', label: 'Poker · Kartenblatt', icon: '🃏' },
  { slot: 'cards', label: 'Poker & Mau-Mau · Kartenrücken', icon: '🃏' },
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

/** Klassische Casino-Rückseite: Rautengitter mit weißem Rand */
const rueck = (a: string, b: string) => `linear-gradient(#fff,#fff) 50% 0/100% 5% no-repeat,linear-gradient(#fff,#fff) 50% 100%/100% 5% no-repeat,linear-gradient(#fff,#fff) 0 50%/7% 100% no-repeat,linear-gradient(#fff,#fff) 100% 50%/7% 100% no-repeat,repeating-linear-gradient(45deg,#ffffff59 0 1px,transparent 1px 6px),repeating-linear-gradient(-45deg,#ffffff59 0 1px,transparent 1px 6px),radial-gradient(circle,${a},${b})`
export const CARD_BACKS: Record<string, string> = {
  classic: 'repeating-linear-gradient(45deg,#005ca9 0 5px,#0a6fd1 5px 10px)',
  kiez: 'repeating-linear-gradient(90deg,#ffffff 0 6px,#005ca9 6px 12px)',
  neon: 'radial-gradient(circle at 50% 50%,#3fd0ff55,transparent 60%),repeating-linear-gradient(135deg,#0d0d1a 0 4px,#1a0b2e 4px 8px)',
  gold: 'radial-gradient(circle at 30% 25%,#fff6,transparent 40%),repeating-linear-gradient(45deg,#ffd76a 0 5px,#b8860b 5px 10px)',
  soelden: BERGE,
  casino: rueck('#b3142e', '#7d0a1d'),
  casinoblau: rueck('#1d4f9c', '#12336a'),
  schwarz: 'radial-gradient(circle at 50% 50%,#ffd76a 0 12%,transparent 13%),repeating-conic-gradient(from 45deg,#1b1b22 0 25%,#2c2c36 0 50%) 0 0/12px 12px',
  herz: 'radial-gradient(circle at 34% 38%,#ff5a7a 0 18%,transparent 19%),radial-gradient(circle at 66% 38%,#ff5a7a 0 18%,transparent 19%),conic-gradient(from 315deg at 50% 72%,#ff5a7a 0 90deg,transparent 0) 50% 100%/62% 60% no-repeat,#5a0b1e',
  karo: KARO,
  wald: 'repeating-conic-gradient(from 45deg at 50% 0%,#0f6b43 0 25%,#0a4a2e 0 50%) 0 0/16px 16px',
  flamingo: 'repeating-radial-gradient(circle at 50% 110%,#ff9ec7 0 6px,#f0468a 6px 12px)',
  karibik: 'repeating-linear-gradient(170deg,#2fe0d0 0 7px,#0a8f9e 7px 14px)',
  royal: 'radial-gradient(circle,#ffd76a 0 1.5px,transparent 2px) 0 0/12px 12px,linear-gradient(135deg,#5b2bd6,#2a0f6e)',
  galaxy: 'radial-gradient(1px 1px at 8px 10px,#fff,transparent) 0 0/22px 26px,radial-gradient(circle at 65% 30%,#c77dff,transparent 55%),radial-gradient(circle at 25% 80%,#4cc9f0,transparent 50%),#07031a',
}
/** Pokertisch: Filz, Rand, Linie auf dem Filz */
export const PTABLES: Record<string, { felt: string; rail: string; line: string }> = {
  classic: { felt: 'radial-gradient(ellipse at 50% 42%,#1c8a55,#0a4a2c 78%)', rail: 'linear-gradient(160deg,#5b3318,#2a1408)', line: '#ffffff40' },
  soelden: { felt: `radial-gradient(ellipse at 50% 45%,#0d3f75cc,#0a2c54f2 85%),${BERGE}`, rail: 'linear-gradient(160deg,#ffffff,#a9cdee)', line: '#ffffff66' },
  blau: { felt: 'radial-gradient(ellipse at 50% 42%,#1d63c9,#0a2a63 78%)', rail: 'linear-gradient(160deg,#2b2f3a,#0e1016)', line: '#ffffff45' },
  rot: { felt: 'radial-gradient(ellipse at 50% 42%,#a81b3a,#4b0717 78%)', rail: 'linear-gradient(160deg,#4a2412,#1d0c05)', line: '#ffd76a55' },
  schwarz: { felt: 'radial-gradient(ellipse at 50% 42%,#33363f,#101116 78%)', rail: 'linear-gradient(160deg,#8b8f99,#2a2c33)', line: '#ffffff30' },
  lila: { felt: 'radial-gradient(ellipse at 50% 42%,#6d3fd0,#28104f 78%)', rail: 'linear-gradient(160deg,#2a1746,#0f0720)', line: '#ffffff45' },
  holz: { felt: 'repeating-linear-gradient(92deg,#0000001f 0 2px,transparent 2px 46px),radial-gradient(ellipse at 50% 42%,#a56a37,#56301a 85%)', rail: 'linear-gradient(160deg,#3b1f0e,#170a04)', line: '#ffe2b055' },
  kiez: { felt: 'repeating-linear-gradient(115deg,#ffffff14 0 26px,transparent 26px 62px),radial-gradient(ellipse at 50% 42%,#0a6fd1,#003a73 80%)', rail: 'linear-gradient(160deg,#ffffff,#b9cbe0)', line: '#ffffff80' },
  flamingo: { felt: 'radial-gradient(ellipse at 50% 42%,#ee5c98,#8c1f56 80%)', rail: 'linear-gradient(160deg,#ffe0ee,#ff9ec7)', line: '#ffffff66' },
  neon: { felt: 'repeating-linear-gradient(0deg,#ff3fd01f 0 1px,transparent 1px 34px),repeating-linear-gradient(90deg,#3fd0ff1f 0 1px,transparent 1px 34px),radial-gradient(ellipse at 50% 42%,#1d0a45,#0b0221 80%)', rail: 'linear-gradient(135deg,#ff3fd0,#3fd0ff)', line: '#3fd0ff99' },
  gold: { felt: 'radial-gradient(ellipse at 50% 42%,#14503a,#06231a 80%)', rail: 'linear-gradient(135deg,#ffe28a,#b8860b 45%,#fff1b0 60%,#a8760a)', line: '#ffd76aaa' },
}

/** Kartenblatt: Farben für ♠ ♥ ♦ ♣, Untergrund, Rahmen. big = extragroße Zeichen */
export interface DeckStyle { bg: string; suits: [string, string, string, string]; edge: string; robe: [string, string]; big?: boolean; serif?: boolean }
const SCHWARZ = '#0b1a2e', ROT = '#d62839'
export const DECKS: Record<string, DeckStyle> = {
  classic: { bg: 'linear-gradient(160deg,#ffffff,#eef2f7)', suits: [SCHWARZ, ROT, ROT, SCHWARZ], edge: '#cfd8e3', robe: ['#d62839', '#1d4f9c'] },
  soelden: { bg: 'linear-gradient(180deg,#d7ecfb 0%,#ffffff 45%)', suits: ['#0a3c66', '#d81f2a', '#d81f2a', '#0a3c66'], edge: '#7cc4ee', robe: ['#d81f2a', '#3f9be8'] },
  vier: { bg: 'linear-gradient(160deg,#ffffff,#eef2f7)', suits: [SCHWARZ, ROT, '#1c6fe0', '#0f8a45'], edge: '#cfd8e3', robe: ['#d62839', '#1c6fe0'] },
  gross: { bg: '#ffffff', suits: ['#000000', '#e0001b', '#e0001b', '#000000'], edge: '#9aa7b8', robe: ['#e0001b', '#1d4f9c'], big: true },
  vintage: { bg: 'radial-gradient(circle at 50% 40%,#fbf0d4,#e6d0a2)', suits: ['#2b1a0e', '#9c1f1f', '#9c1f1f', '#2b1a0e'], edge: '#a8824a', robe: ['#9c1f1f', '#31533f'], serif: true },
  nacht: { bg: 'linear-gradient(160deg,#2a3142,#11151f)', suits: ['#e8f1ff', '#ff6b81', '#ff6b81', '#e8f1ff'], edge: '#55617a', robe: ['#ff6b81', '#5b8cff'] },
  pastell: { bg: 'linear-gradient(160deg,#fff7fb,#eaf3ff)', suits: ['#5b4b9a', '#e85d8f', '#d9822b', '#2f8f7a'], edge: '#d9c9ea', robe: ['#e85d8f', '#8fb7f0'] },
  neon: { bg: 'linear-gradient(160deg,#190b36,#090216)', suits: ['#3fd0ff', '#ff4fc3', '#ffb03f', '#4dff9a'], edge: '#ff3fd0', robe: ['#ff4fc3', '#3fd0ff'] },
  gold: { bg: 'linear-gradient(135deg,#fff6d2,#e9c25c 55%,#fff0b8)', suits: ['#2a1a00', '#a3122b', '#a3122b', '#2a1a00'], edge: '#8a6200', robe: ['#a3122b', '#2a1a00'], serif: true },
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
export const GEAR_DEFAULT: Record<GearSlot, string> = { trikot: 'heim', ball: 'flutlicht', jubel: 'arme', ptable: 'classic', deck: 'classic', felt: 'classic', cards: 'classic', fleet: 'grau', deckel: 'classic', tiles: 'classic' }
export function gearOf(raw: unknown, slot: GearSlot): string {
  const v = ((raw ?? {}) as Record<string, string>)[slot]
  const tbl: Record<GearSlot, string[]> = { trikot: Object.keys(JERSEYS), ball: Object.keys(BALLS), jubel: Object.keys(JUBEL), ptable: Object.keys(PTABLES), deck: Object.keys(DECKS), felt: Object.keys(FELTS), cards: Object.keys(CARD_BACKS), fleet: FLEETS, deckel: Object.keys(DECKEL), tiles: Object.keys(TILES) }
  return v && tbl[slot].includes(v) ? v : GEAR_DEFAULT[slot]
}
