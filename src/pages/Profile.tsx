import { FormEvent, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Page, Toggle, TopBar, useToast } from '../components/ui'
import { setSoundOn, soundOn, fx } from '../lib/fx'
import { disableShake, enableShake, shakeEnabled } from '../lib/useShake'
import { AvatarEdit } from '../components/Avatar'
import { SongSettings } from '../components/Song'
import { stopSong } from '../lib/song'
import { PushSettings } from '../components/PushSettings'
import { InputSettings, SecretToggle } from '../components/ZettelSettings'
import { AdminPanel, AdminSaal } from '../components/AdminPanel'

export function ProfilePage() {
  const { profile, signOut } = useAuth()
  const toast = useToast()
  const [sound, setSound] = useState(soundOn())
  const [shake, setShake] = useState(shakeEnabled())
  return (
    <Page>
      <TopBar title="Profil" />
      <div className="px-4 flex flex-col gap-4">
        <div className="glass rounded-3xl p-5 flex items-center gap-4">
          <AvatarEdit />
          <NameEdit />
        </div>
        <PhraseEdit />
        <div className="glass rounded-2xl px-4 divide-y divide-white/10">
          <PushSettings />
          <Toggle on={sound} onChange={(v) => { setSoundOn(v); setSound(v); if (!v) stopSong(); if (v) fx.score() }} label="Sound & Vibration" hint="Würfelklackern, Kniffel-Fanfare" />
          <SongSettings />
          <Toggle
            on={shake}
            onChange={async (v) => {
              if (v) {
                const ok = await enableShake()
                if (!ok) toast('Bewegungssensor nicht erlaubt', 'error')
                setShake(ok)
              } else { disableShake(); setShake(false) }
            }}
            label="Schütteln zum Würfeln"
            hint="Handy schütteln statt Button drücken"
          />
          <SecretToggle />
        </div>
        <div className="glass rounded-2xl p-4"><InputSettings /></div>
        <div className="glass rounded-2xl p-4 text-sm text-muted">
          <div className="font-bold text-ink mb-1">📲 Als App installieren</div>
          iPhone: Teilen-Symbol → „Zum Home-Bildschirm“. Android: Menü ⋮ → „App installieren“. Dann läuft Kniffel im Vollbild.
        </div>
        {profile!.is_admin && <AdminPanel />}
        {profile!.is_admin && <AdminSaal />}
        <button onClick={signOut} data-testid="logout" className="h-12 rounded-2xl border border-white/20 font-bold">Ausloggen</button>
      </div>
    </Page>
  )
}

/** Eigene Nachricht für den Chat im Spiel */
function PhraseEdit() {
  const { profile, patchLocal } = useAuth()
  const toast = useToast()
  const saved = profile!.phrase ?? ''
  const [text, setText] = useState(saved)
  const [busy, setBusy] = useState(false)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('set_phrase', { p_text: text })
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    const t = data as string | null
    patchLocal({ phrase: t }); setText(t ?? '')
    toast(t ? 'Nachricht gespeichert ✓' : 'Nachricht entfernt', 'good')
  }
  return (
    <form onSubmit={save} className="glass rounded-2xl p-4">
      <div className="font-bold">💬 Meine Chat-Nachricht</div>
      <div className="text-xs text-muted mb-2">Steht im Spiel-Chat immer ganz vorne zum Antippen. Leer lassen = keine.</div>
      <div className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} autoComplete="off" placeholder="z. B. Heute zahlst du die Runde 🍺" aria-label="Meine Chat-Nachricht" data-testid="phrase-input"
          className="flex-1 min-w-0 h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
        <button disabled={busy || text.trim() === saved} data-testid="phrase-save" className="h-12 px-4 rounded-xl btn-primary font-black disabled:opacity-40">Speichern</button>
      </div>
    </form>
  )
}

function NameEdit() {
  const { profile, rename } = useAuth()
  const toast = useToast()
  const [name, setName] = useState<string | null>(null) // null = nicht am Ändern
  const [busy, setBusy] = useState(false)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || name === null) return
    setBusy(true)
    try { await rename(name); setName(null); toast('Name geändert ✓', 'good') } catch (err) { toast(errText(err), 'error') } finally { setBusy(false) }
  }
  if (name === null) return (
    <>
      <div className="flex-1 min-w-0">
        <div className="text-2xl font-black truncate" data-testid="my-name">{profile!.display_name}</div>
        <div className="text-sm text-muted truncate">Login: {profile!.username}</div>
      </div>
      <button type="button" onClick={() => setName(profile!.display_name)} data-testid="name-edit" aria-label="Name ändern" className="w-12 h-12 shrink-0 rounded-xl bg-white/10 text-xl">✏️</button>
    </>
  )
  return (
    <form onSubmit={save} className="flex-1 min-w-0 flex flex-col gap-2">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoFocus autoComplete="off" aria-label="Neuer Name" data-testid="name-input"
        className="w-full h-12 rounded-xl bg-white/10 px-3 text-lg font-bold outline-none focus:ring-2 ring-cyan" />
      <div className="text-xs text-muted">So sehen dich die anderen. Zum Einloggen nimmst du weiter „{profile!.username}“.</div>
      <div className="flex gap-2">
        <button type="button" onClick={() => setName(null)} className="flex-1 h-12 rounded-xl bg-white/10 font-bold">Abbrechen</button>
        <button disabled={busy || name.trim().length < 3} data-testid="name-save" className="flex-1 h-12 rounded-xl btn-primary font-black disabled:opacity-40">Speichern</button>
      </div>
    </form>
  )
}
