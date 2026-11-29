import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { exportBoards, importBackup } from '../backup'
import { buildBoardTree, type TreeRow } from '../boardTree'
import { BOARD_ICONS, createBoard, deleteBoards, duplicateBoards, renameBoard, setBoardIcon, switchBoard } from '../boards'
import { boardJustDragged, onBoardRowPointerDown, pickFiles, placeBoardLink } from '../interactions'
import { askText, confirmDialog, openMenu, readPref, setSidebar, useBoard, writePref } from '../store'
import type { BoardData, BoardMeta } from '../types'
import { boardLinksOf, normalize, timeAgo } from '../utils'
import {
  IconCheck,
  IconChevron,
  IconClose,
  IconCopy,
  IconDownload,
  IconPlus,
  IconSearch,
  IconSidebar,
  IconTrash,
  IconUpload,
  IconUsers,
  IconGear,
} from './Icons'
import { AccountSection } from './CloudUI'
import { StorageGauge } from './Storage'
import { Chip, Collapse, InlineInput, cls } from './common'

/** Tableaux repliés dans l'arborescence (préférence de cet appareil) */
const COLLAPSED_KEY = 'tableau:sb-collapsed'
/** Décalage par niveau de l'arborescence */
const INDENT = 16

let memoData: BoardData | null = null
let memoLinks: Record<string, number> = {}
/** Raccourcis du tableau ouvert, recalculés seulement quand son contenu change */
function liveLinks(d: BoardData) {
  if (d !== memoData) {
    memoData = d
    memoLinks = boardLinksOf(d)
  }
  return memoLinks
}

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
  const trail = useBoard((s) => s.boardTrail)
  const currentLinks = useBoard(useShallow((s) => liveLinks(s.data)))
  const [query, setQuery] = useState('')
  /** ligne en cours de renommage (chemin dans l'arborescence) */
  const [renaming, setRenaming] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(readPref<string[]>(COLLAPSED_KEY, [])))
  const anchor = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const titleOf = (b: BoardMeta) => (b.id === boardId ? currentTitle : b.title) || 'Sans titre'
  const tree = useMemo(
    () => buildBoardTree(boards, (b) => (b.id === boardId ? currentLinks : (b.links ?? {})), titleOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boards, boardId, currentLinks, currentTitle],
  )
  // Ligne du tableau ouvert : celle du chemin suivi (‹ retour), sinon sa place principale
  const exactKey = [...trail, boardId].join('/')
  const currentKey = tree.byKey.has(exactKey) ? exactKey : tree.primaryKey.get(boardId)

  const saveCollapsed = (next: Set<string>) => {
    setCollapsed(next)
    writePref(COLLAPSED_KEY, [...next])
  }
  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    saveCollapsed(next)
  }

  // Le tableau ouvert est toujours visible : on déplie ce qui le contient, puis on le fait défiler à l'écran
  useEffect(() => {
    if (!open || !currentKey) return
    const row = tree.byKey.get(currentKey)
    const hidden = row?.path.filter((p) => collapsed.has(p)) ?? []
    if (hidden.length) {
      const next = new Set(collapsed)
      hidden.forEach((p) => next.delete(p))
      saveCollapsed(next)
    }
    const t = window.setTimeout(
      () => listRef.current?.querySelector('.sb-row.current')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      hidden.length ? 380 : 60,
    )
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentKey])

  if (!open) return null

  const byId = new Map(boards.map((b) => [b.id, b]))
  const titleById = (id: string) => {
    const b = byId.get(id)
    return b ? titleOf(b) : ''
  }
  const q = normalize(query.trim())
  const searching = q.length > 0
  const matches = searching ? boards.filter((b) => normalize(titleOf(b)).includes(q)) : []
  /** ordre affiché (pour la sélection Maj + clic) */
  const visibleIds = searching
    ? matches.map((b) => b.id)
    : [...new Set(tree.rows.filter((r) => !r.path.some((p) => collapsed.has(p))).map((r) => r.id))]
  const multi = selecting || selection.length > 0
  const setSelection = (ids: string[]) => useBoard.setState({ boardSelection: ids })

  const onRowClick = (e: React.MouseEvent, id: string, path: string[]) => {
    if (boardJustDragged()) return
    if (e.metaKey || e.ctrlKey || (multi && !e.shiftKey)) {
      setSelection(selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id])
      anchor.current = id
      return
    }
    if (e.shiftKey) {
      const ids = visibleIds
      const a = ids.indexOf(anchor.current ?? boardId)
      const b = ids.indexOf(id)
      const [from, to] = a < b ? [a, b] : [b, a]
      setSelection(ids.slice(Math.max(0, from), to + 1))
      return
    }
    anchor.current = id
    // Ouvert depuis l'arborescence : le bouton ‹ remonte au tableau qui le contient
    switchBoard(id, { trail: path })
    if (window.innerWidth < 760) setSidebar(false)
  }

  const rowMenu = (e: React.MouseEvent, b: BoardMeta, rowKey: string) => {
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
      { label: 'Renommer', action: () => setRenaming(rowKey) },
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

  const renderRow = (b: BoardMeta, row: { key: string; path: string[]; kids: number; open: boolean; current: boolean }) => {
    const { key, path, current } = row
    const depth = path.length
    const checked = selection.includes(b.id)
    const count = b.id === boardId ? currentCount : b.count
    // En recherche (liste à plat) : on rappelle où le tableau est rangé
    const parent = searching ? tree.parents.get(b.id)?.[0] : undefined
    return (
      <div
        key={key}
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={current}
        aria-expanded={row.kids ? row.open : undefined}
        className={cls('sb-row', { current, checked })}
        onClick={(e) => renaming !== key && onRowClick(e, b.id, path)}
        onPointerDown={(e) => renaming !== key && b.id !== boardId && onBoardRowPointerDown(e, b.id)}
        title={b.id === boardId ? undefined : 'Glissez sur le tableau pour y poser un raccourci'}
        onDoubleClick={() => setRenaming(key)}
        onContextMenu={(e) => rowMenu(e, b, key)}
      >
        {multi && <span className={cls('sb-check', { on: checked })}>{checked && <IconCheck width={11} height={11} strokeWidth={2.4} />}</span>}
        {!searching &&
          tree.nested &&
          (row.kids ? (
            <button
              className={cls('sb-chev', { open: row.open })}
              style={depth ? { marginLeft: depth * INDENT } : undefined}
              aria-label={row.open ? 'Replier' : 'Déplier'}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                toggle(b.id)
              }}
            >
              <IconChevron width={11} height={11} strokeWidth={2.2} />
            </button>
          ) : (
            <span className="sb-chev-space" style={depth ? { marginLeft: depth * INDENT } : undefined} />
          ))}
        <span className="sb-icon">{b.icon}</span>
        <span className="sb-text">
          {renaming === key ? (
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
            {parent && <span className="sb-in">dans {titleById(parent)} · </span>}
            {count || 'Vide'}
            {count ? ' élém.' : ''} · {timeAgo(b.updatedAt)}
          </span>
        </span>
      </div>
    )
  }

  /** Un tableau et, dessous, ceux qu'il contient (dépliables) */
  const renderBranch = (row: TreeRow): React.ReactNode => {
    const b = byId.get(row.id)
    if (!b) return null
    const open = row.kids.length > 0 && !collapsed.has(row.id)
    return (
      <Fragment key={row.key}>
        {renderRow(b, { key: row.key, path: row.path, kids: row.kids.length, open, current: row.key === currentKey })}
        {row.kids.length > 0 && (
          <Collapse open={open}>
            <div className="sb-kids" role="group" style={{ '--depth': row.path.length } as React.CSSProperties}>
              {row.kids.map((c) => {
                const child = tree.byKey.get(`${row.key}/${c}`)
                return child ? renderBranch(child) : null
              })}
            </div>
          </Collapse>
        )}
      </Fragment>
    )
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

      <div ref={listRef} className={cls('sb-list', { selecting: multi })} role="tree" aria-multiselectable>
        {searching ? matches.map((b) => renderRow(b, { key: b.id, path: [], kids: 0, open: false, current: b.id === boardId })) : tree.rows.filter((r) => !r.path.length).map(renderBranch)}
        {searching && !matches.length && <div className="sb-empty">Aucun tableau ne correspond.</div>}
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
