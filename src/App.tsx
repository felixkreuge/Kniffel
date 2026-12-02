import { ReactNode } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { BottomNav, Spinner, ToastProvider } from './components/ui'
import { Login } from './pages/Login'
import { Home } from './pages/Home'
import { OnlineGame } from './pages/OnlineGame'
import { LocalGame } from './pages/LocalGame'
import { Join } from './pages/Join'
import { Stats } from './pages/Stats'
import { Locker } from './pages/Locker'
import { ProfilePage } from './pages/Profile'

function Guard({ children, nav }: { children: ReactNode; nav?: boolean }) {
  const { session, profile, loading } = useAuth()
  const loc = useLocation()
  if (loading || (session && !profile)) {
    return <div className="h-dvh grid place-items-center"><Spinner /></div>
  }
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return <>{children}{nav && <BottomNav />}</>
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <div className="app-bg" />
        <HashRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<Guard nav><Home /></Guard>} />
            <Route path="/stats" element={<Guard nav><Stats /></Guard>} />
            <Route path="/locker" element={<Guard nav><Locker /></Guard>} />
            <Route path="/profil" element={<Guard nav><ProfilePage /></Guard>} />
            <Route path="/game/:id" element={<Guard><OnlineGame /></Guard>} />
            <Route path="/join/:code" element={<Guard><Join /></Guard>} />
            <Route path="/local/:mode" element={<Guard><LocalGame /></Guard>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      </AuthProvider>
    </ToastProvider>
  )
}
