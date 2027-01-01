// 6er-Kniffel: alle Felder zeigen oder nur die offenen. Bleibt auf dem Handy gemerkt
import { useSyncExternalStore } from 'react'
import type { Filter } from './zettel'

const KEY = 'kniffel6-filter'
const subs = new Set<() => void>()
const read = (): Filter => { try { return localStorage.getItem(KEY) === 'open' ? 'open' : 'all' } catch { return 'all' } }
export const setGameFilter = (f: Filter) => { try { localStorage.setItem(KEY, f) } catch { /* egal */ } subs.forEach((s) => s()) }
export const useGameFilter = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, read)
