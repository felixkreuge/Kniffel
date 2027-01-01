import { useEffect, useRef, useState } from 'react'
import { errText } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { saveAvatar, useAvatar } from '../lib/avatars'
import { MAX_ZOOM, View, cover, fit, source, zoomAt } from '../lib/crop'
import { fx } from '../lib/fx'
import { Sheet, useToast } from './ui'

/** Inhalt eines runden Spieler-Kreises: Profilbild oder Anfangsbuchstabe. Der Kreis selbst braucht `relative` */
export function Portrait({ id, name }: { id?: string | null; name?: string | null }) {
  const img = useAvatar(id)
  return img ? <img src={img} alt="" draggable={false} data-testid="face" className="absolute inset-0 w-full h-full rounded-full object-cover" /> : <>{name?.[0]?.toUpperCase()}</>
}
/** Fertiger kleiner Kreis für Listen */
export const FaceDot = ({ id, name, className = 'w-8 h-8 text-sm' }: { id: string; name?: string | null; className?: string }) =>
  <span className={`relative shrink-0 rounded-full bg-hertha grid place-items-center font-black ${className}`}><Portrait id={id} name={name} /></span>

const BOX = 280, OUT = 256

/** Foto laden und auf handliche Größe bringen (dabei fallen auch Ort und Aufnahmedaten weg) */
async function openPhoto(f: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(f)
  try {
    const i = new Image(); i.src = url; await i.decode()
    const k = Math.min(1, 1400 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k))
    const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'
    g.fillStyle = '#004d9e'; g.fillRect(0, 0, c.width, c.height) // durchsichtige PNGs
    g.drawImage(i, 0, 0, c.width, c.height)
    return c
  } finally { URL.revokeObjectURL(url) }
}
function cut(src: HTMLCanvasElement, v: View): string {
  const { sx, sy, size } = source(v, src.width, src.height, BOX), c = document.createElement('canvas')
  c.width = c.height = OUT
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'
  g.drawImage(src, sx, sy, size, size, 0, 0, OUT, OUT)
  return c.toDataURL('image/jpeg', 0.85)
}

/** Eigenes Profilbild: antippen, Foto wählen, Ausschnitt schieben, fertig */
export function AvatarEdit() {
  const { profile } = useAuth()
  const toast = useToast()
  const me = profile!.id, img = useAvatar(me)
  const file = useRef<HTMLInputElement>(null)
  const [look, setLook] = useState(false)
  const [src, setSrc] = useState<HTMLCanvasElement | null>(null)
  const [busy, setBusy] = useState(false)
  const pick = () => file.current?.click()
  const chosen = async (f?: File) => {
    if (!f) return
    try { setSrc(await openPhoto(f)); setLook(false) } catch { toast('Das Bild lässt sich nicht öffnen, nimm ein anderes', 'error') }
  }
  const save = async (data: string | null) => {
    if (busy) return
    setBusy(true)
    try { await saveAvatar(me, data); setSrc(null); setLook(false); fx.score(); toast(data ? 'Profilbild gespeichert ✓' : 'Profilbild entfernt', 'good') } catch (e) { toast(errText(e), 'error') } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" onClick={() => (img ? setLook(true) : pick())} data-testid="avatar-edit" aria-label={img ? 'Profilbild ändern' : 'Profilbild hinzufügen'}
        className="relative w-20 h-20 shrink-0 rounded-full bg-gradient-to-br from-hertha-light to-hertha ring-2 ring-white/20 grid place-items-center text-3xl font-black">
        <Portrait id={me} name={profile!.display_name} />
        <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-white grid place-items-center text-base shadow-lg" aria-hidden>📷</span>
      </button>
      <input ref={file} type="file" accept="image/*" hidden data-testid="avatar-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; chosen(f) }} />
      <Sheet open={look} onClose={() => setLook(false)} title="Profilbild">
        <div className="flex flex-col items-center gap-3 pb-2">
          <span className="relative w-52 h-52 rounded-full bg-hertha ring-4 ring-white/15 my-2"><Portrait id={me} /></span>
          <button type="button" disabled={busy} onClick={pick} data-testid="avatar-other" className="w-full h-14 rounded-2xl btn-primary font-black text-lg">Anderes Bild</button>
          <button type="button" disabled={busy} onClick={() => save(null)} data-testid="avatar-remove" className="w-full h-12 rounded-2xl border border-loss/50 text-loss font-bold">Entfernen</button>
        </div>
      </Sheet>
      <Sheet open={!!src} onClose={() => setSrc(null)} title="Ausschnitt wählen">
        {src && <Crop key={src.width * 1e5 + src.height} src={src} busy={busy} onSave={(v) => save(cut(src, v))} />}
      </Sheet>
    </>
  )
}

function Crop({ src, busy, onSave }: { src: HTMLCanvasElement; busy: boolean; onSave: (v: View) => void }) {
  const [v, setV] = useState<View>({ z: 1, x: 0, y: 0 })
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const w = src.width, h = src.height, k = cover(w, h, BOX)
  useEffect(() => { const c = canvas.current!; c.width = w; c.height = h; c.getContext('2d')!.drawImage(src, 0, 0) }, [src, w, h])
  const mid = () => { const f = [...fingers.current.values()]; return { x: f.reduce((a, p) => a + p.x, 0) / f.length, y: f.reduce((a, p) => a + p.y, 0) / f.length, d: f.length > 1 ? Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y) : 0 } }
  const move = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return
    const a = mid(); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const b = mid()
    const r = box.current!.getBoundingClientRect(), px = b.x - r.left - BOX / 2, py = b.y - r.top - BOX / 2
    setV((o) => { const m = { ...o, x: o.x + b.x - a.x, y: o.y + b.y - a.y }; return fit(a.d && b.d ? zoomAt(m, (m.z * b.d) / a.d, px, py) : m, w, h, BOX) })
  }
  const up = (e: React.PointerEvent) => { fingers.current.delete(e.pointerId) }
  return (
    <div className="flex flex-col items-center gap-4 pb-2">
      <div ref={box} data-testid="avatar-crop" className="relative overflow-hidden rounded-3xl bg-black touch-none select-none cursor-grab" style={{ width: BOX, height: BOX }}
        onPointerDown={(e) => { if (fingers.current.size > 1) return; e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }) }}
        onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={canvas} className="absolute left-1/2 top-1/2 max-w-none pointer-events-none" style={{ width: w * k, height: h * k, marginLeft: (-w * k) / 2, marginTop: (-h * k) / 2, transform: `translate(${v.x}px, ${v.y}px) scale(${v.z})` }} />
        <div className="absolute inset-0 rounded-full ring-2 ring-white pointer-events-none" style={{ boxShadow: '0 0 0 200px rgb(0 0 0 / .55)' }} />
      </div>
      <div className="text-sm text-muted">Mit dem Finger schieben, mit zwei Fingern zoomen</div>
      <label className="w-full h-12 flex items-center gap-3 px-1"><span aria-hidden>🔍</span>
        <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={v.z} aria-label="Zoom" data-testid="avatar-zoom" onChange={(e) => { const z = Number(e.target.value); setV((o) => fit(zoomAt(o, z, 0, 0), w, h, BOX)) }} className="flex-1 h-12 accent-cyan" />
      </label>
      <button type="button" disabled={busy} onClick={() => onSave(v)} data-testid="avatar-save" className="w-full h-14 rounded-2xl btn-primary font-black text-lg disabled:opacity-40">{busy ? 'Speichert …' : 'Speichern'}</button>
    </div>
  )
}
