// Application installable (écran d'accueil du téléphone, Dock de l'ordinateur) et hors connexion.

import { useBoard } from './store'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null

const setInstall = (patch: Partial<ReturnType<typeof useBoard.getState>['install']>) =>
  useBoard.setState((s) => ({ install: { ...s.install, ...patch } }))

export function initPwa() {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  // Sur iPhone/iPad, pas d'invitation automatique : on montre la marche à suivre
  setInstall({ standalone, ios, available: !standalone && ios })

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    setInstall({ available: true })
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    setInstall({ available: false, standalone: true })
  })

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    const register = () =>
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((e) => console.warn('Mode hors connexion indisponible', e))
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register)
  }
}

export async function installApp() {
  if (deferred) {
    await deferred.prompt()
    const choice = await deferred.userChoice
    deferred = null
    setInstall({ available: choice.outcome !== 'accepted' && useBoard.getState().install.ios })
    return
  }
  setInstall({ help: true })
}
