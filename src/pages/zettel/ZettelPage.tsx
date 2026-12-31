import { useEffect } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { BottomNav, Page, Spinner, TopBar, useToast } from '../../components/ui'
import { kit, totals } from '../../lib/scoring'
import { Zettel, allDone, zettelTitle } from '../../lib/zettel'
import { useSecret } from '../../lib/secret'
import { useZettel } from '../../lib/zettelStore'
import { Setup } from './Setup'
import { Board } from './Board'

/** /zettel = Übersicht, /zettel/neu = anlegen, /zettel/:id = eintragen */
export function ZettelPage() {
  const { id } = useParams<{ id?: string }>()
  const { profile } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const store = useZettel(profile!.id, toast)
  const { list, synced } = store
  const z = list.find((x) => x.id === id)
  const isNew = id === 'neu'
  // Zettel gibt es nicht (mehr), z. B. weil der Kumpel ihn abgeschlossen hat → Startseite, dort wird bestätigt
  useEffect(() => { if (id && !isNew && !z && synced) nav('/', { replace: true }) }, [id, isNew, z, synced, nav])

  if (z) return <Board key={z.id} z={z} store={store} />
  if (id && !isNew) return <div className="h-dvh grid place-items-center"><Spinner /></div>
  if (isNew) return <><Setup back={list.length > 0} onStart={(n) => { store.add(n); nav(`/zettel/${n.id}`, { replace: true }) }} /><BottomNav /></>
  if (!list.length) return synced ? <Navigate to="/zettel/neu" replace /> : <div className="h-dvh grid place-items-center"><Spinner /></div>
  return (
    <>
      <Page>
        <TopBar title="📝 Deine Zettel" />
        <div className="px-4"><ZettelList list={list} me={profile!.id} onPick={(x) => nav(`/zettel/${x.id}`)} onNew={() => nav('/zettel/neu')} /></div>
      </Page>
      <BottomNav />
    </>
  )
}

/** Alle offenen Zettel zum Wechseln */
export function ZettelList({ list, me, current, onPick, onNew }: { list: Zettel[]; me: string; current?: string; onPick: (z: Zettel) => void; onNew?: () => void }) {
  return (
    <div className="flex flex-col gap-2" data-testid="zettel-list">
      {list.map((z) => <ZettelCard key={z.id} z={z} me={me} on={z.id === current} onClick={() => onPick(z)} />)}
      {onNew && <button type="button" onClick={onNew} data-testid="zettel-new" className="h-14 rounded-2xl border border-dashed border-white/30 font-black">+ Neuer Zettel</button>}
    </div>
  )
}

export function ZettelCard({ z, me, on, onClick }: { z: Zettel; me: string; on?: boolean; onClick: () => void }) {
  const cats = kit(z.rules).cats.length
  const secret = useSecret() && !allDone(z) && z.players.length > 1
  const filled = z.players.reduce((n, p) => n + Object.keys(p.scores).length, 0)
  const pct = Math.round((filled / (cats * z.players.length)) * 100)
  return (
    <motion.button type="button" whileTap={{ scale: 0.98 }} onClick={onClick} data-testid="zettel-card" aria-current={on || undefined}
      className={`glass rounded-2xl p-3 text-left ${on ? 'ring-2 ring-cyan' : ''}`}>
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 shrink-0 rounded-xl bg-hertha/40 grid place-items-center text-xl">📝</span>
        <span className="flex-1 min-w-0">
          <span className="block font-bold truncate">{z.rules.variant === 'six' && <span className="text-gold">6er · </span>}{zettelTitle(z, me)}</span>
          <span className="block text-xs text-muted truncate">{z.players.map((p) => `${p.id === me ? 'Du' : p.name}${secret ? '' : ` ${totals(p.scores, p.bonus, z.rules).total}`}`).join(' · ')}</span>
        </span>
        <span className="text-right text-[11px] font-bold text-muted shrink-0">
          <span className="block">{allDone(z) ? 'fertig 🏆' : `${pct} %`}</span>
          {z.shared && <span className="block text-cyan">👥 geteilt</span>}
        </span>
      </div>
      <span className="block mt-2 h-1 rounded-full bg-white/10 overflow-hidden"><span className="block h-full rounded-full bg-hertha-light" style={{ width: `${pct}%` }} /></span>
    </motion.button>
  )
}
