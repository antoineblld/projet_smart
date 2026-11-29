import { cloudEnabled } from '../cloud'
import { STORAGE_QUOTA } from '../config'
import { useBoard } from '../store'
import { formatSize } from '../utils'
import { cls } from './common'

function Bar({ used, max }: { used: number; max: number }) {
  const pct = max ? Math.min(100, (used / max) * 100) : 0
  return (
    <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={used}>
      <div className={cls('gauge-fill', { warn: pct >= 75 && pct < 90, full: pct >= 90 })} style={{ width: `${Math.max(pct, used ? 1.5 : 0)}%` }} />
    </div>
  )
}

/** Petite jauge dans le menu latéral (un clic ouvre les réglages). */
export function StorageGauge() {
  const storage = useBoard((s) => s.storage)
  const online = useBoard((s) => !!s.account) && cloudEnabled
  if (!storage) return null
  const used = online ? (storage.total ?? storage.mine ?? 0) : (storage.device?.usage ?? 0)
  const max = online ? STORAGE_QUOTA : (storage.device?.quota ?? 0)
  if (!online && !max) return null
  return (
    <button className="storage-mini" onClick={() => useBoard.setState({ settingsOpen: true })} title="Voir le détail du stockage">
      <span className="storage-mini-text">
        <span>{online ? 'Stockage en ligne' : 'Stockage sur cet appareil'}</span>
        <b>
          {formatSize(used)} / {formatSize(max)}
        </b>
      </span>
      <Bar used={used} max={max} />
    </button>
  )
}

/** Détail dans les réglages. */
export function StorageDetails() {
  const storage = useBoard((s) => s.storage)
  const online = useBoard((s) => !!s.account) && cloudEnabled
  if (!storage) return <p className="dialog-msg">Calcul en cours…</p>
  const total = storage.total ?? storage.mine ?? 0
  return (
    <div className="storage-details">
      {online && (
        <div className="storage-item">
          <div className="storage-line">
            <span>Fichiers en ligne (offre gratuite)</span>
            <b>
              {formatSize(total)} / {formatSize(STORAGE_QUOTA)}
            </b>
          </div>
          <Bar used={total} max={STORAGE_QUOTA} />
          <small>
            {storage.estimated
              ? 'Estimation à partir des fichiers de vos tableaux.'
              : `Partagé par tous les comptes du projet, dont ${formatSize(storage.mine ?? 0)} pour vos tableaux.`}
          </small>
        </div>
      )}
      {storage.device && storage.device.quota > 0 && (
        <div className="storage-item">
          <div className="storage-line">
            <span>Sur cet appareil</span>
            <b>
              {formatSize(storage.device.usage)} / {formatSize(storage.device.quota)}
            </b>
          </div>
          <Bar used={storage.device.usage} max={storage.device.quota} />
          <small>Copie locale des tableaux et fichiers, pour un accès rapide et hors connexion.</small>
        </div>
      )}
      <small className="storage-tip">Supprimer des fichiers (images, PDF, vidéos…) libère de la place. Le texte des tableaux ne pèse presque rien.</small>
    </div>
  )
}
