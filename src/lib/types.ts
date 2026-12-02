import type { Rules, Scores } from './scoring'

export interface Profile {
  id: string
  username: string
  display_name: string
  cup: string
  dice: Record<string, unknown>
}

export interface Game {
  id: string
  code: string | null
  mode: 'duel' | 'solo'
  status: 'waiting' | 'playing' | 'finished' | 'aborted'
  rules: Rules
  created_by: string
  current_player: string | null
  round: number
  roll_no: number
  dice: number[]
  held: boolean[]
  winner: string | null
  rematch_id: string | null
  last_move: { type: string; by?: string; cat?: string; points?: number; bonus?: number; roll?: number } | null
  created_at: string
  updated_at: string
  finished_at: string | null
}

export interface GamePlayer {
  game_id: string
  user_id: string
  seat: number
  scores: Scores
  kniffel_bonus: number
  total: number
  profiles?: Profile
}
