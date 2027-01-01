// „Spannend bis zum Schluss“: Punktestände erst zeigen, wenn alle fertig sind.
// Eigene Einstellung (dieses Handy, Vorgabe für neue Runden) oder rules.secret: vom Ersteller für alle in der Runde (Migration 0046).
import { useSyncExternalStore } from 'react'
import type { Rules } from './scoring'

const KEY = 'kniffel-punkte-geheim'
const subs = new Set<() => void>()
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export const setSecret = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* egal */ } subs.forEach((f) => f()) }
export const useSecret = (rules?: Rules) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, read) || !!rules?.secret
/** Regeln mit bzw. ohne „für alle geheim“ (SQL: rules_secret) */
export const withSecret = ({ secret: _, ...r }: Rules, on: boolean): Rules => (on ? { ...r, secret: true } : r)
