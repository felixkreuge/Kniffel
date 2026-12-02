import { ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { NavLink, useNavigate } from 'react-router-dom'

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
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            className="absolute bottom-0 inset-x-0 max-h-[88dvh] overflow-y-auto rounded-t-[28px] bg-[#04193a] border-t border-white/15 px-4 pt-3 pb-safe"
          >
            <div className="mx-auto w-10 h-1.5 rounded-full bg-white/25 mb-3" />
            {title && <div className="text-xl font-black mb-3">{title}</div>}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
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
                <span className={`text-xl transition-transform ${isActive ? 'scale-125' : 'grayscale opacity-70'}`}>{t.icon}</span>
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
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className={`min-h-dvh max-w-md mx-auto ${nav ? 'pb-28' : ''}`}
    >
      {children}
    </motion.div>
  )
}

export function Spinner() {
  return <div className="w-8 h-8 rounded-full border-[3px] border-white/20 border-t-cyan animate-spin" />
}
