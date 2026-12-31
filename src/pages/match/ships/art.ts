// Gerenderte Bilder (Blender, siehe scripts/schiffe): Meer und je Flotten-Design fünf Schiffe, waagerecht (h) und senkrecht (v, eigenes Licht)
import sea from '../../../assets/ships/sea.webp'
import type { Ship } from '../../../games/ships/rules'

const files = import.meta.glob<string>('../../../assets/ships/*-?.webp', { eager: true, query: '?url', import: 'default' })
const url = (skin: string, k: string, dir: 'h' | 'v') => files[`../../../assets/ships/${skin}-${k}-${dir}.webp`]
export const SEA = sea

export const KLASSEN = [
  { k: '5', len: 5, name: 'Schlachtschiff' }, { k: '4', len: 4, name: 'Kreuzer' }, { k: '3a', len: 3, name: 'Zerstörer' },
  { k: '3a', len: 3, name: 'Zerstörer' }, { k: '2', len: 2, name: 'U-Boot' },
]
export const art = url
export const klasse = (s: Ship) => (s.len === 3 ? '3a' : String(s.len))
export const nameOf = (s: Ship) => KLASSEN.find((f) => f.k === klasse(s))!.name

const done = new Set<string>()
export function preload(...skins: string[]) {
  for (const u of [SEA, ...skins.flatMap((s) => KLASSEN.flatMap(({ k }) => [url(s, k, 'h'), url(s, k, 'v')]))]) {
    if (!u || done.has(u)) continue
    done.add(u); new Image().src = u
  }
}
