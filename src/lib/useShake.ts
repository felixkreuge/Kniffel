import { useEffect, useRef } from 'react'

const KEY = 'kniffel-shake'
export const shakeEnabled = () => { try { return localStorage.getItem(KEY) === 'on' } catch { return false } }

/** iOS verlangt eine Erlaubnis per Tipp. */
export async function enableShake(): Promise<boolean> {
  const DME = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
  try {
    if (DME?.requestPermission) {
      const r = await DME.requestPermission()
      if (r !== 'granted') return false
    }
    localStorage.setItem(KEY, 'on')
    return true
  } catch { return false }
}
export const disableShake = () => { try { localStorage.setItem(KEY, 'off') } catch { /* egal */ } }

/** Ruft onShake auf, wenn das Handy kräftig geschüttelt wird. */
export function useShake(onShake: () => void, active: boolean) {
  const cb = useRef(onShake)
  cb.current = onShake
  useEffect(() => {
    if (!active || !shakeEnabled()) return
    let last = 0
    let hits = 0
    const h = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity
      if (!a) return
      const f = Math.sqrt((a.x ?? 0) ** 2 + (a.y ?? 0) ** 2 + (a.z ?? 0) ** 2)
      const now = Date.now()
      if (f > 24) {
        hits++
        if (hits >= 3 && now - last > 1400) { last = now; hits = 0; cb.current() }
      } else if (f < 14) hits = Math.max(0, hits - 1)
    }
    window.addEventListener('devicemotion', h)
    return () => window.removeEventListener('devicemotion', h)
  }, [active])
}
