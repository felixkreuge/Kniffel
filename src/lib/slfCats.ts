// Stadt, Land, Fluss: Kategorien zum Aussuchen plus eigene (bleiben auf dem Handy gespeichert)
import { cleanCats, MAX_CATS, MIN_CATS } from '../games/slf/rules'

export const SLF_CATS = ['Stadt', 'Land', 'Fluss', 'Name', 'Tier', 'Beruf', 'Marke', 'Fußballverein', 'Essen & Trinken', 'Promi', 'Berliner Kiez', 'Film/Serie', 'Sportart']
const read = (k: string): string[] => { try { const x = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(x) ? cleanCats(x, 40) : [] } catch { return [] } }
const write = (k: string, l: string[]) => { try { localStorage.setItem(k, JSON.stringify(l)) } catch { /* egal */ } }
export const loadOwn = () => read('slf-own')
export const saveOwn = (l: string[]) => write('slf-own', l)
/** Zuletzt gespielte Auswahl, null = noch keine */
export const loadPick = () => { const l = read('slf-pick'); return l.length >= MIN_CATS ? l.slice(0, MAX_CATS) : null }
export const savePick = (l: string[]) => write('slf-pick', l)
