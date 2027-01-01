import type { Profile } from '../../lib/types'

export type GameKind = 'ships' | 'schocken' | 'maumau' | 'slf' | 'poker'
/** Spiele mit Einrichtung im Spielesaal und Pass & Play. Poker wohnt im Casino (src/pages/poker) */
export type SaalGame = Exclude<GameKind, 'poker'>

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
  vs_bot?: boolean
  started_at?: string | null
}

export interface MatchPlayer {
  match_id: string
  user_id: string
  seat: number
  score: number
  public: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  reward: { coins: number; xp: number; levelUp?: number | null; note?: string; pot?: number } | null
  forfeited: boolean
  is_bot?: boolean
  profiles?: Profile
}

export interface GameProps {
  m: Match
  players: MatchPlayer[]
  me: string
  priv: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  act: <T = unknown>(fn: string, args: Record<string, unknown>) => Promise<T | null>
  /** leiser Aufruf ohne Fehler-Toast (Autosave usw.) */
  rpc: <T = unknown>(fn: string, args: Record<string, unknown>) => Promise<T | null>
  top: React.ReactNode
  /** Pass & Play: alle an einem Handy */
  local?: boolean
}

export type PlayMode = 'live' | 'async' | 'bot' | 'local'

export interface GameInfo {
  name: string
  icon: string
  min: number
  max: number
  grad: string
  sub: string
  /** seit wann im Saal (für das NEU-Badge, 14 Tage) */
  added: string
  modes: Record<PlayMode, boolean>
  /** Kurzregeln fürs „?“-Sheet */
  rules: string[]
  /** Bin ich gerade gefragt? (Startseite) */
  homeTurn: (m: Pick<Match, 'status' | 'turn' | 'state' | 'game'>, me: string) => boolean
}

const turnOf = (m: Pick<Match, 'status' | 'turn'>, me: string) => m.status === 'playing' && m.turn === me

export const GAMES: Record<GameKind, GameInfo> = {
  ships: {
    name: 'Schiffe versenken', icon: '⚓', min: 2, max: 2, grad: 'from-[#0a6fd1] to-[#002d5a]', sub: 'Flotte verstecken, Gegner versenken',
    added: '2026-12-03', modes: { live: true, async: true, bot: true, local: true },
    rules: ['Jeder versteckt 5 Schiffe (5, 4, 3, 3, 2 Felder) auf seinem 10×10-Feld.', 'Abwechselnd wird geschossen: Finger auflegen, zielen, loslassen = Feuer.',
      'Zwei Modi: „Klassisch“ ist nur schießen. „Mit Extras“ hat jeder zusätzlich je einmal: 📡 Aufklärer (zählt Schiffsteile in 3×3 Feldern, danach schießt du normal), 💣 Bombe (5 Felder als Kreuz) und 🚀 Torpedo (läuft von links durch die Reihe bis zum ersten Schiff).',
      'Wer zuerst alle gegnerischen Schiffe versenkt, gewinnt.'],
    homeTurn: (m, me) => turnOf(m, me) || (m.status === 'playing' && m.state?.phase === 'place' && !m.state?.ready?.[me]),
  },
  schocken: {
    name: 'Schocken', icon: '🍺', min: 2, max: 6, grad: 'from-[#c58a4a] to-[#4a2a0c]', sub: 'Der Kneipen-Klassiker mit Deckeln',
    added: '2026-12-03', modes: { live: true, async: true, bot: true, local: true },
    rules: ['Bis zu 3 Würfe mit 3 Würfeln – der Erste legt fest, wie oft alle werfen dürfen.', 'Rangfolge: Schock aus (1-1-1) › Jule (4-2-1) › Schock doof (1-1-2) › Schock 6…2 › General › Straße › Zahl.',
      'Der schlechteste Wurf kassiert so viele Deckel, wie der beste wert ist.', 'Zwei Sechsen darfst du zu einer Eins drehen.', 'Wer am Ende alle Deckel hat, verliert die Halbzeit.'],
    homeTurn: turnOf,
  },
  maumau: {
    name: 'Mau-Mau', icon: '🃏', min: 2, max: 6, grad: 'from-[#e0234e] to-[#5a0b1e]', sub: '7 ziehen, 8 aussetzen, Bube wünscht',
    added: '2026-12-03', modes: { live: true, async: true, bot: true, local: true },
    rules: ['Leg eine Karte mit gleicher Farbe oder gleichem Wert. Passt nichts: eine ziehen.', '7: Der Nächste zieht 2 (mit eigener 7 weitergeben). 8: Der Nächste setzt aus.',
      'Bube geht auf alles – du wünschst dir eine Farbe.', 'Vorletzte Karte? „Mau!“ drücken, sonst 2 Strafkarten.', 'Restkarten zählen als Minuspunkte, bei 100 ist Schluss.'],
    homeTurn: turnOf,
  },
  slf: {
    name: 'Stadt-Land-Fluss', icon: '✍️', min: 2, max: 6, grad: 'from-[#39b26b] to-[#0a4d2a]', sub: 'Ein Buchstabe, alle gegen die Uhr',
    added: '2026-12-03', modes: { live: true, async: true, bot: true, local: true },
    rules: ['Ein Buchstabe, eine Uhr: Für jede Kategorie ein Wort mit diesem Anfangsbuchstaben.', 'Wer zuerst Stopp ruft, lässt den anderen noch 10 Sekunden.',
      'Danach wird geprüft: 👎 bei Quatsch – die Mehrheit entscheidet.', '20 Punkte, wenn nur du was hast · 10 für eine eigene Antwort · 5, wenn jemand dasselbe hat.'],
    homeTurn: (m, me) => m.status === 'playing' && ((m.state?.phase === 'answer' && !m.state?.done?.[me]) || (m.state?.phase === 'review' && !m.state?.ready?.[me])),
  },
  poker: {
    name: 'Poker', icon: '♠\uFE0E', min: 2, max: 6, grad: 'from-[#1c8a55] to-[#06281a]', sub: 'Texas Hold’em, live oder gegen Bots',
    added: '2026-12-31', modes: { live: true, async: true, bot: true, local: false },
    rules: ['Jeder bekommt zwei verdeckte Karten. In die Mitte kommen nach und nach fünf offene: erst drei (Flop), dann eine (Turn), dann noch eine (River).',
      'Es zählt das beste Blatt aus fünf Karten, egal ob von der Hand oder aus der Mitte. Was mehr wert ist, steht unter „Blätter“ am Tisch.',
      'Vor den Karten zahlen zwei Leute Pflichteinsätze: Small Blind und Big Blind. Der Dealer-Knopf (D) wandert jede Hand weiter.',
      'Nach jeder neuen Karte wird gesetzt: Fold = Karten weg. Check = schieben, kostet nichts. Call = mitgehen. Raise = erhöhen. All-in = alles rein.',
      'Passen alle anderen, gehört dir der Pott, ohne dass du zeigen musst. Bluffen ist also erlaubt.',
      'Sind am Ende noch mehrere dabei, werden die Karten gezeigt und das beste Blatt gewinnt. Bei Gleichstand wird geteilt.',
      'Gehst du mit weniger Chips all-in, spielst du nur um den Teil, den du mitgegangen bist. Der Rest ist ein Nebenpott für die anderen.',
      'Turnier: Wer keine Chips mehr hat, ist raus, der Letzte gewinnt. Cash Game: Chips sind Coins, du kannst jederzeit nachkaufen und aufstehen.'],
    homeTurn: turnOf,
  },
}

export const isNewGame = (g: Pick<GameInfo, 'added'>) => Date.now() - new Date(g.added).getTime() < 14 * 86_400_000
