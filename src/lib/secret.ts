// Einstellung „Spannend bis zum Schluss“: Punktestände erst zeigen, wenn alle fertig sind. Gilt für dieses Handy.
import { useSyncExternalStore } from 'react'

const KEY = 'kniffel-punkte-geheim'
const subs = new Set<() => void>()
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export const setSecret = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* egal */ } subs.forEach((f) => f()) }
export const useSecret = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, read)
