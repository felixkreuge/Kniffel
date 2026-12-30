import { useState } from 'react'
import { useAuth } from '../lib/auth'
import { Page, Toggle, TopBar, useToast } from '../components/ui'
import { setSoundOn, soundOn, fx } from '../lib/fx'
import { disableShake, enableShake, shakeEnabled } from '../lib/useShake'
import { Cup } from '../components/Cup'
import { PushSettings } from '../components/PushSettings'
import { InputMode, loadInput, saveInput } from '../lib/zettel'
import { AdminPanel, AdminSaal } from '../components/AdminPanel'

export function ProfilePage() {
  const { profile, signOut } = useAuth()
  const toast = useToast()
  const [sound, setSound] = useState(soundOn())
  const [shake, setShake] = useState(shakeEnabled())
  const [input, setInput] = useState<InputMode>(loadInput)
  return (
    <Page>
      <TopBar title="Profil" />
      <div className="px-4 flex flex-col gap-4">
        <div className="glass rounded-3xl p-5 flex items-center gap-4">
          <Cup id={profile!.cup} size={56} />
          <div>
            <div className="text-2xl font-black">{profile!.display_name}</div>
            <div className="text-sm text-muted">@{profile!.username}</div>
          </div>
        </div>
        <div className="glass rounded-2xl px-4 divide-y divide-white/10">
          <PushSettings />
          <Toggle on={sound} onChange={(v) => { setSoundOn(v); setSound(v); if (v) fx.score() }} label="Sound & Vibration" hint="Würfelklackern, Kniffel-Fanfare" />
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
        </div>
        <div className="glass rounded-2xl p-4" data-testid="zettel-input">
          <div className="font-semibold">📝 Eingabe auf dem Zettel</div>
          <div className="text-xs text-muted mb-3">Punkte aus Knöpfen wählen oder selbst eintippen</div>
          <div className="grid grid-cols-2 gap-2">
            {([['buttons', 'Knöpfe'], ['keypad', 'Tastenfeld']] as const).map(([m, t]) => (
              <button key={m} type="button" aria-pressed={input === m} onClick={() => { saveInput(m); setInput(m); fx.hold() }} data-testid={`zettel-input-${m}`}
                className={`h-12 rounded-xl font-black border-2 ${input === m ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>{t}</button>
            ))}
          </div>
        </div>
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
