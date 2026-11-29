import { useEffect, useState } from 'react'
import { cloudEnabled, getShareCode, setSharing, shareUrl, signIn, signOut } from '../cloud'
import { openMenu, showToast, useBoard } from '../store'
import { IconClose, IconCopy, IconShare, IconUser } from './Icons'
import { cls } from './common'

function Avatar({ name, color, size = 26 }: { name: string; color: string; size?: number }) {
  return (
    <span className="avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.44 }} title={name}>
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

const SYNC_TEXT = {
  off: '',
  syncing: 'Synchronisation…',
  ok: 'Synchronisé',
  offline: 'Hors ligne – enregistré sur cet appareil',
  error: 'Erreur de synchronisation',
} as const

// ---------- Compte (en bas du menu latéral) ----------

export function AccountSection() {
  const account = useBoard((s) => s.account)
  const sync = useBoard((s) => s.sync)
  if (!cloudEnabled) return null
  if (!account)
    return (
      <div className="account">
        <button className="account-login" onClick={() => useBoard.setState({ authOpen: 'login', authMessage: null })}>
          <IconUser />
          <span>
            <b>Se connecter</b>
            <small>Retrouver ses tableaux partout et les partager</small>
          </span>
        </button>
      </div>
    )
  return (
    <div className="account">
      <Avatar name={account.name} color={account.color} size={30} />
      <span className="account-text">
        <span className="account-name">{account.name}</span>
        <span className={cls('account-sync', sync)}>
          <i />
          {SYNC_TEXT[sync]}
        </span>
      </span>
      <button
        className="sb-text-btn"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
          openMenu(
            r.left,
            r.top - 6,
            [
              { heading: account.email },
              { label: 'Réglages du compte…', action: () => useBoard.setState({ settingsOpen: true }) },
              { label: 'Se déconnecter', action: () => signOut() },
            ],
            true,
          )
        }}
      >
        Compte
      </button>
    </div>
  )
}

// ---------- Connexion / création de compte ----------

export function AuthDialog() {
  const mode = useBoard((s) => s.authOpen)
  const message = useBoard((s) => s.authMessage)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setError(null), [mode])
  if (!mode) return null

  const close = () => useBoard.setState({ authOpen: false, authMessage: null })
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const err = await signIn(email.trim(), password, mode, name)
    setBusy(false)
    if (err) setError(err)
  }
  const signup = mode === 'signup'

  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog dialog-sm auth" onSubmit={submit} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
        <div className="card-top">
          <h2>{signup ? 'Créer un compte' : 'Se connecter'}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fermer">
            <IconClose />
          </button>
        </div>
        <p className="dialog-msg">{message ?? 'Vos tableaux sont enregistrés en ligne : vous les retrouvez sur tous vos appareils et pouvez les partager.'}</p>
        {signup && (
          <label className="card-field">
            <span className="card-label">Votre nom</span>
            <input
              className="field"
              autoComplete="name"
              required
              autoFocus
              maxLength={40}
              value={name}
              placeholder="Prénom ou pseudo (visible par les autres)"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <label className="card-field">
          <span className="card-label">E-mail</span>
          <input
            className="field"
            type="email"
            autoComplete="email"
            required
            autoFocus={!signup}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="card-field">
          <span className="card-label">Mot de passe</span>
          <input
            className="field"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={6}
            value={password}
            placeholder={signup ? '6 caractères minimum' : ''}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="auth-error">{error}</p>}
        <button className="btn primary auth-submit" disabled={busy}>
          {busy ? 'Un instant…' : signup ? 'Créer mon compte' : 'Se connecter'}
        </button>
        <p className="auth-switch">
          {signup ? 'Déjà un compte ?' : 'Pas encore de compte ?'}{' '}
          <button type="button" className="link-btn" onClick={() => useBoard.setState({ authOpen: signup ? 'login' : 'signup' })}>
            {signup ? 'Se connecter' : 'Créer un compte'}
          </button>
        </p>
      </form>
    </div>
  )
}

// ---------- Partage ----------

export function ShareDialog() {
  const id = useBoard((s) => s.shareOpen)
  const meta = useBoard((s) => s.boards.find((b) => b.id === s.shareOpen))
  const title = useBoard((s) => (s.shareOpen === s.boardId ? s.data.title : meta?.title))
  const [code, setCode] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setCode(undefined)
    if (id && meta?.cloud) getShareCode(id).then(setCode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, meta?.cloud])

  if (!id || !meta) return null
  const close = () => useBoard.setState({ shareOpen: null })
  const toggle = async (on: boolean) => {
    setBusy(true)
    const c = await setSharing(id, on)
    setBusy(false)
    setCode(on ? c : null)
  }
  const url = code ? shareUrl(code) : ''

  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog-md" onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
        <div className="card-top">
          <h2>Partager « {title || 'Sans titre'} »</h2>
          <button className="icon-btn" onClick={close} aria-label="Fermer">
            <IconClose />
          </button>
        </div>
        {!meta.cloud ? (
          <p className="dialog-msg">Le tableau est en cours d’envoi en ligne… réessayez dans un instant.</p>
        ) : code === undefined ? (
          <p className="dialog-msg">Chargement…</p>
        ) : code ? (
          <>
            <p className="dialog-msg">
              Toute personne connectée qui ouvre ce lien peut voir et modifier ce tableau. Vous verrez ses modifications et son curseur en direct.
            </p>
            <div className="share-row">
              <input className="field" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
              <button
                className="btn primary"
                onClick={() => {
                  navigator.clipboard?.writeText(url)
                  showToast('Lien copié')
                }}
              >
                <IconCopy /> Copier
              </button>
            </div>
            <div className="dialog-actions spread">
              <button className="btn subtle danger-text" disabled={busy} onClick={() => toggle(false)}>
                Désactiver le lien
              </button>
              <button className="btn" onClick={close}>
                Terminé
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="dialog-msg">Créez un lien pour inviter d’autres personnes à travailler avec vous sur ce tableau, en direct.</p>
            <div className="dialog-actions">
              <button className="btn" onClick={close}>
                Annuler
              </button>
              <button className="btn primary" disabled={busy} onClick={() => toggle(true)}>
                <IconShare /> Créer un lien de partage
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Bouton « Partager » et avatars des personnes présentes (en haut à droite). */
export function Presence() {
  const account = useBoard((s) => s.account)
  const peers = useBoard((s) => s.peers)
  const boardId = useBoard((s) => s.boardId)
  if (!cloudEnabled) return null
  return (
    <>
      {peers.length > 0 && (
        <span className="peers" title={peers.map((p) => p.name).join(', ')}>
          {peers.slice(0, 4).map((p) => (
            <Avatar key={p.key} name={p.name} color={p.color} />
          ))}
          {peers.length > 4 && <span className="peers-more">+{peers.length - 4}</span>}
        </span>
      )}
      <button
        className="share-btn"
        onClick={() =>
          account
            ? useBoard.setState({ shareOpen: boardId })
            : useBoard.setState({ authOpen: 'login', authMessage: 'Connectez-vous pour partager vos tableaux et travailler à plusieurs en direct.' })
        }
      >
        <IconShare />
        <span>Partager</span>
      </button>
    </>
  )
}

/** Curseurs des autres personnes sur le tableau. */
export function Cursors() {
  const cursors = useBoard((s) => s.cursors)
  const vp = useBoard((s) => s.viewport)
  const [, tick] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 2000)
    return () => window.clearInterval(t)
  }, [])
  const now = Date.now()
  return (
    <>
      {Object.entries(cursors)
        .filter(([, c]) => now - c.t < 10_000)
        .map(([key, c]) => (
          <div key={key} className="peer-cursor" style={{ transform: `translate(${c.x * vp.zoom + vp.x}px, ${c.y * vp.zoom + vp.y}px)` }}>
            <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden>
              <path d="M2 1.5 15.5 9.6l-6.3 1.4-3 6.3z" fill={c.color} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            <span style={{ background: c.color }}>{c.name}</span>
          </div>
        ))}
    </>
  )
}
