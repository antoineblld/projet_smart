import { useState } from 'react'
import { installApp } from '../pwa'
import { useBoard, writePref } from '../store'
import { IconClose, IconShare } from './Icons'

function readDismissed() {
  try {
    return localStorage.getItem('tableau:install-dismissed') === 'true'
  } catch {
    return false
  }
}

/** Bandeau discret sur téléphone : « Installer l'app ». */
export function InstallBanner() {
  const install = useBoard((s) => s.install)
  const [dismissed, setDismissed] = useState(readDismissed)
  if (dismissed || install.standalone || !install.available || window.innerWidth >= 760) return null
  const close = () => {
    setDismissed(true)
    writePref('tableau:install-dismissed', true)
  }
  return (
    <div className="install-banner ui-layer" role="region" aria-label="Installer l'application">
      <img src={`${import.meta.env.BASE_URL}icon-192.png?v=2`} alt="" width={36} height={36} />
      <span>
        <b>Installer Tableau</b>
        <small>Sur l’écran d’accueil, en plein écran, même hors connexion</small>
      </span>
      <button className="btn primary sm" onClick={() => installApp()}>
        Installer
      </button>
      <button className="icon-btn xs" onClick={close} aria-label="Plus tard">
        <IconClose width={12} height={12} />
      </button>
    </div>
  )
}

/** Marche à suivre quand le navigateur ne propose pas l'installation lui-même (iPhone, iPad…). */
export function InstallHelp() {
  const install = useBoard((s) => s.install)
  if (!install.help) return null
  const close = () => useBoard.setState((s) => ({ install: { ...s.install, help: false } }))
  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog-sm" role="dialog" aria-label="Installer l'application" onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
        <div className="card-top">
          <h2>Installer Tableau</h2>
          <button className="icon-btn" onClick={close} aria-label="Fermer">
            <IconClose />
          </button>
        </div>
        {install.ios ? (
          <ol className="install-steps">
            <li>
              Dans <b>Safari</b>, touchez le bouton <b>Partager</b> <IconShare width={14} height={14} /> en bas de l’écran.
            </li>
            <li>
              Faites défiler puis choisissez <b>« Sur l’écran d’accueil »</b>.
            </li>
            <li>
              Touchez <b>Ajouter</b> : l’icône Tableau apparaît sur votre écran d’accueil.
            </li>
          </ol>
        ) : (
          <ol className="install-steps">
            <li>
              Ouvrez le menu du navigateur (<b>⋮</b> ou <b>⋯</b>).
            </li>
            <li>
              Choisissez <b>« Installer l’application »</b> ou <b>« Ajouter à l’écran d’accueil »</b>.
            </li>
            <li>Sur ordinateur, avec Chrome ou Edge : l’icône d’installation se trouve aussi au bout de la barre d’adresse.</li>
          </ol>
        )}
        <div className="dialog-actions">
          <button className="btn primary" onClick={close}>
            Compris
          </button>
        </div>
      </div>
    </div>
  )
}
