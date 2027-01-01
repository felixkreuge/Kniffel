import type { Rules, Scores } from './scoring'

export interface Profile {
  id: string
  username: string
  display_name: string
  cup: string
  dice: Record<string, unknown>
  coins: number
  xp: number
  background: string
  gear?: Record<string, string>
  last_daily: string | null
  /** Eigene Chat-Nachricht, steht im Spiel vorne */
  phrase?: string | null
  is_admin?: boolean
}

export interface Game {
  id: string
  code: string | null
  mode: 'duel' | 'solo' | 'async' | 'paper'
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
  max_players: number
  /** Zettel: Gäste ohne Account */
  guests?: { name: string; total: number }[] | null
}

export interface GamePlayer {
  game_id: string
  user_id: string
  seat: number
  scores: Scores
  kniffel_bonus: number
  total: number
  dice?: number[]
  held?: boolean[]
  roll_no?: number
  forfeited?: boolean
  reward?: { coins: number; xp: number; levelUp?: number | null; levelBonus?: number; note?: string; parts?: { k: string; n: number; x?: number }[] } | null
  profiles?: Profile
}

export interface ShopItem { id: string; kind: 'cup' | 'dice' | 'bg' | 'feature' | 'saal'; name: string; price: number; min_level: number; sort: number }
