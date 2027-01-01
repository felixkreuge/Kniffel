import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { fx } from '../lib/fx'
import { useAuth } from '../lib/auth'

export const EMOJIS = ['🔥', '😂', '😤', '🍀', '👏', '💀', '🥶', '🐻']
export const PHRASES = ['Na warte! 😤', 'Glück gehabt 🍀', 'Ha Ho He! 💙', 'GG 🤝', 'Mach hinne ⏳', 'Stark 🔥', 'Das war knapp 😅', 'Revanche? 🔁']

/** Fertige Nachrichten zum Antippen, die eigene aus dem Profil steht immer vorne */
export function PhraseRow({ onSend, phrases = PHRASES }: { onSend: (t: string) => void; phrases?: string[] }) {
  const own = useAuth().profile?.phrase
  return (
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar mt-2 -mx-4 px-4">
      {own && <button type="button" onClick={() => onSend(own)} data-testid="own-phrase" className="shrink-0 max-w-[80%] truncate text-xs font-bold bg-gold/15 text-gold border border-gold/50 rounded-full px-3 py-2">{own}</button>}
      {phrases.filter((p) => p !== own).map((p) => <button key={p} type="button" onClick={() => onSend(p)} className="shrink-0 text-xs font-bold bg-white/10 rounded-full px-3 py-2">{p}</button>)}
    </div>
  )
}

/** Flüchtiger Chat + Emojis über einen Realtime-Kanal (nichts wird gespeichert) */
export function useFlashChat(ch: RealtimeChannel | null, myName: string) {
  const [chats, setChats] = useState<{ id: number; name: string; text: string; mine: boolean }[]>([])
  const [flying, setFlying] = useState<{ id: number; e: string; mine: boolean }[]>([])
  const bound = useRef<RealtimeChannel | null>(null)

  const showChat = useCallback((name: string, text: string, mine: boolean) => {
    const t = text.trim().slice(0, 80)
    if (!t) return
    const cid = Date.now() + Math.random()
    setChats((c) => [...c.slice(-3), { id: cid, name, text: t, mine }])
    if (!mine) fx.hold()
    setTimeout(() => setChats((c) => c.filter((x) => x.id !== cid)), 5000)
  }, [])
  const flyEmoji = useCallback((e: string, mine: boolean) => {
    const fid = Date.now() + Math.random()
    setFlying((f) => [...f, { id: fid, e, mine }])
    setTimeout(() => setFlying((f) => f.filter((x) => x.id !== fid)), 2200)
  }, [])

  // Kanal-Listener einmal pro Kanal registrieren (vor subscribe aufrufen!)
  const bind = useCallback((c: RealtimeChannel) => {
    if (bound.current === c) return c
    bound.current = c
    return c
      .on('broadcast', { event: 'chat' }, ({ payload }) => showChat(String(payload.name ?? '?'), String(payload.text ?? ''), false))
      .on('broadcast', { event: 'emoji' }, ({ payload }) => flyEmoji(String(payload.e), false))
  }, [showChat, flyEmoji])

  const sendChat = (text: string) => {
    const t = text.trim().slice(0, 80)
    if (!t || !ch) return
    ch.send({ type: 'broadcast', event: 'chat', payload: { name: myName, text: t } })
    showChat('Du', t, true)
  }
  const sendEmoji = (e: string) => {
    ch?.send({ type: 'broadcast', event: 'emoji', payload: { e } })
    flyEmoji(e, true)
  }

  const layer = (
    <>
      <div className="fixed inset-x-0 z-[45] pointer-events-none flex flex-col gap-1.5 px-3 max-w-md mx-auto" style={{ top: 'calc(var(--safe-top) + 58px)' }} data-testid="chat-bubbles">
        <AnimatePresence>
          {chats.map((c) => (
            <motion.div key={c.id} layout initial={{ opacity: 0, y: -10, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className={`max-w-[80%] rounded-2xl px-3 py-2 shadow-xl text-sm font-semibold ${c.mine ? 'self-end bg-hertha-light text-white rounded-br-md' : 'self-start bg-white text-navy rounded-bl-md'}`}>
              {!c.mine && <div className="text-[10px] font-black text-hertha">{c.name}</div>}
              {c.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <div className="fixed inset-0 pointer-events-none z-40 overflow-hidden">
        <AnimatePresence>
          {flying.map((f) => (
            <motion.div key={f.id} initial={{ y: '70dvh', x: f.mine ? '70vw' : '15vw', opacity: 0, scale: 0.5 }}
              animate={{ y: '20dvh', opacity: [0, 1, 1, 0], scale: [0.5, 2.2, 2, 1.6] }} transition={{ duration: 2, ease: 'easeOut' }} className="absolute text-5xl">
              {f.e}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </>
  )
  return { bind, sendChat, sendEmoji, layer }
}

export function ChatPanel({ onSend, onEmoji }: { onSend: (t: string) => void; onEmoji: (e: string) => void }) {
  const [msg, setMsg] = useState('')
  useEffect(() => () => setMsg(''), [])
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); if (msg.trim()) { onSend(msg); setMsg('') } }} className="mb-3">
        <div className="flex gap-2">
          <input value={msg} onChange={(e) => setMsg(e.target.value.slice(0, 80))} placeholder="Nachricht…" maxLength={80} data-testid="chat-input"
            className="flex-1 min-w-0 h-12 rounded-2xl glass px-4 font-semibold outline-none focus:ring-2 ring-cyan" />
          <button disabled={!msg.trim()} data-testid="chat-send" className="h-12 px-4 rounded-2xl btn-primary font-black disabled:opacity-40">Senden</button>
        </div>
        <PhraseRow onSend={onSend} />
      </form>
      <div className="grid grid-cols-4 gap-2 mb-3">
        {EMOJIS.map((e) => <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => onEmoji(e)} className="glass rounded-2xl h-14 text-3xl">{e}</motion.button>)}
      </div>
    </div>
  )
}
