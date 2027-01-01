// Gruppenchat: reine Logik ohne Netz (Reihenfolge, Texte, Zerlegung), geprüft in chatText.test.ts
import { GAMES, type GameKind } from '../pages/match/types'

export interface ChatMember { id: string; name: string; online: boolean; read: number }
export interface CardPlayer { id: string; name: string }
export interface ChatCard { src: 'game' | 'match'; id: string; game: string; multi?: boolean; mode: string; status: 'waiting' | 'playing' | 'finished' | 'aborted' | 'gone'; code: string | null; max: number; host: string; stake: number; players: CardPlayer[]; winners: string[] }
export interface ResultRow { id?: string; name: string; score: number | null; win: boolean; out: boolean; place?: number | null; loser?: boolean }
export interface ChatMsg {
  id: number; chat_id: string; user_id: string; name: string
  kind: 'text' | 'photo' | 'game' | 'result' | 'sys'
  body: string | null; reply_to: number | null
  data: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  reactions: Record<string, string[]>; mentions: string[]; gone: boolean; nonce: string | null; created_at: string
  /** nur auf diesem Handy: noch unterwegs oder nicht durchgekommen */
  state?: 'send' | 'fail'
}
export interface Chat { id: string; name: string | null; owner: string | null; kicked: string[]; members: ChatMember[]; last: ChatMsg | null; unread: number; pings: number }

/** Neue und geänderte Nachrichten einsortieren. Unterwegs befindliche (gleiche nonce) werden durch die echten ersetzt und stehen sonst am Ende */
export function mergeMsgs(rows: ChatMsg[], add: ChatMsg[]): ChatMsg[] {
  const real = new Map<number, ChatMsg>(), wait = new Map<string, ChatMsg>()
  for (const m of [...rows, ...add]) if (m.state) wait.set(m.nonce!, m); else real.set(m.id, m)
  for (const m of real.values()) if (m.nonce) wait.delete(m.nonce)
  return [...[...real.values()].sort((a, b) => a.id - b.id), ...[...wait.values()].sort((a, b) => a.id - b.id)]
}

export const listText = (xs: string[]) => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} und ${xs[xs.length - 1]}`)
export function chatTitle(c: Pick<Chat, 'name' | 'members'>, me: string): string {
  if (c.name) return c.name
  const o = c.members.filter((m) => m.id !== me).map((m) => m.name)
  return o.length === 0 ? 'Nur du' : o.length > 4 ? `${o.slice(0, 3).join(', ')} +${o.length - 3}` : listText(o)
}

/** Name und Symbol vom Spiel auf Karten */
export function gameLabel(d: { game?: string; multi?: boolean }): { name: string; icon: string; grad: string } {
  if (d.game === 'kniffel6') return { name: '6er-Kniffel', icon: '🎲', grad: 'from-[#ffb020] to-[#8a4b00]' }
  const g = GAMES[d.game as GameKind]
  if (!g) return { name: 'Kniffel', icon: '🎲', grad: 'from-[#2b8cff] to-[#005ca9]' }
  return { name: d.game === 'ships' && d.multi ? 'Seeschlacht' : g.name, icon: g.icon, grad: g.grad }
}

export function sysText(m: ChatMsg, me: string): string {
  const mine = m.user_id === me, who = mine ? 'Du hast' : `${m.name} hat`
  const names = listText(((m.data.names ?? []) as string[]).map((n, i) => (m.data.ids?.[i] === me ? 'dich' : n)))
  switch (m.data.t) {
    case 'start': return `${who} den Chat gestartet`
    case 'add': return `${who} ${names} dazugeholt`
    case 'kick': return `${who} ${names} rausgeworfen`
    case 'leave': return mine ? 'Du bist gegangen' : `${m.name} ist gegangen`
    case 'name': return m.data.name ? `${who} den Chat „${m.data.name}“ genannt` : `${who} den Namen entfernt`
    default: return ''
  }
}
/** Kurzfassung für Startseite, Einblendung und Antworten */
export function preview(m: Pick<ChatMsg, 'kind' | 'body' | 'data' | 'gone'>): string {
  if (m.gone) return 'Nachricht gelöscht'
  if (m.kind === 'photo') return m.body ? `📷 ${m.body}` : '📷 Foto'
  if (m.kind === 'game') return `${gameLabel(m.data).icon} Wer macht mit? ${gameLabel(m.data).name}`
  if (m.kind === 'result') {
    const w = ((m.data.list ?? []) as ResultRow[]).filter((r) => r.win).map((r) => r.name)
    return `🏆 ${gameLabel(m.data).name}${w.length ? `: ${listText(w)}` : ''}`
  }
  return m.body ?? ''
}
export const lastLine = (m: ChatMsg, me: string) => (m.kind === 'sys' ? sysText(m, me) : `${m.user_id === me ? 'Du' : m.name}: ${preview(m)}`)

export interface Part { t: 'text' | 'link' | 'at'; v: string }
/** Links und @Namen im Text finden. Längere Namen zuerst, sonst wäre „@Timo“ ein „@Tim“ mit o */
export function splitText(text: string, names: string[]): Part[] {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const at = [...names].sort((a, b) => b.length - a.length).map(esc).concat('alle').join('|')
  const re = new RegExp(`(https?://[^\\s<>"]+[^\\s<>".,;:!?)])|(@(?:${at})(?![\\p{L}\\p{N}]))`, 'giu')
  const out: Part[] = []
  let i = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > i) out.push({ t: 'text', v: text.slice(i, m.index) })
    out.push({ t: m[1] ? 'link' : 'at', v: m[0] }); i = m.index! + m[0].length
  }
  if (i < text.length) out.push({ t: 'text', v: text.slice(i) })
  return out
}
/** Wird gerade ein @Name getippt? Liefert den Anfang, sonst null */
export function atQuery(text: string, caret: number): string | null {
  const m = /(?:^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(text.slice(0, caret))
  return m ? m[1].toLowerCase() : null
}
/** Bis zu drei Emojis allein werden groß gezeigt */
export const isBigEmoji = (t: string) => /^(?:\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\uFE0F]*(?:\u200D\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\uFE0F]*)*\s*){1,3}$/u.test(t)

/** In einer Partie bleibt es ruhig: keine Einblendung, nur der Zähler */
export const quietPath = (p: string) => /^\/(game|match|play|local|join|zettel|login)(\/|$)/.test(p) || (/^\/casino\/./.test(p) && p !== '/casino/poker')
