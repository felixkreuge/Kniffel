import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import '@fontsource/outfit/latin-400.css'
import '@fontsource/outfit/latin-600.css'
import '@fontsource/outfit/latin-800.css'
import '@fontsource/outfit/latin-900.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import './index.css'
import { watchUpdates } from './lib/update'
import { startSong } from './lib/song'

startSong()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  watchUpdates()
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}
