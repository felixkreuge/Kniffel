import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { errText, supabase } from '../lib/supabase'
import { Friend, Mate, lastOpponents, seenText } from '../lib/friends'
import { Sheet, useToast } from './ui'

const GRAD = ['from-hertha-light to-hertha', 'from-[#ff4d6d] to-[#a4133c]', 'from-[#ffc83d] to-[#c77d00]', 'from-[#39ff88] to-[#0a8f45]', 'from-[#b07cff] to-[#4a1fa0]']
const gradOf = (id: string) => GRAD[parseInt(id.slice(-2), 16) % GRAD.length]

export const OnlineDot = ({ on, className = '' }: { on?: boolean; className?: string }) =>
  <span className={`w-3 h-3 rounded-full border-2 border-night ${on ? 'bg-win' : 'bg-white/30'} ${className}`} aria-hidden />

function Avatar({ id, name, online }: { id: string; name: string; online?: boolean }) {
  return (
    <span className={`relative w-12 h-12 shrink-0 rounded-full bg-gradient-to-br ${gradOf(id)} grid place-items-center font-black text-xl ${online === false ? 'opacity-60' : ''}`}>
      {name.slice(0, 1).toUpperCase()}
      {online !== undefined && <OnlineDot on={online} className="absolute right-0 bottom-0" />}
    </span>
  )
}

/** Leiste auf der Startseite: Freund antippen = herausfordern */
export function FriendsBar({ rows, onOpen, onPick }: { rows: Friend[]; onOpen: () => void; onPick: (f: Mate) => void }) {
  const friends = rows.filter((f) => f.status === 'friend')
  const asks = rows.filter((f) => f.status === 'in')
  const online = friends.filter((f) => f.online).length
  return (
    <div data-testid="friends-bar">
      <button type="button" onClick={onOpen} data-testid="friends-open" className="w-full h-12 px-1 flex items-center gap-2 text-left">
        <span className="font-black text-lg">👥 Kumpels</span>
        {online > 0 && <span className="text-xs font-bold text-win">{online} online</span>}
        <span className="flex-1" />
        {asks.length > 0
          ? <span className="text-xs font-black bg-gold text-night rounded-full px-2 py-0.5" data-testid="friend-asks">{asks.length === 1 ? '1 Anfrage' : `${asks.length} Anfragen`}</span>
          : <span className="text-sm font-bold text-muted">Alle ›</span>}
      </button>
      {friends.length === 0 ? (
        <button type="button" onClick={onOpen} className="w-full glass rounded-2xl p-3 text-left text-sm text-muted">
          <span className="font-bold text-white">+ Kumpel hinzufügen</span><br />Dann siehst du, wer online ist, und forderst mit einem Tipp heraus.
        </button>
      ) : (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
          {friends.map((f) => (
            <motion.button key={f.id} type="button" whileTap={{ scale: 0.92 }} onClick={() => onPick({ id: f.id, name: f.name })} data-testid={`friend-${f.name}`}
              aria-label={`${f.name} herausfordern, ${seenText(f)}`} className="w-[68px] shrink-0 flex flex-col items-center gap-1">
              <Avatar id={f.id} name={f.name} online={f.online} />
              <span className={`text-[11px] font-bold w-full truncate text-center ${f.online ? '' : 'text-muted'}`}>{f.name}</span>
            </motion.button>
          ))}
          <button type="button" onClick={onOpen} aria-label="Kumpel hinzufügen" className="w-[68px] shrink-0 flex flex-col items-center gap-1">
            <span className="w-12 h-12 rounded-full border-2 border-dashed border-white/30 grid place-items-center text-2xl text-muted">+</span>
            <span className="text-[11px] font-bold text-muted">Neu</span>
          </button>
        </div>
      )}
    </div>
  )
}

export function FriendsSheet({ open, me, rows, reload, onClose, onPick }: { open: boolean; me: string; rows: Friend[]; reload: () => Promise<void>; onClose: () => void; onPick: (f: Mate) => void }) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Mate[]>([])
  const [played, setPlayed] = useState<Mate[]>([])
  const [sure, setSure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setQ(''); setSure(null); lastOpponents().then(setPlayed) } }, [open])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('profiles').select('id, display_name').ilike('username', `%${q.trim().toLowerCase()}%`).eq('is_bot', false).neq('id', me).limit(8)
      setFound(((data ?? []) as { id: string; display_name: string }[]).map((p) => ({ id: p.id, name: p.display_name })))
    }, 250)
    return () => clearTimeout(t)
  }, [q, me])

  const add = async (f: Mate) => {
    if (busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('friend_add', { p_user: f.id })
    if (error) toast(errText(error), 'error')
    else toast(data === 'friends' ? `${f.name} ist jetzt dein Kumpel 🤝` : `Anfrage an ${f.name} ist raus`, 'good')
    await reload()
    setBusy(false)
  }
  const remove = async (f: Mate) => {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.rpc('friend_remove', { p_user: f.id })
    if (error) toast(errText(error), 'error')
    setSure(null)
    await reload()
    setBusy(false)
  }

  const by = (s: Friend['status']) => rows.filter((f) => f.status === s)
  const known = new Set(rows.map((f) => f.id))
  const searching = q.trim().length >= 2
  const offers = searching ? found : played.filter((p) => !known.has(p.id)).slice(0, 5)
  const small = 'h-12 px-4 rounded-xl font-black disabled:opacity-40'
  const row = 'flex items-center gap-3 rounded-2xl bg-white/5 p-2 pl-3'

  return (
    <Sheet open={open} onClose={onClose} title="👥 Kumpels">
      <div className="flex flex-col gap-4 pt-1 pb-3" data-testid="friends-sheet">
        {by('in').length > 0 && (
          <div className="flex flex-col gap-2">
            {by('in').map((f) => (
              <div key={f.id} className={`${row} ring-2 ring-gold`} data-testid={`ask-${f.name}`}>
                <div className="flex-1 min-w-0"><div className="font-bold truncate">{f.name}</div><div className="text-xs text-muted">will dein Kumpel sein</div></div>
                <button type="button" disabled={busy} onClick={() => remove(f)} aria-label={`${f.name} ablehnen`} className="w-12 h-12 rounded-xl bg-white/10 font-black">✕</button>
                <button type="button" disabled={busy} onClick={() => add(f)} data-testid={`accept-${f.name}`} className={`${small} btn-primary`}>Annehmen</button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Benutzername suchen…" autoCapitalize="none" data-testid="friend-search"
            className="h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
          {!searching && offers.length > 0 && <div className="text-xs font-bold text-muted px-1">Schon zusammen gezockt</div>}
          {offers.map((f) => (
            <div key={f.id} className={row}>
              <span className="flex-1 min-w-0 truncate font-bold">{f.name}</span>
              {known.has(f.id)
                ? <span className="h-12 px-3 grid place-items-center text-sm text-muted font-bold">{rows.find((r) => r.id === f.id)!.status === 'friend' ? 'Kumpel ✓' : 'angefragt'}</span>
                : <button type="button" disabled={busy} onClick={() => add(f)} data-testid={`add-${f.name}`} className={`${small} bg-cyan/20 border border-cyan/50`}>+ Anfragen</button>}
            </div>
          ))}
          {searching && found.length === 0 && <div className="text-sm text-muted text-center py-2">Niemand gefunden</div>}
        </div>

        {by('friend').length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-bold text-muted px-1">Deine Kumpels</div>
            {by('friend').map((f) => (
              <div key={f.id} className={row} data-testid={`mate-${f.name}`}>
                <Avatar id={f.id} name={f.name} online={f.online} />
                <div className="flex-1 min-w-0"><div className="font-bold truncate">{f.name}</div><div className={`text-xs ${f.online ? 'text-win font-bold' : 'text-muted'}`}>{seenText(f)}</div></div>
                {sure === f.id
                  ? <button type="button" disabled={busy} onClick={() => remove(f)} data-testid={`remove-${f.name}`} className={`${small} bg-loss`}>Entfernen?</button>
                  : <>
                    <button type="button" onClick={() => setSure(f.id)} aria-label={`${f.name} entfernen`} data-testid={`more-${f.name}`} className="w-12 h-12 font-black text-muted">⋯</button>
                    <button type="button" onClick={() => onPick({ id: f.id, name: f.name })} aria-label={`${f.name} herausfordern`} className="w-12 h-12 rounded-xl btn-primary text-xl">⚔️</button>
                  </>}
              </div>
            ))}
          </div>
        )}

        {by('out').length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-bold text-muted px-1">Wartet auf Antwort</div>
            {by('out').map((f) => (
              <div key={f.id} className={row}>
                <span className="flex-1 min-w-0 truncate font-bold">{f.name}</span>
                <button type="button" disabled={busy} onClick={() => remove(f)} className="h-12 px-3 text-sm font-bold text-muted">Zurückziehen</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  )
}
