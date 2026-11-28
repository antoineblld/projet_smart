import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { loadApp } from './boards'
import { useBoard } from './store'
import './styles.css'
import './extra.css'

// Accès pratique depuis la console pendant le développement
if (import.meta.env.DEV) (window as unknown as { board: typeof useBoard }).board = useBoard

// Lancée depuis Tableau.app : signale au petit serveur local que l'app est ouverte
if (import.meta.env.PROD && location.hostname === 'localhost') {
  const ping = () => fetch('/__tableau/ping', { cache: 'no-store' }).catch(() => {})
  ping()
  window.setInterval(ping, 60_000)
}

loadApp().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
