import { useRef, useState } from 'react'
import { exportBoards, importBackup } from '../backup'
import { BOARD_ICONS, createBoard, deleteBoards, duplicateBoards, renameBoard, setBoardIcon, switchBoard } from '../boards'
import { boardJustDragged, onBoardRowPointerDown, pickFiles, placeBoardLink } from '../interactions'
import { askText, confirmDialog, openMenu, setSidebar, useBoard } from '../store'
import type { BoardMeta } from '../types'
import { normalize, timeAgo } from '../utils'
import { IconCheck, IconClose, IconCopy, IconDownload, IconPlus, IconSearch, IconSidebar, IconTrash, IconUpload, IconUsers, IconGear } from './Icons'
import { AccountSection } from './CloudUI'
import { StorageGauge } from './Storage'
import { Chip, InlineInput, cls } from './common'

function askDelete(ids: string[], titleOf: (id: string) => string) {
  const one = ids.length === 1
  confirmDialog(
    one ? `Supprimer « ${titleOf(ids[0])} » ?` : `Supprimer ${ids.length} tableaux ?`,
    one
      ? 'Le tableau et tout son contenu seront supprimés définitivement.'
      : 'Ces tableaux et tout leur contenu seront supprimés définitivement.',
    'Supprimer',
    () => deleteBoards(ids),
  )
}

function askLeave(id: string, titleOf: (id: string) => string) {
  confirmDialog(
    `Quitter « ${titleOf(id)} » ?`,
    'Le tableau disparaîtra de votre liste. Vous pourrez le rejoindre à nouveau avec son lien de partage.',
    'Quitter',
    () => deleteBoards([id]),
  )
}

export function Sidebar() {
  const open = useBoard((s) => s.sidebarOpen)
  const boards = useBoard((s) => s.boards)
  const boardId = useBoard((s) => s.boardId)
  const currentTitle = useBoard((s) => s.data.title)
  const currentCount = useBoard((s) => Object.keys(s.data.nodes).length)
  const selection = useBoard((s) => s.boardSelection)
  const labels = useBoard((s) => s.labels)
  const tagFilter = useBoard((s) => s.tagFilter)
  const me = useBoard((s) => s.account?.id)
  const [query, setQuery] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const anchor = useRef<string | null>(null)

  if (!open) return null

  const titleOf = (b: BoardMeta) => (b.id === boardId ? currentTitle : b.title) || 'Sans titre'
  const titleById = (id: string) => {
    const b = boards.find((x) => x.id === id)
    return b ? titleOf(b) : ''
  }
  const list = boards.filter((b) => normalize(titleOf(b)).includes(normalize(query.trim())))
  const multi = selecting || selection.length > 0
  const setSelection = (ids: string[]) => useBoard.setState({ boardSelection: ids })

  const onRowClick = (e: React.MouseEvent, id: string) => {
    if (boardJustDragged()) return
    if (e.metaKey || e.ctrlKey || (multi && !e.shiftKey)) {
      setSelection(selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id])
      anchor.current = id
      return
    }
    if (e.shiftKey) {
      const ids = list.map((b) => b.id)
      const a = ids.indexOf(anchor.current ?? boardId)
      const b = ids.indexOf(id)
      const [from, to] = a < b ? [a, b] : [b, a]
      setSelection(ids.slice(Math.max(0, from), to + 1))
      return
    }
    anchor.current = id
    switchBoard(id)
    if (window.innerWidth < 760) setSidebar(false)
  }

  const rowMenu = (e: React.MouseEvent, b: BoardMeta) => {
    e.preventDefault()
    const ids = selection.includes(b.id) && selection.length > 1 ? selection : [b.id]
    if (ids.length > 1) {
      openMenu(e.clientX, e.clientY, [
        { heading: `${ids.length} tableaux` },
        { label: 'Dupliquer', action: () => duplicateBoards(ids) },
        { label: 'Exporter', action: () => exportBoards(ids) },
        'sep',
        { label: 'Supprimer', danger: true, action: () => askDelete(ids, titleById) },
      ])
      return
    }
    const guest = !!(b.owner && me && b.owner !== me)
    openMenu(e.clientX, e.clientY, [
      { label: 'Ouvrir', action: () => switchBoard(b.id) },
      ...(b.id !== boardId
        ? [
            {
              label: 'Poser sur le tableau ouvert',
              action: () => {
                placeBoardLink(b.id, null)
                if (window.innerWidth < 760) setSidebar(false)
              },
            },
          ]
        : []),
      ...(me ? [{ label: 'Partager…', action: () => useBoard.setState({ shareOpen: b.id }) }] : []),
      { label: 'Renommer', action: () => setRenaming(b.id) },
      { label: 'Dupliquer', action: () => duplicateBoards([b.id]) },
      { label: 'Exporter…', action: () => exportBoards([b.id]) },
      'sep',
      { heading: 'Icône' },
      {
        swatches: BOARD_ICONS.map((i) => ({ id: i, title: i, emoji: i })),
        value: b.icon,
        onPick: (icon) => setBoardIcon(b.id, icon),
      },
      'sep',
      guest
        ? { label: 'Quitter ce tableau partagé', danger: true, action: () => askLeave(b.id, titleById) }
        : { label: 'Supprimer', danger: true, action: () => askDelete([b.id], titleById) },
    ])
  }

  // Sur téléphone : glisser vers la gauche pour replier le menu
  const onSwipeStart = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return
    const x0 = e.clientX
    const y0 = e.clientY
    const move = (ev: PointerEvent) => {
      if (ev.clientX - x0 < -60 && Math.abs(ev.clientY - y0) < 50) {
        setSidebar(false)
        stopSwipe()
      }
    }
    const stopSwipe = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stopSwipe)
      window.removeEventListener('pointercancel', stopSwipe)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stopSwipe)
    window.addEventListener('pointercancel', stopSwipe)
  }

  return (
    <>
    <div className="sb-backdrop ui-layer" onClick={() => setSidebar(false)} aria-hidden />
    <aside className="sidebar ui-layer" aria-label="Tableaux" onPointerDown={onSwipeStart}>
      <div className="sb-head">
        <button className="icon-btn only-desktop" onClick={() => setSidebar(false)} title="Masquer (⌘ B)">
          <IconSidebar />
        </button>
        <span className="sb-title">Tableaux</span>
        <button
          className={cls('sb-text-btn', { active: multi })}
          onClick={() => {
            if (multi) {
              setSelecting(false)
              setSelection([])
            } else setSelecting(true)
          }}
        >
          {multi ? 'Terminé' : 'Sélectionner'}
        </button>
        <button
          className="icon-btn"
          title="Nouveau tableau"
          onClick={() =>
            askText('Nouveau tableau', { placeholder: 'Nom du tableau', confirmLabel: 'Créer' }, (name) => createBoard(name.trim()))
          }
        >
          <IconPlus />
        </button>
        <button className="icon-btn only-mobile sb-close" onClick={() => setSidebar(false)} aria-label="Replier le menu">
          <IconClose />
        </button>
      </div>

      <label className="sb-search">
        <IconSearch width={14} height={14} />
        <input value={query} placeholder="Filtrer les tableaux" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        {query && (
          <button className="icon-btn xs" onClick={() => setQuery('')} aria-label="Effacer">
            <IconClose width={11} height={11} />
          </button>
        )}
      </label>

      <div className="sb-list" role="listbox" aria-multiselectable>
        {list.map((b) => {
          const current = b.id === boardId
          const checked = selection.includes(b.id)
          return (
            <div
              key={b.id}
              role="option"
              aria-selected={current}
              className={cls('sb-row', { current, checked })}
              onClick={(e) => renaming !== b.id && onRowClick(e, b.id)}
              onPointerDown={(e) => renaming !== b.id && !current && onBoardRowPointerDown(e, b.id)}
              title={current ? undefined : 'Glissez sur le tableau pour y poser un raccourci'}
              onDoubleClick={() => setRenaming(b.id)}
              onContextMenu={(e) => rowMenu(e, b)}
            >
              {multi && <span className={cls('sb-check', { on: checked })}>{checked && <IconCheck width={11} height={11} strokeWidth={2.4} />}</span>}
              <span className="sb-icon">{b.icon}</span>
              <span className="sb-text">
                {renaming === b.id ? (
                  <InlineInput
                    value={titleOf(b) === 'Sans titre' ? '' : titleOf(b)}
                    placeholder="Nom du tableau"
                    className="sb-rename"
                    onDone={(v) => {
                      setRenaming(null)
                      if (v !== null) renameBoard(b.id, v)
                    }}
                  />
                ) : (
                  <span className="sb-name">{titleOf(b)}</span>
                )}
                <span className="sb-meta">
                  {(b.shared || (b.owner && me && b.owner !== me)) && <IconUsers width={11} height={11} className="sb-shared" />}
                  {(current ? currentCount : b.count) || 'Vide'}
                  {(current ? currentCount : b.count) ? ' élém.' : ''} · {timeAgo(b.updatedAt)}
                </span>
              </span>
            </div>
          )
        })}
        {!list.length && <div className="sb-empty">Aucun tableau ne correspond.</div>}
      </div>

      {multi && (
        <div className="sb-actions">
          <span className="sb-count">{selection.length ? `${selection.length} sélectionné${selection.length > 1 ? 's' : ''}` : 'Aucune sélection'}</span>
          <button className="icon-btn" disabled={!selection.length} title="Dupliquer" onClick={() => duplicateBoards(selection)}>
            <IconCopy />
          </button>
          <button className="icon-btn" disabled={!selection.length} title="Exporter" onClick={() => exportBoards(selection)}>
            <IconDownload />
          </button>
          <button className="icon-btn danger" disabled={!selection.length} title="Supprimer" onClick={() => askDelete(selection, titleById)}>
            <IconTrash />
          </button>
        </div>
      )}

      <div className="sb-section">
        <div className="sb-section-head">
          <span>Étiquettes</span>
          <button className="sb-text-btn" onClick={() => useBoard.setState({ labelManager: true })}>
            Gérer
          </button>
        </div>
        <div className="sb-chips">
          {labels.map((l) => (
            <Chip
              key={l.id}
              label={l}
              active={tagFilter === l.id}
              onClick={() => useBoard.setState({ tagFilter: tagFilter === l.id ? null : l.id })}
            />
          ))}
        </div>
        <div className="sb-hint">Cliquez une étiquette pour la mettre en évidence sur le tableau.</div>

      </div>

      <StorageGauge />
      <AccountSection />

      <div className="sb-foot">
        <button className="sb-foot-btn" onClick={() => useBoard.setState({ searchOpen: true })}>
          <IconSearch width={14} height={14} />
          Rechercher partout
          <kbd>⌘K</kbd>
        </button>
        <button className="sb-foot-btn" onClick={() => useBoard.setState({ settingsOpen: true })}>
          <IconGear width={14} height={14} />
          Réglages
          <kbd>⌘,</kbd>
        </button>
        <button className="sb-foot-btn" onClick={() => exportBoards([boardId])}>
          <IconDownload width={14} height={14} />
          Exporter ce tableau
        </button>
        <button className="sb-foot-btn" onClick={() => pickFiles((f) => f[0] && importBackup(f[0]), '.json,application/json')}>
          <IconUpload width={14} height={14} />
          Importer une sauvegarde…
        </button>
      </div>
    </aside>
    </>
  )
}
