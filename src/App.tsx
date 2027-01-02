import { ReactNode, Suspense, lazy, useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { isBright } from './lib/cosmetics'
import { BottomNav, Spinner, ToastProvider } from './components/ui'
import { SongParty } from './components/Song'
import { Presence } from './components/Presence'
import { ChatWatcher } from './components/chat/Home'
import { ChatPage } from './pages/Chat'
import { Login } from './pages/Login'
import { Home } from './pages/Home'
import { OnlineGame } from './pages/OnlineGame'
import { LocalGame } from './pages/LocalGame'
import { Join } from './pages/Join'
import { Stats } from './pages/Stats'
import { Shop } from './pages/Shop'
import { ZettelPage } from './pages/zettel/ZettelPage'
import { ProfilePage } from './pages/Profile'
import { Casino } from './pages/casino/Casino'
import { Slots } from './pages/casino/Slots'
import { DeluxeSlots } from './pages/casino/DeluxeSlots'
import { Crash } from './pages/casino/Crash'
import { Mines } from './pages/casino/Mines'
import { Plinko } from './pages/casino/Plinko'
import { HiLo } from './pages/casino/HiLo'
import { Blackjack } from './pages/casino/Blackjack'
import { DicePoker } from './pages/casino/DicePoker'
import { Scratch } from './pages/casino/Scratch'
import { CoinDuel } from './pages/casino/CoinDuel'
import { BearRace } from './pages/casino/BearRace'
import { JackpotWatcher } from './pages/casino/Jackpot'
import { PokerLobby } from './pages/poker/PokerLobby'
import { MatchPage } from './pages/match/MatchPage'
import { LocalMatch } from './pages/match/LocalMatch'
import { Roulette } from './pages/casino/Roulette'
import { CoinFlip, OverUnder, WheelGame } from './pages/casino/SmallGames'
// 3D erst laden, wenn jemand Elfmeter spielt
const Elfmeter = lazy(() => import('./pages/casino/Elfmeter'))

function Guard({ children, nav }: { children: ReactNode; nav?: boolean }) {
  const { session, profile, loading } = useAuth()
  const loc = useLocation()
  if (loading || (session && !profile)) {
    return <div className="h-dvh grid place-items-center"><Spinner /></div>
  }
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return <>{children}{nav && <BottomNav />}</>
}

/** Gekaufter Hintergrund */
function Background() {
  const { profile } = useAuth()
  const bg = profile?.background ?? 'hertha'
  useEffect(() => { document.documentElement.classList.toggle('hell', isBright(bg)) }, [bg])
  return <div className={`app-bg bg-${bg}`} />
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Background />
        <JackpotWatcher />
        <Presence />
        <SongParty />
        <HashRouter>
          <ChatWatcher />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<Guard nav><Home /></Guard>} />
            <Route path="/casino" element={<Guard nav><Casino /></Guard>} />
            <Route path="/casino/poker" element={<Guard><PokerLobby /></Guard>} />
            <Route path="/casino/slots" element={<Guard><Slots /></Guard>} />
            <Route path="/casino/deluxe" element={<Guard><DeluxeSlots /></Guard>} />
            <Route path="/casino/crash" element={<Guard><Crash /></Guard>} />
            <Route path="/casino/mines" element={<Guard><Mines /></Guard>} />
            <Route path="/casino/plinko" element={<Guard><Plinko /></Guard>} />
            <Route path="/casino/hilo" element={<Guard><HiLo /></Guard>} />
            <Route path="/casino/penalty" element={<Guard><Suspense fallback={<div className="fixed inset-0 bg-night" />}><Elfmeter /></Suspense></Guard>} />
            <Route path="/casino/blackjack" element={<Guard><Blackjack /></Guard>} />
            <Route path="/casino/dicepoker" element={<Guard><DicePoker /></Guard>} />
            <Route path="/casino/scratch" element={<Guard><Scratch /></Guard>} />
            <Route path="/casino/duel" element={<Guard><CoinDuel /></Guard>} />
            <Route path="/casino/bears" element={<Guard><BearRace /></Guard>} />
            <Route path="/casino/roulette" element={<Guard><Roulette /></Guard>} />
            <Route path="/casino/wheel" element={<Guard><WheelGame /></Guard>} />
            <Route path="/casino/overunder" element={<Guard><OverUnder /></Guard>} />
            <Route path="/casino/coinflip" element={<Guard><CoinFlip /></Guard>} />
            <Route path="/zettel" element={<Guard><ZettelPage /></Guard>} />
            <Route path="/zettel/:id" element={<Guard><ZettelPage /></Guard>} />
            <Route path="/chat/:id" element={<Guard><ChatPage /></Guard>} />
            <Route path="/shop" element={<Guard nav><Shop /></Guard>} />
            <Route path="/stats" element={<Guard nav><Stats /></Guard>} />
            <Route path="/profil" element={<Guard nav><ProfilePage /></Guard>} />
            <Route path="/game/:id" element={<Guard><OnlineGame /></Guard>} />
            <Route path="/join/:code" element={<Guard><Join /></Guard>} />
            <Route path="/match/:id" element={<Guard><MatchPage /></Guard>} />
            <Route path="/play/:game" element={<Guard><LocalMatch /></Guard>} />
            <Route path="/local/:mode" element={<Guard><LocalGame /></Guard>} />
            <Route path="/locker" element={<Navigate to="/shop" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      </AuthProvider>
    </ToastProvider>
  )
}
