import { Suspense, lazy, useEffect } from 'react'
import { useBoard } from '../store'

// L'éditeur des documents est un module à part : il ne se télécharge qu'à l'ouverture d'un document
// (ou discrètement quelques secondes après le démarrage, pour être prêt et marcher hors connexion).
const PageEditor = lazy(() => import('./PageEditor'))

export function PageEditorHost() {
  const open = useBoard((s) => !!s.pageOpen)
  useEffect(() => {
    const t = window.setTimeout(() => import('./PageEditor').catch(() => {}), 6000)
    return () => window.clearTimeout(t)
  }, [])
  if (!open) return null
  return (
    <Suspense
      fallback={
        <div className="pg-backdrop ui-layer">
          <div className="pg-sheet pg-loading">Ouverture du document…</div>
        </div>
      }
    >
      <PageEditor />
    </Suspense>
  )
}
