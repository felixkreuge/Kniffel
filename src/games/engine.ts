// Lokale Spiel-Engine für Pass & Play: bildet die Server-RPCs der Saal-Spiele in TypeScript nach.
// Gleiche Zustandsform wie matches.state / match_private / match_hidden, damit die Spiel-Komponenten unverändert laufen.
import type { GameKind, Match, MatchPlayer } from '../pages/match/types'

export class GameError extends Error {}
export const fail = (msg: string): never => { throw new GameError(msg) }

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Ctx {
  m: Match
  players: MatchPlayer[]
  priv: Record<string, any>
  hidden: any
  rand: () => number
}

export type Handler = (c: Ctx, me: string, args: Record<string, any>) => any

export interface LocalRules {
  /** Einstellungen normalisieren + Startzustand (wie <spiel>_init) */
  init: (c: Ctx) => void
  rpc: Record<string, Handler>
  /** Wer muss jetzt ans Handy? (null = niemand, Spiel vorbei) */
  actor: (c: Ctx) => string | null
  /** Gibt es Geheimes? Dann Übergabe-Bildschirm zwischen den Spielern */
  secret: (c: Ctx) => boolean
}

export const randInt = (c: Ctx, n: number) => Math.floor(c.rand() * n)
export function shuffle<T>(c: Ctx, a: T[]): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) { const j = randInt(c, i + 1); [r[i], r[j]] = [r[j], r[i]] }
  return r
}
export const active = (c: Ctx) => c.players.filter((p) => !p.forfeited)
export const seatOrder = (c: Ctx) => [...c.players].sort((a, b) => a.seat - b.seat)
export const pub = (c: Ctx, u: string) => c.players.find((p) => p.user_id === u)!

export function finish(c: Ctx, winners: string[]) {
  if (c.m.status !== 'playing') return
  c.m.status = 'finished'
  c.m.winners = winners
  c.m.turn = null
  c.m.deadline = null
}

export function newCtx(game: GameKind, names: string[], settings: Record<string, unknown>, rand: () => number = Math.random): Ctx {
  const now = new Date().toISOString()
  const players: MatchPlayer[] = names.map((n, i) => ({
    match_id: 'local', user_id: `p${i}`, seat: i, score: 0, public: {}, reward: null, forfeited: false,
    profiles: { id: `p${i}`, username: `p${i}`, display_name: n } as MatchPlayer['profiles'],
  }))
  const m: Match = {
    id: 'local', game, mode: 'async', status: 'playing', code: null, created_by: 'p0', max_players: names.length,
    settings: { ...settings }, state: {}, turn: null, deadline: null, stake: 0, pot: 0, winners: null, rematch_id: null, updated_at: now,
  }
  return { m, players, priv: Object.fromEntries(players.map((p) => [p.user_id, {}])), hidden: {}, rand }
}

export function clone(c: Ctx): Ctx {
  return { m: structuredClone(c.m), players: structuredClone(c.players), priv: structuredClone(c.priv), hidden: structuredClone(c.hidden), rand: c.rand }
}
