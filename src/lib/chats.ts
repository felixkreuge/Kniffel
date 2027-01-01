// Gruppenchats: ein Speicher für Startseite, Zähler, Einblendung und Chat-Seite. Neues kommt über den Live-Kanal (live.ts)
import { useSyncExternalStore } from 'react'
import { onLive, soon } from './live'
import { rpcT, supabase } from './supabase'
import { Chat, ChatMsg, mergeMsgs } from './chatText'
import type { ChatPhoto } from './photo'

export const PAGE = 40
interface Store { list: Chat[] | null; msgs: Record<string, { rows: ChatMsg[]; more: boolean }> }
let st: Store = { list: null, msgs: {} }
let me = ''
/** Chat, der gerade auf dem Bildschirm ist */
let open: string | null = null
const subs = new Set<() => void>()
const put = (n: Partial<Store>) => { st = { ...st, ...n }; subs.forEach((f) => f()) }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useChats = () => useSyncExternalStore(subscribe, () => st.list)
export const useMsgs = (id: string) => useSyncExternalStore(subscribe, () => st.msgs[id])
export const useUnread = () => useSyncExternalStore(subscribe, () => (st.list ?? []).reduce((a, c) => a + c.unread, 0))
const patch = (id: string, f: (c: Chat) => Partial<Chat>) => { if (st.list?.some((c) => c.id === id)) put({ list: st.list.map((c) => (c.id === id ? { ...c, ...f(c) } : c)) }) }
const order = (l: Chat[]) => [...l].sort((a, b) => (b.last?.id ?? 0) - (a.last?.id ?? 0))
const visible = () => document.visibilityState === 'visible'

let listNr = 0, loading = 0
export async function loadChats() {
  const nr = ++listNr, who = me
  loading++
  const { data } = await supabase.rpc('chat_list')
  loading--
  if (!data || nr !== listNr || who !== me) return
  const list = data as Chat[]
  put({ list: list.map((c) => (c.id === open && visible() ? { ...c, unread: 0, pings: 0 } : c)) })
}
const reload = soon(() => { loadChats() }, 120)

const merge = (id: string, add: ChatMsg[], more?: boolean) => {
  const old = st.msgs[id]
  // Eigenes Foto: das Bild liegt schon hier, nicht nochmal laden
  for (const m of add) if (m.kind === 'photo' && m.nonce && !m.state && !photos.has(m.id)) { const w = old?.rows.find((x) => x.state && x.nonce === m.nonce); if (w && photos.has(w.id)) photos.set(m.id, photos.get(w.id)!) }
  put({ msgs: { ...st.msgs, [id]: { rows: mergeMsgs(old?.rows ?? [], add), more: more ?? old?.more ?? false } } })
}
/** Neueste Nachrichten holen. Klafft zum Gemerkten eine Lücke (lange weg gewesen), fängt die Liste neu an */
export async function loadMsgs(id: string) {
  const { data, error } = await supabase.from('chat_messages').select('*').eq('chat_id', id).order('id', { ascending: false }).limit(PAGE)
  if (error || !data) return false
  const rows = data as ChatMsg[], low = rows[rows.length - 1]?.id ?? 0, old = st.msgs[id]?.rows ?? []
  const gap = old.length > 0 && rows.length === PAGE && !old.some((m) => !m.state && m.id >= low)
  if (gap) put({ msgs: { ...st.msgs, [id]: { rows: old.filter((m) => m.state), more: true } } })
  merge(id, rows, gap || !old.some((m) => !m.state) ? rows.length === PAGE : undefined)
  return true
}
export async function loadOlder(id: string) {
  const first = st.msgs[id]?.rows[0]
  if (!first || first.state) return
  const { data } = await supabase.from('chat_messages').select('*').eq('chat_id', id).lt('id', first.id).order('id', { ascending: false }).limit(PAGE)
  if (data) merge(id, data as ChatMsg[], data.length === PAGE)
}

// ── Gelesen ──
let readTimer: ReturnType<typeof setTimeout> | undefined
const sent = new Map<string, number>()
function markRead(id: string) {
  const c = st.list?.find((x) => x.id === id)
  if (c?.unread || c?.pings) patch(id, () => ({ unread: 0, pings: 0 }))
  clearTimeout(readTimer)
  readTimer = setTimeout(() => {
    const top = Math.max(0, ...(st.msgs[id]?.rows ?? []).filter((m) => !m.state).map((m) => m.id))
    if (open !== id || !visible() || !top || (sent.get(id) ?? 0) >= top) return
    sent.set(id, top)
    supabase.rpc('chat_read', { p_chat: id, p_id: top }).then(({ error }) => { if (error) sent.delete(id) })
  }, 500)
}
/** Chat-Seite ist offen */
export function showChat(id: string) {
  open = id
  loadMsgs(id).then(() => markRead(id))
  const vis = () => { if (visible()) loadMsgs(id).then(() => markRead(id)) }
  document.addEventListener('visibilitychange', vis)
  return () => { document.removeEventListener('visibilitychange', vis); if (open === id) open = null }
}

// ── Senden: steht sofort da, das Ergebnis vom Server ersetzt es ──
let waitNr = 1e15
const jobs = new Map<string, () => Promise<{ data: unknown; error: { message: string; network?: boolean } | null }>>()
async function push(m: ChatMsg) {
  merge(m.chat_id, [{ ...m, state: 'send' }])
  const { data, error } = await jobs.get(m.nonce!)!()
  if (error) { merge(m.chat_id, [{ ...m, state: 'fail' }]); return error.network ? null : error.message } // Funkloch: steht schon an der Nachricht
  const real = data as ChatMsg
  jobs.delete(m.nonce!)
  merge(m.chat_id, [real]); patch(m.chat_id, (c) => ((c.last?.id ?? 0) < real.id ? { last: real } : {}))
  return null
}
const draft = (chat: string, kind: 'text' | 'photo', body: string | null, re?: ChatMsg): ChatMsg => ({
  id: waitNr++, chat_id: chat, user_id: me, name: '', kind, body, reply_to: re?.id ?? null, reactions: {}, mentions: [], gone: false, nonce: crypto.randomUUID(), created_at: new Date().toISOString(),
  data: re ? { re: { user: re.user_id, name: re.name, kind: re.kind, text: re.body } } : {},
})
/** Liefert den Fehlertext oder null */
export function sendText(chat: string, text: string, re?: ChatMsg) {
  const m = draft(chat, 'text', text, re)
  jobs.set(m.nonce!, () => rpcT('chat_send', { p_chat: chat, p_text: text, p_reply: re?.id ?? null, p_nonce: m.nonce }))
  return push(m)
}
export function sendPhoto(chat: string, p: ChatPhoto, text: string, re?: ChatMsg) {
  const m = draft(chat, 'photo', text || null, re)
  m.data = { ...m.data, w: p.w, h: p.h, thumb: p.thumb }
  photos.set(m.id, p.img)
  jobs.set(m.nonce!, () => rpcT('chat_photo', { p_chat: chat, p_img: p.img, p_thumb: p.thumb, p_w: p.w, p_h: p.h, p_text: text || null, p_reply: re?.id ?? null, p_nonce: m.nonce }, 45_000))
  return push(m)
}
export const retry = (m: ChatMsg) => push(m)
export function dropFailed(m: ChatMsg) {
  jobs.delete(m.nonce!)
  const old = st.msgs[m.chat_id]
  if (old) put({ msgs: { ...st.msgs, [m.chat_id]: { ...old, rows: old.rows.filter((x) => x.nonce !== m.nonce || !x.state) } } })
}

// ── Fotos: erst laden, wenn sie zu sehen sind, dann merken ──
const photos = new Map<number, string | null>()
export async function photo(id: number): Promise<string | null> {
  const p = photos.get(id)
  if (p) return p
  const { data, error } = await supabase.from('chat_photos').select('img').eq('msg_id', id).maybeSingle()
  if (error) throw error
  const img = (data as { img: string } | null)?.img ?? null
  if (img?.startsWith('data:image/jpeg;base64,')) { photos.set(id, img); if (photos.size > 60) photos.delete(photos.keys().next().value!); return img }
  return null
}
export const photoNow = (id: number) => photos.get(id) ?? null

// ── Live ──
type Banner = (c: Chat, m: ChatMsg) => void
let banner: Banner | null = null
export const onBanner = (f: Banner) => { banner = f; return () => { if (banner === f) banner = null } }

async function gotMsg(m: ChatMsg, op: string) {
  if (st.msgs[m.chat_id]) merge(m.chat_id, [m])
  if (op === 'UPDATE') { patch(m.chat_id, (c) => (c.last?.id === m.id ? { last: m } : {})); if (m.gone) reload(); return }
  const here = open === m.chat_id && visible(), mine = m.user_id === me
  if (!st.list?.some((c) => c.id === m.chat_id)) await loadChats() // gerade reingeholt
  else {
    const c = st.list.find((x) => x.id === m.chat_id)!
    if ((c.last?.id ?? 0) < m.id) {
      const count = !mine && !here && m.kind !== 'sys'
      patch(m.chat_id, (x) => ({ last: m, unread: x.unread + (count ? 1 : 0), pings: x.pings + (count && m.mentions.includes(me) ? 1 : 0) }))
      put({ list: order(st.list!) })
    }
    if (m.kind === 'sys' || loading) reload() // läuft gerade eine Abfrage, kennt sie diese Nachricht evtl. noch nicht
  }
  if (here) markRead(m.chat_id)
  const forMe = m.kind !== 'sys' || (['start', 'add'].includes(m.data.t) && (m.data.ids ?? []).includes(me))
  const c = st.list?.find((x) => x.id === m.chat_id)
  if (c && !mine && !here && forMe) banner?.(c, m)
}

/** Nach dem Einloggen starten, liefert das Aufräumen */
export function startChats(uid: string) {
  me = uid; put({ list: null, msgs: {} })
  loadChats()
  const fresh = () => { if (visible()) loadChats() }
  const t = setInterval(fresh, 60_000)
  document.addEventListener('visibilitychange', fresh)
  const off = onLive((e) => {
    if (!e) { loadChats(); if (open) { const id = open; loadMsgs(id).then(() => markRead(id)) } return }
    if (e.table === 'chat_messages') gotMsg(e.row as unknown as ChatMsg, e.op)
    else if (e.table === 'chats') { const id = e.row.id as string; const { [id]: _, ...msgs } = st.msgs; listNr++; put({ list: st.list?.filter((c) => c.id !== id) ?? null, msgs }); reload() }
    else if (e.table === 'chat_members') {
      const r = e.row as { chat_id: string; user_id: string; read_id: number }
      patch(r.chat_id, (c) => ({ members: c.members.map((x) => (x.id === r.user_id ? { ...x, read: Math.max(x.read, r.read_id) } : x)), ...(r.user_id === me && (c.last?.id ?? 0) <= r.read_id ? { unread: 0, pings: 0 } : {}) }))
    }
  })
  return () => { me = ''; clearInterval(t); document.removeEventListener('visibilitychange', fresh); off(); photos.clear(); sent.clear(); jobs.clear(); put({ list: null, msgs: {} }) }
}
