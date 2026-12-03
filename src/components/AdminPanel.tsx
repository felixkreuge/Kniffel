import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { errText, supabase } from '../lib/supabase'
import { useToast } from './ui'
import { CoinIcon } from './Coins'
import { useAuth } from '../lib/auth'
import { fmt } from '../lib/levels'
import { fx } from '../lib/fx'

interface P { id: string; username: string; name: string; coins: number; level: number; admin: boolean }

export function AdminPanel() {
  const { profile, patchLocal } = useAuth()
  const toast = useToast()
  const [players, setPlayers] = useState<P[]>([])
  const [custom, setCustom] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = () => supabase.rpc('admin_players').then(({ data, error }) => {
    if (error) toast(errText(error), 'error'); else setPlayers(data as P[])
  })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const grant = async (p: P, amount: number) => {
    if (!amount || busy) return
    setBusy(p.id)
    const { data, error } = await supabase.rpc('admin_grant', { p_user: p.id, p_amount: amount })
    setBusy(null)
    if (error) { toast(errText(error), 'error'); return }
    setPlayers((ps) => ps.map((x) => (x.id === p.id ? { ...x, coins: data.coins } : x)))
    if (p.id === profile!.id) patchLocal({ coins: data.coins })
    setCustom((c) => ({ ...c, [p.id]: '' }))
    fx.score()
    toast(`${amount > 0 ? '+' : ''}${fmt(amount)} Coins für ${p.name}`, 'good')
  }

  return (
    <section className="glass rounded-3xl p-4 border border-gold/40" data-testid="admin">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-xl">👑</span>
        <span className="font-black text-lg">Admin · Coins nachtanken</span>
      </div>
      <p className="text-xs text-muted mb-3">Nur für dich sichtbar. Minus-Beträge ziehen Coins ab (nie unter 0).</p>
      <div className="flex flex-col gap-3">
        {players.map((p) => (
          <div key={p.id} className="rounded-2xl bg-white/5 p-3" data-testid={`admin-${p.username}`}>
            <div className="flex items-center gap-2 mb-2">
              <span className="w-8 h-8 rounded-full bg-gradient-to-br from-hertha-light to-hertha grid place-items-center font-black text-sm">{p.name[0]?.toUpperCase()}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{p.name}{p.admin && ' 👑'}</span>
                <span className="block text-[11px] text-muted">Level {p.level}</span>
              </span>
              <span className="flex items-center gap-1 font-mono font-black"><CoinIcon size={16} /><span data-testid="admin-coins">{fmt(p.coins)}</span></span>
            </div>
            <div className="flex gap-1.5">
              {[500, 2000, 10000].map((a) => (
                <motion.button key={a} whileTap={{ scale: 0.92 }} disabled={busy === p.id} onClick={() => grant(p, a)}
                  className="flex-1 h-10 rounded-xl bg-gold/90 text-night font-black text-sm disabled:opacity-40">
                  +{a >= 1000 ? `${a / 1000}k` : a}
                </motion.button>
              ))}
              <input
                inputMode="numeric"
                value={custom[p.id] ?? ''}
                onChange={(e) => setCustom((c) => ({ ...c, [p.id]: e.target.value.replace(/[^0-9-]/g, '') }))}
                placeholder="±"
                aria-label={`Betrag für ${p.name}`}
                className="w-16 h-10 rounded-xl bg-white/10 text-center font-mono font-bold outline-none focus:ring-2 ring-cyan"
              />
              <button disabled={busy === p.id || !Number(custom[p.id])} onClick={() => grant(p, Number(custom[p.id]))}
                className="h-10 px-3 rounded-xl btn-primary font-black text-sm disabled:opacity-40">OK</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

interface AdminMatch { id: string; game: string; status: string; mode: string; vsBot: boolean; pot: number; updated: string; players: string[] }

export function AdminSaal() {
  const toast = useToast()
  const [games, setGames] = useState<{ id: string; name: string; icon: string; enabled: boolean }[]>([])
  const [list, setList] = useState<AdminMatch[]>([])
  const load = async () => {
    const [{ data: g }, { data: l, error }] = await Promise.all([
      supabase.from('match_games').select('id, name, icon, enabled').order('added_at'),
      supabase.rpc('match_admin_list'),
    ])
    if (error) { toast(errText(error), 'error'); return }
    setGames((g as typeof games) ?? []); setList((l as AdminMatch[]) ?? [])
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = async (id: string, on: boolean) => {
    if (!on && !confirm('Spiel abschalten? Laufende Partien werden abgebrochen, Einsätze gehen zurück.')) return
    const { error } = await supabase.rpc('match_game_enable', { p_game: id, p_on: on })
    if (error) toast(errText(error), 'error'); else { toast(on ? 'Spiel wieder an ✅' : 'Spiel abgeschaltet ⛔', 'good'); load() }
  }
  const abort = async (id: string) => {
    if (!confirm('Partie abbrechen? Einsätze gehen zurück.')) return
    const { error } = await supabase.rpc('match_admin_abort', { p_id: id })
    if (error) toast(errText(error), 'error'); else { toast('Partie abgebrochen', 'good'); load() }
  }
  return (
    <section className="glass rounded-3xl p-4 border border-gold/40" data-testid="admin-saal">
      <div className="flex items-center gap-2 mb-3"><span className="text-xl">🎮</span><span className="font-black text-lg">Admin · Spielesaal</span></div>
      <div className="flex flex-col gap-1.5 mb-4">
        {games.map((g) => (
          <div key={g.id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2">
            <span className="text-lg">{g.icon}</span><span className="flex-1 font-bold text-sm">{g.name}</span>
            <button onClick={() => toggle(g.id, !g.enabled)} data-testid={`admin-game-${g.id}`}
              className={`h-9 px-3 rounded-xl text-xs font-black ${g.enabled ? 'bg-win/20 text-win' : 'bg-loss/20 text-loss'}`}>{g.enabled ? 'AN' : 'AUS'}</button>
          </div>
        ))}
      </div>
      <div className="text-xs font-black text-muted mb-1.5">LAUFENDE PARTIEN ({list.length})</div>
      <div className="flex flex-col gap-1.5">
        {list.length === 0 && <div className="text-sm text-muted">Gerade nichts los.</div>}
        {list.map((x) => (
          <div key={x.id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-bold truncate">{games.find((g) => g.id === x.game)?.icon} {x.players?.join(', ')}</span>
              <span className="block text-[11px] text-muted">{x.status === 'waiting' ? 'Warteraum' : x.vsBot ? 'Gegen Bot' : x.mode === 'async' ? 'Nebenbei' : 'Live'}{x.pot ? ` · Pott ${fmt(x.pot)}` : ''} · {new Date(x.updated).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span>
            </span>
            <button onClick={() => abort(x.id)} className="h-9 px-3 rounded-xl text-xs font-black bg-loss/20 text-loss">Abbrechen</button>
          </div>
        ))}
      </div>
    </section>
  )
}
