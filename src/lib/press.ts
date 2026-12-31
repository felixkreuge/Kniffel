import { type PointerEvent, useEffect, useRef } from 'react'

/** So lange halten, bis es als „lange gedrückt“ zählt */
const HOLD_MS = 500
/** So weit darf der Finger dabei wackeln, sonst ist es Scrollen */
const SLOP = 10

/** Das Loslassen nach dem Halten darf nichts mehr antippen, auch nicht das Fenster, das inzwischen aufging */
function swallowClick() {
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault() }
  const up = () => setTimeout(off, 60)
  const off = () => { window.removeEventListener('click', stop, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true) }
  window.addEventListener('click', stop, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
}

/** Lange drücken: `press(() => …)` liefert die Handler für einen Button. Kurzes Tippen und Scrollen laufen normal weiter */
export function useLongPress() {
  const cur = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
  const stop = () => { if (cur.current) clearTimeout(cur.current.t); cur.current = null }
  useEffect(() => stop, [])
  return (fn: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      stop()
      if (!e.isPrimary || e.button !== 0) return
      cur.current = { x: e.clientX, y: e.clientY, t: setTimeout(() => { cur.current = null; swallowClick(); fn() }, HOLD_MS) }
    },
    onPointerMove: (e: PointerEvent) => { const c = cur.current; if (c && Math.hypot(e.clientX - c.x, e.clientY - c.y) > SLOP) stop() },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    // Android öffnet beim Halten sonst ein Menü
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  })
}
