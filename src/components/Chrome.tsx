import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { addItems, importAt } from '../interactions'
import { BackButton } from './BoardPicker'
import {
  closeMenu,
  createCalendar,
  createChecklist,
  createFolder,
  createKanban,
  createNote,
  createPage,
  freeSpot,
  hideToast,
  openMenu,
  setSidebar,
  setTitle,
  undo,
  useBoard,
  viewportCenterWorld,
} from '../store'
import { CHECKLIST_W, ICON_H, ICON_W, NOTE_W, PAGE_W, bodyRect, displayName, zoomAround } from '../utils'
import {
  IconSelect,
  IconCalendar,
  IconChecklist,
  IconClose,
  IconFit,
  IconFolderPlus,
  IconKanban,
  IconMinus,
  IconNote,
  IconPage,
  IconPlus,
  IconSearch,
  IconSidebar,
  IconUpload,
  MiniBoard,
} from './Icons'
import { Presence } from './CloudUI'
import { RowIcon } from './FolderPanel'
import { cls } from './common'

// ---------- Titre du tableau ----------

export function TitleBar() {
  const title = useBoard((s) => s.data.title)
  const sidebarOpen = useBoard((s) => s.sidebarOpen)
  const icon = useBoard((s) => s.boards.find((b) => b.id === s.boardId)?.icon ?? '📋')
  const [value, setValue] = useState(title)
  const mirror = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(120)

  useEffect(() => setValue(title), [title])
  useLayoutEffect(() => {
    if (mirror.current) setWidth(Math.min(520, mirror.current.offsetWidth + 6))
  }, [value])

  return (
    <div className={cls('titlebar ui-layer', { shifted: sidebarOpen })}>
      {!sidebarOpen && (
        <button className="icon-btn" onClick={() => setSidebar(true)} title="Afficher les tableaux (⌘ B)">
          <IconSidebar />
        </button>
      )}
      <BackButton />
      <span className="title-icon" aria-hidden>
        {icon}
      </span>
      <span ref={mirror} className="title-mirror" aria-hidden>
        {value || 'Sans titre'}
      </span>
      <input
        className="title-input"
        style={{ width }}
        value={value}
        placeholder="Sans titre"
        spellCheck={false}
        aria-label="Titre du tableau"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => setTitle(value.trim())}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setValue(title)
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur())
          }
        }}
      />
    </div>
  )
}

// ---------- En haut à droite : recherche et filtre ----------

export function TopRight() {
  const tag = useBoard((s) => s.labels.find((l) => l.id === s.tagFilter))
  return (
    <div className="topright ui-layer">
      {tag && (
        <span className="filter-pill">
          <span className="tag-dot" style={{ background: tag.color }} />
          {tag.name}
          <button className="icon-btn xs" onClick={() => useBoard.setState({ tagFilter: null })} title="Retirer le filtre">
            <IconClose width={12} height={12} />
          </button>
        </span>
      )}
      <Presence />
      <button className="search-btn" onClick={() => useBoard.setState({ searchOpen: true })}>
        <IconSearch />
        <span>Rechercher</span>
        <kbd>⌘K</kbd>
      </button>
    </div>
  )
}

// ---------- Barre d'outils ----------

export function Toolbar() {
  const shifted = useBoard((s) => s.sidebarOpen)
  const selectMode = useBoard((s) => s.selectMode)
  const center = () => viewportCenterWorld()
  const at = (w: number, h: number) => {
    const c = center()
    return freeSpot({ x: c.x - w / 2, y: c.y - h / 2 }, w, h)
  }
  return (
    <div className={cls('toolbar ui-layer', { shifted })}>
      <button className="tool" onClick={() => createFolder(at(ICON_W, ICON_H + 36))} title="Nouveau dossier">
        <IconFolderPlus />
        <span>Dossier</span>
      </button>
      <button className="tool" onClick={() => createNote(at(NOTE_W, 100))} title="Nouvelle note">
        <IconNote />
        <span>Note</span>
      </button>
      <button className="tool" onClick={() => createPage(at(PAGE_W, 190))} title="Nouveau document (façon Notion)">
        <IconPage />
        <span>Document</span>
      </button>
      <button className="tool" onClick={() => createKanban(at(780, 260))} title="Nouveau Kanban">
        <IconKanban />
        <span>Kanban</span>
      </button>
      <button className="tool" onClick={() => createChecklist(at(CHECKLIST_W, 150))} title="Nouvelle liste de tâches">
        <IconChecklist />
        <span>Liste</span>
      </button>
      <button className="tool" onClick={() => createCalendar(at(840, 660))} title="Nouveau calendrier">
        <IconCalendar />
        <span>Calendrier</span>
      </button>
      <button
        className="tool"
        title="Plus d'éléments"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const c = center()
          openMenu(r.left, r.top - 8, [{ heading: 'Ajouter' }, ...addItems(c, true).slice(6)], true)
        }}
      >
        <IconPlus />
        <span>Plus</span>
      </button>
      <span className="tool-sep" />
      <button
        className={cls('tool', { active: selectMode })}
        onClick={() => useBoard.setState({ selectMode: !selectMode })}
        title="Sélectionner plusieurs éléments (ou clic droit glissé, ou Maj + glisser)"
      >
        <IconSelect />
        <span>Sélection</span>
      </button>
      <button className="tool" onClick={() => importAt(at(ICON_W, ICON_H + 36))} title="Importer des fichiers">
        <IconUpload />
        <span>Importer</span>
      </button>
    </div>
  )
}

// ---------- Zoom ----------

export function fitToContent() {
  const s = useBoard.getState()
  const roots = Object.values(s.data.nodes).filter((n) => n.parentId === null)
  if (!roots.length) return useBoard.setState({ viewport: { x: 80, y: 90, zoom: 1 } })
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const n of roots) {
    const r = bodyRect(n, s.sizes)
    x0 = Math.min(x0, r.x)
    y0 = Math.min(y0, r.y)
    x1 = Math.max(x1, r.x + r.w)
    y1 = Math.max(y1, r.y + r.h + 40)
  }
  const left = s.sidebarOpen ? 280 : 0
  const W = window.innerWidth - left
  const H = window.innerHeight
  const zoom = Math.max(0.15, Math.min(1, (W - 160) / (x1 - x0), (H - 220) / (y1 - y0)))
  useBoard.setState({
    viewport: { zoom, x: left + W / 2 - ((x0 + x1) / 2) * zoom, y: H / 2 - ((y0 + y1) / 2) * zoom },
  })
}

export function zoomBy(factor: number) {
  const vp = useBoard.getState().viewport
  useBoard.setState({ viewport: zoomAround(vp, vp.zoom * factor, window.innerWidth / 2, window.innerHeight / 2) })
}

export function ZoomControls() {
  const zoom = useBoard((s) => s.viewport.zoom)
  return (
    <div className="zoom ui-layer">
      <button className="icon-btn" onClick={() => zoomBy(1 / 1.2)} title="Zoom arrière (⌘ −)">
        <IconMinus />
      </button>
      <button className="zoom-value" onClick={() => zoomBy(1 / zoom)} title="Revenir à 100 % (⌘ 0)">
        {Math.round(zoom * 100)} %
      </button>
      <button className="icon-btn" onClick={() => zoomBy(1.2)} title="Zoom avant (⌘ +)">
        <IconPlus />
      </button>
      <span className="tool-sep" />
      <button className="icon-btn" onClick={fitToContent} title="Tout afficher (⇧ 1)">
        <IconFit />
      </button>
    </div>
  )
}

// ---------- Menu contextuel ----------

export function ContextMenu() {
  const menu = useBoard((s) => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null)
    const r = ref.current.getBoundingClientRect()
    const y = menu.above ? menu.y - r.height : menu.y
    setPos({
      x: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeMenu()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', closeMenu)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', closeMenu)
    }
  }, [menu])

  if (!menu) return null
  return (
    <div
      ref={ref}
      className="menu ui-layer"
      style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
      role="menu"
    >
      {menu.items.map((it, i) => {
        if (it === 'sep') return i > 0 ? <div key={i} className="menu-sep" /> : null
        if ('heading' in it)
          return (
            <div key={i} className="menu-heading">
              {it.heading}
            </div>
          )
        if ('swatches' in it)
          return (
            <div key={i} className="menu-swatches">
              {it.swatches.map((sw) => (
                <button
                  key={sw.id}
                  className={cls('swatch', { active: it.value === sw.id, emoji: !!sw.emoji, none: sw.id === 'none' })}
                  style={sw.color ? { background: sw.color } : undefined}
                  title={sw.title}
                  onClick={() => {
                    closeMenu()
                    it.onPick(sw.id)
                  }}
                >
                  {sw.emoji}
                </button>
              ))}
            </div>
          )
        return (
          <button
            key={i}
            role="menuitem"
            className={cls('menu-item', { danger: !!it.danger })}
            disabled={it.disabled}
            onClick={() => {
              closeMenu()
              it.action()
            }}
          >
            <span>{it.label}</span>
            {it.shortcut && <kbd>{it.shortcut}</kbd>}
          </button>
        )
      })}
    </div>
  )
}

// ---------- Notification ----------

export function Toast() {
  const toast = useBoard((s) => s.toast)
  if (!toast) return null
  return (
    <div className="toast ui-layer" key={toast.id} role="status">
      <span>{toast.message}</span>
      {toast.undo && (
        <button
          onClick={() => {
            if (toast.onUndo) toast.onUndo()
            else undo()
            hideToast()
          }}
        >
          Annuler
        </button>
      )}
    </div>
  )
}

// ---------- Fantômes pendant un glisser ----------

export function DragGhost() {
  const boardDrag = useBoard((s) => s.boardDrag)
  const dragged = useBoard((s) => (s.boardDrag ? s.boards.find((b) => b.id === s.boardDrag!.id) : undefined))
  const drag = useBoard((s) => s.rowDrag)
  const first = useBoard((s) => (s.rowDrag ? s.data.nodes[s.rowDrag.ids[0]] : undefined))
  const card = useBoard((s) => {
    const cd = s.cardDrag
    if (!cd) return null
    const k = s.data.nodes[cd.kanbanId]
    if (k?.kind !== 'kanban') return null
    for (const c of k.columns) for (const x of c.cards) if (x.id === cd.cardId) return x
    return null
  })
  const cardPos = useBoard((s) => s.cardDrag)
  const cal = useBoard((s) => s.calDrag)
  if (boardDrag && dragged)
    return (
      <div className="ghost board-ghost" style={{ left: boardDrag.x + 12, top: boardDrag.y + 8 }}>
        <span className="row-icon">
          <MiniBoard icon={dragged.icon} />
        </span>
        <span className="ghost-lines">
          <span className="ghost-name">{dragged.title || 'Sans titre'}</span>
          {boardDrag.hint && <span className="ghost-hint">{boardDrag.hint}</span>}
        </span>
      </div>
    )
  if (cal)
    return (
      <div className="ghost card-ghost" style={{ left: cal.x + 10, top: cal.y + 6 }}>
        {cal.title}
      </div>
    )
  if (card && cardPos)
    return (
      <div className="ghost card-ghost" style={{ left: cardPos.x + 10, top: cardPos.y + 6 }}>
        {card.title}
      </div>
    )
  if (!drag || !first) return null
  const more = drag.ids.length - 1
  return (
    <div className="ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
      <span className="row-icon">
        <RowIcon node={first} />
      </span>
      <span className="ghost-name">{displayName(first)}</span>
      {more > 0 && <span className="ghost-count">+{more}</span>}
    </div>
  )
}
