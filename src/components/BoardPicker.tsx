import { useEffect, useRef, useState } from 'react'
import { createBoard, goBackBoard } from '../boards'
import { createBoardLink, useBoard } from '../store'
import { normalize, timeAgo } from '../utils'
import { IconClose, IconLeft, IconPlus, IconSearch } from './Icons'
import { cls } from './common'

/** Choisir le tableau vers lequel poser un raccourci (ou en créer un nouveau). */
export function BoardPicker() {
  const at = useBoard((s) => s.boardPicker)
  const boards = useBoard((s) => s.boards)
  const currentId = useBoard((s) => s.boardId)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const busy = useRef(false)

  useEffect(() => {
    setQuery('')
    setCreating(false)
    setNewName('')
    busy.current = false
  }, [at])

  if (!at) return null
  const close = () => useBoard.setState({ boardPicker: null })
  const pick = (id: string, title: string) => {
    createBoardLink(at, id, title)
    close()
  }
  const createAndLink = async () => {
    if (busy.current) return // double clic sur « Créer » : un seul tableau
    busy.current = true
    const title = newName.trim() || 'Nouveau tableau'
    const id = await createBoard(title, undefined, false)
    pick(id, title)
  }
  const list = boards.filter((b) => b.id !== currentId && normalize(b.title || 'Sans titre').includes(normalize(query.trim())))

  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog-md board-picker" role="dialog" aria-label="Ajouter un tableau" onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
        <div className="card-top">
          <h2>Ajouter un tableau</h2>
          <button className="icon-btn" onClick={close} aria-label="Fermer">
            <IconClose />
          </button>
        </div>
        <p className="dialog-msg">Un clic sur la tuile ouvrira ce tableau ; le bouton ‹ en haut à gauche ramène ici.</p>

        {creating ? (
          <div className="share-row">
            <input
              autoFocus
              className="field"
              value={newName}
              placeholder="Nom du nouveau tableau (ex. Entreprise A)"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && createAndLink()}
            />
            <button className="btn primary" onClick={createAndLink}>
              Créer
            </button>
          </div>
        ) : (
          <>
            <label className="sb-search picker-search">
              <IconSearch width={14} height={14} />
              <input autoFocus value={query} placeholder="Chercher un tableau" onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="picker-list">
              <button className="picker-row picker-new" onClick={() => setCreating(true)}>
                <span className="picker-icon">
                  <IconPlus />
                </span>
                <span className="picker-text">
                  <b>Nouveau tableau…</b>
                  <small>Créer un tableau et poser son raccourci ici</small>
                </span>
              </button>
              {list.map((b) => (
                <button key={b.id} className="picker-row" onClick={() => pick(b.id, b.title)}>
                  <span className="picker-icon emoji">{b.icon}</span>
                  <span className="picker-text">
                    <b>{b.title || 'Sans titre'}</b>
                    <small>
                      {b.count ? `${b.count} élém.` : 'Vide'} · {timeAgo(b.updatedAt)}
                    </small>
                  </span>
                </button>
              ))}
              {!list.length && query && <p className="dialog-msg">Aucun tableau ne correspond.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** « ‹ Travail » : revenir au tableau qui contenait le raccourci. */
export function BackButton() {
  const prev = useBoard((s) => {
    const id = s.boardTrail[s.boardTrail.length - 1]
    return id ? s.boards.find((b) => b.id === id) : undefined
  })
  if (!prev) return null
  return (
    <button className={cls('back-btn')} onClick={() => goBackBoard()} title={`Revenir à « ${prev.title || 'Sans titre'} » (⌘ ↑)`}>
      <IconLeft width={14} height={14} />
      <span className="back-emoji">{prev.icon}</span>
      <span className="back-title">{prev.title || 'Sans titre'}</span>
    </button>
  )
}
