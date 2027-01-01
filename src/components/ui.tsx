import { ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue } from 'framer-motion'
import { createPortal } from 'react-dom'
import { NavLink, useNavigate } from 'react-router-dom'
import { useUnread } from '../lib/chats'

export function TopBar({ title, back, right }: { title?: ReactNode; back?: string | boolean; right?: ReactNode }) {
  const nav = useNavigate()
  return (
    <div className="pt-safe px-3 pb-2 flex items-center gap-2 min-h-[52px]">
      {back && (
        <button
          type="button"
          aria-label="Zurück"
          onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}
          className="w-10 h-10 rounded-full glass grid place-items-center text-xl"
        >
          ‹
        </button>
      )}
      <div className="flex-1 min-w-0 font-black text-lg truncate">{title}</div>
      {right}
    </div>
  )
}

export function Logo({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
  return (
    <div className="flex items-center gap-2 select-none">
      <img src="./icon.svg" alt="" className={size === 'lg' ? 'w-11 h-11' : 'w-8 h-8'} />
      <div className="leading-none">
        <div className={`${size === 'lg' ? 'text-3xl' : 'text-xl'} font-black italic tracking-tight`}>
          KNIFFEL<span className="text-cyan">.</span>
        </div>
        <div className="text-[10px] font-semibold tracking-[.3em] text-muted">BERLIN · BLAU-WEISS</div>
      </div>
    </div>
  )
}

export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  // Eigene Wisch-Logik (zuverlässig auf iOS/Android): Griff-Leiste runterziehen schließt
  const y = useMotionValue(0)
  const start = useRef<{ y: number; t: number } | null>(null)
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return // ✕ normal antippbar
    start.current = { y: e.clientY, t: Date.now() }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return
    y.set(Math.max(0, e.clientY - start.current.y))
  }
  const onUp = (e: React.PointerEvent) => {
    if (!start.current) return
    const dy = e.clientY - start.current.y
    const v = dy / Math.max(1, Date.now() - start.current.t)
    start.current = null
    if (dy > 90 || (dy > 30 && v > 0.6)) onClose()
    else animate(y, 0, { type: 'spring', stiffness: 400, damping: 30 })
  }
  useEffect(() => { if (open) y.set(0) }, [open, y])
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    // Hintergrund nicht mitscrollen
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prev }
  }, [open, onClose])
  // Portal: direkt an <body>, damit kein animierter Elternteil das Fenster verschiebt
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[55]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/60" onClick={onClose} data-testid="sheet-backdrop" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            style={{ y }}
            className="absolute bottom-0 inset-x-0 max-w-md mx-auto max-h-[88dvh] flex flex-col rounded-t-[28px] bg-[#04193a] border-t border-white/15"
          >
            {/* Griff-Leiste: hier runterwischen */}
            <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} className="shrink-0 px-4 pt-3 pb-2 cursor-grab touch-none select-none" data-testid="sheet-handle">
              <div className="mx-auto w-12 h-1.5 rounded-full bg-white/30 mb-2" />
              <div className="flex items-center gap-2 min-h-8">
                <div className="flex-1 text-xl font-black">{title}</div>
                <button type="button" onClick={onClose} aria-label="Schließen" data-testid="sheet-close"
                  className="w-9 h-9 rounded-full bg-white/10 grid place-items-center text-lg font-black">✕</button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-safe">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="w-full flex items-center gap-3 py-3 text-left">
      <div className="flex-1">
        <div className="font-semibold">{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      <span className={`w-12 h-7 rounded-full p-1 transition-colors ${on ? 'bg-cyan' : 'bg-white/15'}`}>
        <motion.span layout className={`block w-5 h-5 rounded-full bg-white ${on ? 'ml-auto' : ''}`} />
      </span>
    </button>
  )
}

const ToastCtx = createContext<(msg: string, kind?: 'info' | 'error' | 'good') => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; kind: string }[]>([])
  const push = useCallback((msg: string, kind: 'info' | 'error' | 'good' = 'info') => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x.slice(-2), { id, msg, kind }])
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed top-0 inset-x-0 z-[60] pt-safe px-4 flex flex-col items-center gap-2 pointer-events-none">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              initial={{ y: -40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -40, opacity: 0 }}
              role="status"
              className={`max-w-sm w-full rounded-2xl px-4 py-3 font-semibold text-sm shadow-2xl border
                ${t.kind === 'error' ? 'bg-[#3a0a17] border-loss/50 text-white' : t.kind === 'good' ? 'bg-[#06301f] border-win/50' : 'bg-[#062a55] border-white/20'}`}
            >
              {t.msg}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  )
}

const TABS = [
  { to: '/', label: 'Spielen', icon: '🎲' },
  { to: '/casino', label: 'Casino', icon: '🎰' },
  { to: '/shop', label: 'Shop', icon: '🛍️' },
  { to: '/stats', label: 'Stats', icon: '📊' },
  { to: '/profil', label: 'Profil', icon: '👤' },
]
export function BottomNav() {
  const unread = useUnread()
  return (
    <nav className="fixed bottom-0 inset-x-0 z-30 pb-safe pt-2 px-4 bg-gradient-to-t from-night via-night/95 to-transparent">
      <div className="glass rounded-2xl flex mx-auto max-w-md">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end
            data-testid={`nav-${t.label}`}
            className={({ isActive }) => `flex-1 flex flex-col items-center py-2 text-[11px] font-semibold transition-colors ${isActive ? 'text-white' : 'text-muted'}`}
          >
            {({ isActive }) => (
              <>
                <span className="relative"><span className={`block text-xl transition-transform ${isActive ? 'scale-125' : 'grayscale opacity-70'}`}>{t.icon}</span>
                  {t.to === '/' && unread > 0 && <span data-testid="nav-unread" aria-label={`${unread} neue Nachrichten`} className="absolute -top-1 left-full ml-0.5 min-w-5 h-5 px-1 rounded-full bg-loss text-white text-[11px] font-black grid place-items-center">{unread > 99 ? '99+' : unread}</span>}</span>
                {t.label}
                {isActive && <motion.span layoutId="navdot" className="w-1 h-1 rounded-full bg-cyan mt-0.5" />}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

export function Page({ children, nav = true }: { children: ReactNode; nav?: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className={`min-h-dvh max-w-md mx-auto ${nav ? 'pb-28' : ''}`}
    >
      {children}
    </motion.div>
  )
}

export function Spinner() {
  return <div className="w-8 h-8 rounded-full border-[3px] border-white/20 border-t-cyan animate-spin" />
}
