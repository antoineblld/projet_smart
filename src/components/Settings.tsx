import { useEffect, useState } from 'react'
import { cloudEnabled, refreshStorage, signOut, updateName } from '../cloud'
import { installApp } from '../pwa'
import { StorageDetails } from './Storage'
import { setHoverPreview, setTheme, showToast, useBoard, type Theme } from '../store'
import { IconClose } from './Icons'
import { cls } from './common'

const THEMES: { id: Theme; label: string }[] = [
  { id: 'dark', label: 'Sombre' },
  { id: 'light', label: 'Clair' },
  { id: 'auto', label: 'Auto (système)' },
]

export function SettingsDialog() {
  const open = useBoard((s) => s.settingsOpen)
  const theme = useBoard((s) => s.theme)
  const hoverPreview = useBoard((s) => s.hoverPreview)
  const account = useBoard((s) => s.account)
  const install = useBoard((s) => s.install)

  useEffect(() => {
    if (open) refreshStorage().catch(() => {})
  }, [open])
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => setName(account?.name ?? ''), [account?.name, open])

  if (!open) return null
  const close = () => useBoard.setState({ settingsOpen: false })
  const saveName = async () => {
    if (!name.trim() || name.trim() === account?.name) return
    setSaving(true)
    const err = await updateName(name)
    setSaving(false)
    showToast(err ?? 'Nom enregistré')
  }

  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog-md settings" role="dialog" aria-label="Réglages" onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
        <div className="card-top">
          <h2>Réglages</h2>
          <button className="icon-btn" onClick={close} aria-label="Fermer">
            <IconClose />
          </button>
        </div>

        <section className="set-section">
          <h3>Apparence</h3>
          <div className="segmented" role="radiogroup" aria-label="Thème">
            {THEMES.map((t) => (
              <button key={t.id} role="radio" aria-checked={theme === t.id} className={cls({ on: theme === t.id })} onClick={() => setTheme(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </section>

        <section className="set-section">
          <h3>Stockage</h3>
          <StorageDetails />
        </section>

        <section className="set-section">
          <h3>Application</h3>
          {install.standalone ? (
            <p className="dialog-msg">Tableau est installé sur cet appareil ✓</p>
          ) : (
            <div className="set-app">
              <p className="dialog-msg">Installez Tableau comme une vraie application : une icône sur l’écran d’accueil ou dans le Dock, en plein écran, même sans connexion.</p>
              <button className="btn primary" onClick={() => installApp()}>
                Installer sur cet appareil
              </button>
            </div>
          )}
        </section>

        <section className="set-section">
          <h3>Dossiers</h3>
          <label className="set-check">
            <input type="checkbox" checked={hoverPreview} onChange={(e) => setHoverPreview(e.target.checked)} />
            <span>
              Afficher le contenu d’un dossier au survol
              <small>Sans cliquer sur la flèche (ordinateur uniquement).</small>
            </span>
          </label>
        </section>

        {cloudEnabled && (
          <section className="set-section">
            <h3>Compte</h3>
            {account ? (
              <>
                <label className="card-field">
                  <span className="card-label">Nom affiché</span>
                  <div className="share-row">
                    <input
                      className="field"
                      value={name}
                      maxLength={40}
                      onChange={(e) => setName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && saveName()}
                    />
                    <button className="btn primary" disabled={saving || !name.trim() || name.trim() === account.name} onClick={saveName}>
                      Enregistrer
                    </button>
                  </div>
                </label>
                <p className="dialog-msg set-mail">Connecté avec {account.email}</p>
                <button className="btn subtle danger-text" onClick={() => signOut()}>
                  Se déconnecter
                </button>
              </>
            ) : (
              <button className="btn primary" onClick={() => useBoard.setState({ settingsOpen: false, authOpen: 'login', authMessage: null })}>
                Se connecter ou créer un compte
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
