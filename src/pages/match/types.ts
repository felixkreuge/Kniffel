import type { Profile } from '../../lib/types'

export type GameKind = 'ships' | 'schocken' | 'maumau' | 'slf'

export interface Match {
  id: string
  game: GameKind
  mode: 'live' | 'async'
  status: 'waiting' | 'playing' | 'finished' | 'aborted'
  code: string | null
  created_by: string
  max_players: number
  settings: Record<string, unknown>
  state: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  turn: string | null
  deadline: string | null
  stake: number
  pot: number
  winners: string[] | null
  rematch_id: string | null
  updated_at: string
}

export interface MatchPlayer {
  match_id: string
  user_id: string
  seat: number
  score: number
  public: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  reward: { coins: number; xp: number; levelUp?: number | null; note?: string; pot?: number } | null
  forfeited: boolean
  profiles?: Profile
}

export interface GameProps {
  m: Match
  players: MatchPlayer[]
  me: string
  priv: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  act: <T = unknown>(fn: string, args: Record<string, unknown>) => Promise<T | null>
  top: React.ReactNode
}

export const GAMES: Record<GameKind, { name: string; icon: string; min: number; max: number; grad: string; sub: string }> = {
  ships: { name: 'Schiffe versenken', icon: '⚓', min: 2, max: 2, grad: 'from-[#0a6fd1] to-[#002d5a]', sub: 'Flotte verstecken, Gegner versenken' },
  schocken: { name: 'Schocken', icon: '🍺', min: 2, max: 6, grad: 'from-[#c58a4a] to-[#4a2a0c]', sub: 'Der Kneipen-Klassiker mit Deckeln' },
  maumau: { name: 'Mau-Mau', icon: '🃏', min: 2, max: 6, grad: 'from-[#e0234e] to-[#5a0b1e]', sub: '7 ziehen, 8 aussetzen, Bube wünscht' },
  slf: { name: 'Stadt-Land-Fluss', icon: '✍️', min: 2, max: 6, grad: 'from-[#39b26b] to-[#0a4d2a]', sub: 'Ein Buchstabe, alle gegen die Uhr' },
}
