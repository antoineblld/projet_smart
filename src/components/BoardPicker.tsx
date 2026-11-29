import { useEffect, useRef, useState } from 'react'
import { treeDescendants } from '../boardTree'
import { canNest, createBoard, currentBoardTree, goBackBoard, nestBoards } from '../boards'
import { createBoardLink, useBoard } from '../store'
import { normalize, timeAgo } from '../utils'
import { IconCheck, IconClose, IconLayers, IconLeft, IconPlus, IconSearch } from './Icons'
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

/** « Ranger dans… » : choisir le tableau qui contiendra ceux-ci (au doigt, sans avoir à glisser). */
export function NestPicker() {
  const picker = useBoard((s) => s.nestPicker)
  const boards = useBoard((s) => s.boards)
  const currentId = useBoard((s) => s.boardId)
  const currentTitle = useBoard((s) => s.data.title)
  const currentCount = useBoard((s) => Object.keys(s.data.nodes).length)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const busy = useRef(false)

  useEffect(() => {
    setQuery('')
    setCreating(false)
    setNewName('')
    busy.current = false
  }, [picker])

  if (!picker) return null
  const { moves } = picker
  const close = () => useBoard.setState({ nestPicker: null })
  const titleOf = (id: string) => (id === currentId ? currentTitle : boards.find((b) => b.id === id)?.title) || 'Sans titre'
  const tree = currentBoardTree()
  const pick = (to: string | null) => {
    close()
    nestBoards(moves, to)
  }
  const createAndNest = async () => {
    if (busy.current) return // double clic sur « Créer » : un seul tableau
    busy.current = true
    const id = await createBoard(newName.trim() || 'Nouveau tableau', undefined, false)
    pick(id)
  }

  // On ne propose ni ces tableaux ni ceux qu'ils contiennent (ce serait une boucle)
  const hidden = new Set(moves.flatMap((m) => [m.id, ...treeDescendants(tree, m.id)]))
  const q = normalize(query.trim())
  const rows = q
    ? boards.filter((b) => normalize(titleOf(b.id)).includes(q)).map((b) => ({ id: b.id, depth: 0 }))
    : tree.rows.filter((r) => r.primary).map((r) => ({ id: r.id, depth: r.path.length }))
  const list = rows.filter((r) => !hidden.has(r.id))
  const froms = [...new Set(moves.map((m) => m.from))]
  const nested = froms.some((f) => f !== null)
  const one = moves.length === 1
  const name = one ? `« ${titleOf(moves[0].id)} »` : `${moves.length} tableaux`

  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog-md board-picker" role="dialog" aria-label="Ranger dans un tableau" onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())}>
        <div className="card-top">
          <h2 className="picker-title">Ranger {name} dans…</h2>
          <button className="icon-btn" onClick={close} aria-label="Fermer">
            <IconClose />
          </button>
        </div>
        <p className="dialog-msg">
          {one ? 'Sa tuile quitte' : 'Leurs tuiles quittent'}{' '}
          {nested ? (froms.length === 1 && froms[0] ? `« ${titleOf(froms[0])} »` : 'leur tableau actuel') : 'le premier niveau'}{' '}
          {one ? 'et va' : 'et vont'} dans le tableau choisi : {one ? 'il apparaît' : 'ils apparaissent'} dessous dans le menu.
        </p>

        {creating ? (
          <div className="share-row">
            <input
              autoFocus
              className="field"
              value={newName}
              placeholder="Nom du nouveau tableau (ex. Clients)"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && createAndNest()}
            />
            <button className="btn primary" onClick={createAndNest}>
              Créer
            </button>
          </div>
        ) : (
          <>
            <label className="sb-search picker-search">
              <IconSearch width={14} height={14} />
              <input value={query} placeholder="Chercher un tableau" onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="picker-list">
              {nested && !q && (
                <button className="picker-row picker-top" onClick={() => pick(null)}>
                  <span className="picker-icon">
                    <IconLayers />
                  </span>
                  <span className="picker-text">
                    <b>Premier niveau</b>
                    <small>{one ? 'Rangé nulle part, en haut de la liste' : 'Rangés nulle part, en haut de la liste'}</small>
                  </span>
                </button>
              )}
              {!q && (
                <button className="picker-row picker-new" onClick={() => setCreating(true)}>
                  <span className="picker-icon">
                    <IconPlus />
                  </span>
                  <span className="picker-text">
                    <b>Nouveau tableau…</b>
                    <small>Créer un tableau et {one ? 'le' : 'les'} ranger dedans</small>
                  </span>
                </button>
              )}
              {list.map((r) => {
                const b = boards.find((x) => x.id === r.id)
                if (!b) return null
                const here = !moves.some((m) => canNest(tree, m, r.id))
                const count = b.id === currentId ? currentCount : b.count
                return (
                  <button
                    key={r.id}
                    className={cls('picker-row', { here })}
                    disabled={here}
                    style={r.depth ? { paddingLeft: 10 + r.depth * 18 } : undefined}
                    onClick={() => pick(r.id)}
                  >
                    <span className="picker-icon emoji">{b.icon}</span>
                    <span className="picker-text">
                      <b>{titleOf(b.id)}</b>
                      <small>{here ? 'Déjà rangé ici' : `${count ? `${count} élém.` : 'Vide'} · ${timeAgo(b.updatedAt)}`}</small>
                    </span>
                    {here && <IconCheck className="picker-here" width={14} height={14} />}
                  </button>
                )
              })}
              {!list.length && q && <p className="dialog-msg">Aucun tableau ne correspond.</p>}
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
