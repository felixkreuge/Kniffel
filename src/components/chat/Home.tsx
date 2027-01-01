// Gruppenchats auf der Startseite (bei den Kumpels), Einblendung neuer Nachrichten, neuen Chat starten
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { Chat, ChatMsg, chatTitle, lastLine, preview, quietPath, sysText } from '../../lib/chatText'
import { loadChats, onBanner, startChats, useChats } from '../../lib/chats'
import { Friend, seenText } from '../../lib/friends'
import { fx } from '../../lib/fx'
import { errText, supabase } from '../../lib/supabase'
import { OnlineDot } from '../Friends'
import { Sheet, useToast } from '../ui'
import { Face, Faces } from './parts'

const clock = (at: string) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

export function ChatCards({ friends }: { friends: Friend[] }) {
  const { profile } = useAuth(), me = profile!.id
  const chats = useChats(), nav = useNavigate()
  const [start, setStart] = useState(false)
  const online = friends.filter((f) => f.online)
  if (!friends.length && !chats?.length) return null
  return (
    <div className="flex flex-col gap-2 mt-3" data-testid="chats">
      {(chats ?? []).map((c) => {
        const on = c.members.filter((m) => m.online && m.id !== me).length
        return (
          <motion.button key={c.id} layout="position" type="button" whileTap={{ scale: 0.98 }} onClick={() => nav(`/chat/${c.id}`)} data-testid="chat-card"
            className={`glass rounded-2xl min-h-16 px-3 py-2.5 flex items-center gap-3 text-left ${c.unread ? 'ring-2 ring-cyan' : ''}`}>
            <Faces members={c.members} me={me} />
            <span className="flex-1 min-w-0">
              <span className="flex items-baseline gap-2"><span className="font-black truncate">{chatTitle(c, me)}</span>{on > 0 && <span className="shrink-0 text-xs font-bold text-win">{on} online</span>}</span>
              {c.last && <span className={`block text-sm truncate ${c.unread ? 'font-bold' : 'text-muted'}`}>{lastLine(c.last, me)}</span>}
            </span>
            <span className="shrink-0 flex flex-col items-end gap-1">
              {c.last && <span className="text-xs text-muted">{clock(c.last.created_at)}</span>}
              {c.unread > 0 && <span className="flex gap-1">{c.pings > 0 && <span className="w-6 h-6 rounded-full bg-gold text-night text-xs font-black grid place-items-center" aria-label="Du bist gemeint">@</span>}
                <span data-testid="chat-unread" className="min-w-6 h-6 px-1.5 rounded-full bg-loss text-xs font-black grid place-items-center">{c.unread > 99 ? '99+' : c.unread}</span></span>}
            </span>
          </motion.button>
        )
      })}
      {friends.length > 0 && (
        <button type="button" onClick={() => setStart(true)} data-testid="chat-new" className="min-h-14 rounded-2xl border-2 border-dashed border-white/25 px-4 flex items-center gap-3 text-left">
          <span className="text-2xl" aria-hidden>💬</span>
          <span className="flex-1"><span className="block font-black">Gruppenchat starten</span><span className="block text-xs text-muted">{online.length === 0 ? 'Mit deinen Kumpels quatschen' : online.length === 1 ? `${online[0].name} ist gerade online` : `${online.length} Kumpels sind gerade online`}</span></span>
          <span className="text-2xl font-black text-muted">+</span>
        </button>
      )}
      <StartSheet open={start} friends={friends} onClose={() => setStart(false)} />
    </div>
  )
}

/** Auswahl von Kumpels: online zuerst */
export function MatePicker({ friends, picked, onToggle }: { friends: Friend[]; picked: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      {[...friends].sort((a, b) => Number(b.online) - Number(a.online)).map((f) => {
        const on = picked.includes(f.id)
        return (
          <button key={f.id} type="button" onClick={() => onToggle(f.id)} aria-pressed={on} data-testid={`chat-pick-${f.name}`} className={`min-h-14 flex items-center gap-3 rounded-2xl px-3 text-left ${on ? 'bg-cyan/20 ring-1 ring-cyan' : 'bg-white/5'}`}>
            <span className="relative"><Face id={f.id} name={f.name} className="w-10 h-10" /><OnlineDot on={f.online} className="absolute right-0 bottom-0" /></span>
            <span className="flex-1 min-w-0"><span className="block font-bold truncate">{f.name}</span><span className={`block text-xs ${f.online ? 'text-win font-bold' : 'text-muted'}`}>{seenText(f)}</span></span>
            <span className={`w-7 h-7 rounded-full grid place-items-center font-black text-sm ${on ? 'bg-cyan text-night' : 'border-2 border-white/25'}`}>{on ? '✓' : ''}</span>
          </button>
        )
      })}
    </div>
  )
}

function StartSheet({ open, friends, onClose }: { open: boolean; friends: Friend[]; onClose: () => void }) {
  const nav = useNavigate(), toast = useToast()
  const [picked, setPicked] = useState<string[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  // Wer online ist, ist schon angehakt. Nur beim Öffnen, danach gilt die Auswahl
  useEffect(() => { if (open) { setPicked(friends.filter((f) => f.online).map((f) => f.id).slice(0, 29)); setName('') } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const names = friends.filter((f) => picked.includes(f.id)).map((f) => f.name)
  const go = async () => {
    if (busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('chat_start', { p_users: picked, p_name: name.trim() || null })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    fx.score(); loadChats(); onClose(); nav(`/chat/${data}`)
  }
  return (
    <Sheet open={open} onClose={onClose} title="💬 Gruppenchat starten">
      <div className="flex flex-col gap-3" data-testid="chat-start">
        <MatePicker friends={friends} picked={picked} onToggle={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} />
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Name für die Runde (wenn du willst)" data-testid="chat-name" className="h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
        <p className="text-sm text-muted leading-snug">Der Chat bleibt, solange jemand von euch online ist, und noch eine Stunde danach. Dann ist alles weg.</p>
        <div className="sticky bottom-0 -mx-4 px-4 pt-2 pb-2 bg-[#04193a]">
          <button type="button" disabled={busy || !picked.length} onClick={go} data-testid="chat-go" className="w-full min-h-14 rounded-2xl btn-primary font-black text-lg disabled:opacity-40">{names.length === 0 ? 'Kumpels auswählen' : names.length < 3 ? `Starten mit ${names.join(' und ')}` : `Starten mit ${names.length} Kumpels`}</button>
        </div>
      </div>
    </Sheet>
  )
}

/** Läuft überall mit: hält die Chats aktuell und blendet neue Nachrichten oben kurz ein. In einer Partie bleibt es ruhig */
export function ChatWatcher() {
  const { session, profile } = useAuth(), uid = profile ? session?.user.id : undefined
  const nav = useNavigate(), path = useLocation().pathname
  const now = useRef(path); now.current = path
  const [show, setShow] = useState<{ c: Chat; m: ChatMsg } | null>(null)
  useEffect(() => (uid ? startChats(uid) : undefined), [uid])
  useEffect(() => onBanner((c, m) => { if (quietPath(now.current) || document.visibilityState !== 'visible') return; fx.pop(); setShow({ c, m }) }), [])
  useEffect(() => { if (!show) return; const t = setTimeout(() => setShow(null), 4500); return () => clearTimeout(t) }, [show])
  useEffect(() => { setShow(null) }, [path])
  if (!uid) return null
  return (
    <div className="fixed top-0 inset-x-0 z-[58] pt-safe px-3 pointer-events-none flex justify-center">
      <AnimatePresence mode="popLayout">
        {show && (
          <motion.button key={show.m.id} type="button" initial={{ y: -90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -90, opacity: 0 }} transition={{ type: 'spring', damping: 24, stiffness: 320 }}
            drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.8, bottom: 0.1 }} onDragEnd={(_, i) => { if (i.offset.y < -20) setShow(null) }}
            onTap={(_, i) => { void i; nav(`/chat/${show.c.id}`) }} data-testid="chat-banner"
            className="pointer-events-auto touch-none w-full max-w-sm rounded-2xl bg-[#062a55] border border-white/20 shadow-2xl p-3 flex items-center gap-3 text-left">
            <Face id={show.m.user_id} name={show.m.name} className="w-11 h-11 text-lg" />
            <span className="flex-1 min-w-0">
              <span className="block text-sm truncate"><b>{show.m.name}</b> <span className="text-muted">· {chatTitle(show.c, uid)}</span></span>
              <span className="block font-semibold truncate">{show.m.kind === 'sys' ? sysText(show.m, uid) : preview(show.m)}</span>
            </span>
            {show.m.mentions.includes(uid) && <span className="w-7 h-7 rounded-full bg-gold text-night font-black grid place-items-center">@</span>}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  )
}
