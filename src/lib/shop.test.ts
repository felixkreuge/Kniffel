import { describe, expect, it } from 'vitest'
import cup from '../components/Cup.tsx?raw'
import css from '../index.css?raw'
import { BALLS, JERSEYS, JUBEL } from '../pages/casino/elfmeter/looks'
import { CARD_BACKS, DECKEL, DECKS, DICE_PRESETS, FELTS, FLEETS, PTABLES, TILES } from './cosmetics'

const raw = (g: Record<string, string>) => Object.values(g).join('\n')
const sql = raw(import.meta.glob<string>('../../supabase/migrations/*.sql', { eager: true, query: '?raw', import: 'default' }))
const ships = Object.keys(import.meta.glob('../assets/ships/*.webp'))
const items = [...new Set([...sql.matchAll(/^\s*\('(cup|dice|bg|felt|cards|fleet|deckel|tiles|ptable|deck|trikot|ball|jubel):(\w+)', '/gm)].map((m) => `${m[1]}:${m[2]}`))]
const HAS: Record<string, (id: string) => boolean> = {
  cup: (id) => cup.includes(`case '${id}'`) || cup.includes(`\n  ${id}: (`),
  bg: (id) => id === 'hertha' || css.includes(`.app-bg.bg-${id} {`),
  dice: (id) => id in DICE_PRESETS, felt: (id) => id in FELTS, cards: (id) => id in CARD_BACKS, deckel: (id) => id in DECKEL, tiles: (id) => id in TILES, ptable: (id) => id in PTABLES, deck: (id) => id in DECKS, trikot: (id) => id in JERSEYS, ball: (id) => id in BALLS, jubel: (id) => id in JUBEL,
  fleet: (id) => FLEETS.includes(id) && ['5', '4', '3a', '2'].every((k) => ['h', 'v'].every((d) => ships.includes(`../assets/ships/${id}-${k}-${d}.webp`))),
}

describe('Shop', () => {
  it('jeder Artikel hat ein Design', () => {
    expect(items.length).toBeGreaterThan(100)
    expect(items.filter((i) => !HAS[i.split(':')[0]](i.split(':')[1]))).toEqual([])
  })
  it('Sölden-Edition gibt es in jeder Kategorie', () => {
    expect(Object.keys(HAS).filter((k) => !items.includes(`${k}:soelden`))).toEqual([])
  })
})
