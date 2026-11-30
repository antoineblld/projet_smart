import type React from 'react'
import { getBlobUrl } from './blobs'
import { nestBoards, openLinkedBoard, renameBoard } from './boards'
import { docKind } from './docs'
import { filesToItems, importItems } from './importer'
import { downloadPage, openPage } from './pages'
import { addColumn, attachToTask, clearDone, moveCard, moveEvent, openCard, updateCard } from './kanban'
import {
  askText,
  begin,
  closeMenu,
  commit,
  createBookmark,
  createBoardLink,
  createCalendar,
  createChecklist,
  createFolder,
  createFrame,
  createKanban,
  createLink,
  createNote,
  createPage,
  createText,
  deleteLink,
  deleteNodes,
  end,
  flash,
  frameAround,
  freeSpot,
  moveIntoFolder,
  moveToCanvas,
  openMenu,
  patch,
  reverseLink,
  select,
  setNodeProps,
  showToast,
  toggleExpanded,
  updateNodes,
  useBoard,
  viewportCenterWorld,
  type MenuItem,
} from './store'
import type { BoardNode, FrameNode } from './types'
import {
  BOOKMARK_W,
  BOXABLE,
  CHECKLIST_W,
  ICON_H,
  ICON_W,
  NOTE_W,
  PAGE_W,
  bodyRect,
  bodySize,
  isImageNode,
  isResizable,
  resetSize,
  resized,
  canMoveInto,
  maxZ,
  normalizeUrl,
  rectContainsPoint,
  rootAncestor,
  screenToWorld,
  topLevelOnly,
} from './utils'

const get = useBoard.getState
const set = useBoard.setState

type PointerStart = { clientX: number; clientY: number; pointerId: number }

/** Suit le pointeur jusqu'au relâchement (avec un petit seuil avant de commencer). */
export function trackPointer(
  start: PointerStart,
  h: {
    threshold?: number
    onStart?: (ev: PointerEvent) => void
    onMove?: (ev: PointerEvent, dx: number, dy: number) => void
    onEnd?: (ev: PointerEvent, started: boolean) => void
  },
) {
  const threshold = h.threshold ?? 3
  let started = false
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== start.pointerId) return
    const dx = ev.clientX - start.clientX
    const dy = ev.clientY - start.clientY
    if (!started) {
      if (Math.hypot(dx, dy) < threshold) return
      started = true
      h.onStart?.(ev)
    }
    h.onMove?.(ev, dx, dy)
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== start.pointerId) return
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    h.onEnd?.(ev, started)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

// ---------- Cible de dépôt sous le pointeur ----------

export type DropHit = { folder: string } | 'canvas' | null

export function hitTest(x: number, y: number, moving: string[], excludeRoots: string[] = []): DropHit {
  const { nodes } = get().data
  for (const el of document.elementsFromPoint(x, y)) {
    const rootEl = el.closest<HTMLElement>('[data-root-id]')
    if (rootEl && excludeRoots.includes(rootEl.dataset.rootId!)) continue
    if (el.closest('.ui-layer')) return null
    const target = el.closest<HTMLElement>('[data-drop-folder]')
    if (target) {
      const fid = target.dataset.dropFolder!
      // moving vide = fichiers venant du Finder : n'importe quel dossier convient
      const ok = moving.length === 0 ? nodes[fid]?.kind === 'folder' : canMoveInto(nodes, moving, fid)
      return ok ? { folder: fid } : null
    }
    if (rootEl || el.classList.contains('canvas')) return 'canvas'
  }
  return null
}

/** Tâche (carte Kanban ou ligne de liste) sous le pointeur, pour y joindre des éléments. */
function taskAt(x: number, y: number, excludeRoots: string[]) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest('.ui-layer')) return null
    const rootEl = el.closest<HTMLElement>('[data-root-id]')
    if (rootEl && excludeRoots.includes(rootEl.dataset.rootId!)) continue
    const t = el.closest<HTMLElement>('[data-task]')
    if (t) {
      const [widgetId, taskId] = t.dataset.task!.split(':')
      return { widgetId, taskId }
    }
    if (rootEl) return null
  }
  return null
}

const sameTask = (a: { widgetId: string; taskId: string } | null, b: { widgetId: string; taskId: string } | null) =>
  a?.widgetId === b?.widgetId && a?.taskId === b?.taskId

function nodeUnder(x: number, y: number, exclude: string): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest('.ui-layer')) return null
    const rootEl = el.closest<HTMLElement>('[data-root-id]')
    const id = rootEl?.dataset.rootId
    if (id && id !== exclude && get().data.nodes[id]?.kind !== 'frame') return id
  }
  return null
}

function nextSelection(id: string, additive: boolean) {
  const sel = get().selection
  const wasSelected = sel.includes(id)
  let next = sel
  if (additive) next = wasSelected ? sel.filter((x) => x !== id) : [...sel, id]
  else if (!wasSelected) next = [id]
  return { next, wasSelected }
}

/** Éléments posés dans une zone (leur centre est à l'intérieur). */
function insideFrames(frameIds: string[], exclude: Set<string>): string[] {
  const { data, sizes } = get()
  const out: string[] = []
  for (const fid of frameIds) {
    const f = data.nodes[fid] as FrameNode
    const fr = { x: f.x, y: f.y, w: f.w, h: f.h }
    for (const id in data.nodes) {
      const n = data.nodes[id]
      if (n.parentId !== null || exclude.has(id) || id === fid) continue
      const r = bodyRect(n, sizes)
      if (n.kind === 'frame' && !(r.x >= fr.x && r.y >= fr.y && r.x + r.w <= fr.x + fr.w && r.y + r.h <= fr.y + fr.h)) continue
      if (rectContainsPoint(fr, r.x + r.w / 2, r.y + r.h / 2)) out.push(id)
    }
  }
  return out
}

// ---------- Glisser un élément du tableau ----------

/** Appui long au doigt : ouvre le menu (iPhone/iPad n'ont pas de clic droit). */
export function longPress(e: React.PointerEvent, open: (x: number, y: number) => void) {
  if (e.pointerType !== 'touch') return { cancel: () => {}, fired: () => false }
  let fired = false
  const { clientX, clientY } = e
  const t = window.setTimeout(() => {
    fired = true
    open(clientX, clientY)
  }, 550)
  return { cancel: () => window.clearTimeout(t), fired: () => fired }
}

let heldAt = 0
/** Vrai juste après un appui long : le doigt qui se lève ne compte pas comme un clic. */
export const justHeld = () => Date.now() - heldAt < 600

/** Appui long au doigt sur une ligne (menu latéral…) : ouvre son menu ; annulé si le doigt bouge (défilement). */
export function holdForMenu(e: React.PointerEvent, open: (x: number, y: number) => void) {
  if (e.pointerType !== 'touch') return
  const x0 = e.clientX
  const y0 = e.clientY
  const lp = longPress(e, (x, y) => {
    heldAt = Date.now()
    open(x, y)
  })
  const move = (ev: PointerEvent) => Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8 && stop()
  const stop = () => {
    lp.cancel()
    if (lp.fired()) heldAt = Date.now()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

export const fakeMouse = (x: number, y: number) =>
  ({ clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} }) as unknown as React.MouseEvent

export function onNodePointerDown(e: React.PointerEvent, id: string) {
  if (e.button !== 0) return
  e.stopPropagation()
  closeMenu()
  const lp = longPress(e, (x, y) => showNodeMenu(fakeMouse(x, y), id))
  const additive = e.shiftKey || e.metaKey || get().selectMode
  const { next, wasSelected } = nextSelection(id, additive)
  set({ selection: next, selectedLink: null })
  if (additive && wasSelected) return

  const { nodes } = get().data
  const selected = next.filter((x) => nodes[x]?.parentId === null)
  const frames = selected.filter((x) => nodes[x].kind === 'frame')
  const moving = Array.from(new Set([...selected, ...insideFrames(frames, new Set(selected))]))
  const droppable = selected.filter((x) => nodes[x].kind !== 'frame')
  const attachable = selected.filter((x) => BOXABLE.has(nodes[x].kind))
  const origins = new Map(moving.map((x) => [x, { x: nodes[x].x, y: nodes[x].y }]))

  trackPointer(e, {
    onStart() {
      lp.cancel()
      if (lp.fired()) return
      begin()
      patch((d) => {
        let z = maxZ(d)
        return updateNodes(d, selected, (n) => ({ ...n, z: ++z }))
      })
      set({ draggingIds: moving })
    },
    onMove(ev, dx, dy) {
      if (lp.fired()) return
      const zoom = get().viewport.zoom
      patch((d) =>
        updateNodes(d, moving, (n) => {
          const o = origins.get(n.id)!
          return { ...n, x: Math.round(o.x + dx / zoom), y: Math.round(o.y + dy / zoom) }
        }),
      )
      const task = frames.length || !attachable.length ? null : taskAt(ev.clientX, ev.clientY, moving)
      if (!sameTask(task, get().taskDrop)) set({ taskDrop: task })
      const hit = frames.length || task ? null : hitTest(ev.clientX, ev.clientY, droppable, moving)
      const dropTarget = hit && hit !== 'canvas' ? hit.folder : null
      if (get().dropTarget !== dropTarget) set({ dropTarget })
    },
    onEnd(ev, started) {
      lp.cancel()
      if (lp.fired()) return
      if (!started) {
        if (!additive && wasSelected && next.length > 1) select([id])
        const n = get().data.nodes[id]
        const open = !additive && !e.ctrlKey && ev.type === 'pointerup'
        if (n?.kind === 'boardlink' && open) openLinkedBoard(n.boardId)
        else if (n?.kind === 'page' && open) openPage(id)
        return
      }
      const task = get().taskDrop
      if (task) {
        // l'élément est joint à la tâche et reprend sa place sur le tableau
        patch((d) => updateNodes(d, moving, (n) => ({ ...n, ...origins.get(n.id)! })))
        attachToTask(task.widgetId, task.taskId, attachable)
        flash(task.taskId)
      }
      const target = get().dropTarget
      if (target) patch((d) => moveIntoFolder(d, droppable, target))
      end()
      set({ draggingIds: [], dropTarget: null, taskDrop: null })
      if (target) set({ selection: [] })
    },
  })
}

/** Poignée de redimensionnement d'une zone. */
export function onFrameResizeDown(e: React.PointerEvent, id: string) {
  if (e.button !== 0) return
  e.stopPropagation()
  e.preventDefault()
  const n = get().data.nodes[id]
  if (n?.kind !== 'frame') return
  const start = { w: n.w, h: n.h }
  trackPointer(e, {
    threshold: 1,
    onStart: begin,
    onMove(_ev, dx, dy) {
      const z = get().viewport.zoom
      patch((d) =>
        updateNodes(d, [id], (x) => ({
          ...x,
          w: Math.max(220, Math.round(start.w + dx / z)),
          h: Math.max(140, Math.round(start.h + dy / z)),
        })),
      )
    },
    onEnd: (_ev, started) => started && end(),
  })
}

// ---------- Glisser une rangée (contenu d'un dossier) ----------

export function onRowPointerDown(e: React.PointerEvent, id: string) {
  if (e.button !== 0) return
  e.stopPropagation()
  closeMenu()
  const lp = longPress(e, (x, y) => showNodeMenu(fakeMouse(x, y), id))
  window.addEventListener('pointerup', () => lp.cancel(), { once: true })
  window.addEventListener('pointermove', () => lp.cancel(), { once: true })
  const additive = e.shiftKey || e.metaKey || get().selectMode
  const { next, wasSelected } = nextSelection(id, additive)
  set({ selection: next, selectedLink: null })
  if (additive && wasSelected) return

  const { nodes } = get().data
  const moving = topLevelOnly(nodes, next.filter((x) => nodes[x] && BOXABLE.has(nodes[x].kind)))
  const rootsMoving = moving.filter((x) => nodes[x].parentId === null)

  trackPointer(e, {
    onStart(ev) {
      set({ rowDrag: { ids: moving, x: ev.clientX, y: ev.clientY } })
    },
    onMove(ev) {
      const task = taskAt(ev.clientX, ev.clientY, rootsMoving)
      const hit = task ? null : hitTest(ev.clientX, ev.clientY, moving, rootsMoving)
      const dropTarget = hit && hit !== 'canvas' ? hit.folder : null
      set({ rowDrag: { ids: moving, x: ev.clientX, y: ev.clientY }, dropTarget, taskDrop: sameTask(task, get().taskDrop) ? get().taskDrop : task })
    },
    onEnd(ev, started) {
      if (!started) {
        if (!additive && wasSelected && next.length > 1) select([id])
        const n = get().data.nodes[id]
        const open = !additive && !e.ctrlKey && ev.type === 'pointerup' && !lp.fired()
        if (n?.kind === 'boardlink' && open) openLinkedBoard(n.boardId)
        else if (n?.kind === 'page' && open) openPage(id)
        return
      }
      const task = get().taskDrop
      set({ rowDrag: null, dropTarget: null, taskDrop: null })
      if (task) {
        attachToTask(task.widgetId, task.taskId, moving)
        flash(task.taskId)
        return
      }
      const hit = hitTest(ev.clientX, ev.clientY, moving, rootsMoving)
      if (hit === 'canvas') {
        const w = screenToWorld(get().viewport, ev.clientX, ev.clientY)
        commit((d) => moveToCanvas(d, moving, { x: w.x - ICON_W / 2, y: w.y - ICON_H / 2 }))
      } else if (hit) {
        commit((d) => moveIntoFolder(d, moving, hit.folder))
      }
    },
  })
}

// ---------- Glisser un tableau du menu latéral : dans un autre tableau du menu, ou sur le tableau ouvert ----------

let boardDragEnd = 0
/** Vrai juste après un glisser : le clic qui suit ne doit pas ouvrir le tableau. */
export const boardJustDragged = () => Date.now() - boardDragEnd < 350

/** Ligne glissée dans l'arborescence du menu */
export interface RowNest {
  /** chemin de la ligne glissée dans l'arborescence */
  key: string
  /** tableau qui contient la ligne (null : premier niveau) */
  from: string | null
  /** peut-elle aller dans ce tableau ? (null : au premier niveau) */
  allowed: (to: string | null) => boolean
}

/** Ligne du menu sous le pointeur ('root' : zone vide de la liste = premier niveau) ; undefined hors du menu */
function sidebarTarget(x: number, y: number): { key: string; id: string } | 'root' | null | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    const row = el.closest<HTMLElement>('[data-sb-key]')
    if (row) return { key: row.dataset.sbKey!, id: row.dataset.sbBoard! }
    if (el.closest('.sb-list')) return 'root'
    if (el.closest('.sidebar')) return null
  }
  return undefined
}

const boardTitle = (id: string | null) => {
  const s = get()
  return (id === s.boardId ? s.data.title : s.boards.find((b) => b.id === id)?.title) || 'Sans titre'
}

export function onBoardRowPointerDown(e: React.PointerEvent, boardId: string, nest?: RowNest) {
  // Au doigt, le menu défile : on passe par son menu (appui long) « Ranger dans… » / « Poser sur le tableau ouvert »
  if (e.button !== 0 || e.pointerType === 'touch') return
  const inMenu = (x: number, y: number) => {
    const t = nest ? sidebarTarget(x, y) : undefined
    if (t === undefined) return undefined
    const to = t === 'root' ? null : t?.id
    if (!t || to === boardId || !nest!.allowed(to!)) return { t, to, ok: false }
    return { t, to, ok: true }
  }
  const update = (ev: PointerEvent) => {
    const src = nest?.key
    const m = inMenu(ev.clientX, ev.clientY)
    if (m) {
      const over = m.ok ? (m.t === 'root' ? 'root' : (m.t as { key: string }).key) : null
      const hint = m.ok ? (m.to ? `Ranger dans « ${boardTitle(m.to)} »` : `Sortir de « ${boardTitle(nest!.from)} »`) : undefined
      set({ boardDrag: { id: boardId, x: ev.clientX, y: ev.clientY, over, hint, src }, dropTarget: null })
      return
    }
    const hit = hitTest(ev.clientX, ev.clientY, [])
    const hint = hit && boardId !== get().boardId ? 'Poser un raccourci ici' : undefined
    set({ boardDrag: { id: boardId, x: ev.clientX, y: ev.clientY, over: null, hint, src }, dropTarget: hit && hit !== 'canvas' ? hit.folder : null })
  }
  // Près du haut ou du bas de la liste, elle défile toute seule (pour atteindre un tableau caché)
  let last: PointerEvent | null = null
  let raf = 0
  const autoScroll = () => {
    raf = 0
    const list = document.querySelector<HTMLElement>('.sidebar .sb-list')
    if (!list || !last || !nest) return
    const r = list.getBoundingClientRect()
    const { clientX: x, clientY: y } = last
    if (x < r.left || x > r.right) return
    const edge = 36
    const v = y < r.top + edge && y > r.top - 30 ? y - (r.top + edge) : y > r.bottom - edge && y < r.bottom + 30 ? y - (r.bottom - edge) : 0
    if (!v) return
    const before = list.scrollTop
    list.scrollTop += Math.max(-12, Math.min(12, v / 3))
    if (list.scrollTop === before) return
    update(last)
    raf = requestAnimationFrame(autoScroll)
  }
  trackPointer(e, {
    threshold: 6,
    onStart(ev) {
      closeMenu()
      set({ boardDrag: { id: boardId, x: ev.clientX, y: ev.clientY, src: nest?.key } })
    },
    onMove(ev) {
      last = ev
      update(ev)
      if (!raf) raf = requestAnimationFrame(autoScroll)
    },
    onEnd(ev, started) {
      cancelAnimationFrame(raf)
      if (!started) return
      boardDragEnd = Date.now()
      set({ boardDrag: null, dropTarget: null })
      const m = inMenu(ev.clientX, ev.clientY)
      if (m) {
        // Lâché sur sa propre ligne, son parent actuel ou hors des lignes : rien ; dans un tableau qu'il contient : explication
        if (m.ok || (m.to && m.to !== boardId && m.to !== nest!.from)) nestBoards([{ id: boardId, from: nest!.from }], m.to ?? null)
        return
      }
      const hit = hitTest(ev.clientX, ev.clientY, [])
      if (!hit) return
      placeBoardLink(boardId, hit === 'canvas' ? screenToWorld(get().viewport, ev.clientX, ev.clientY) : null, hit === 'canvas' ? null : hit.folder)
    },
  })
}

/** Pose le raccourci d'un tableau (centré sur `at`, ou à une place libre visible). */
export function placeBoardLink(boardId: string, at: { x: number; y: number } | null, parentId: string | null = null) {
  const s = get()
  const b = s.boards.find((x) => x.id === boardId)
  if (!b) return
  if (boardId === s.boardId) return showToast('C’est le tableau ouvert : choisissez-en un autre')
  const w = ICON_W
  const h = ICON_H + 36
  const c = at ?? viewportCenterWorld()
  const p = { x: c.x - w / 2, y: c.y - ICON_H / 2 }
  const id = createBoardLink(parentId || at ? p : freeSpot(p, w, h), boardId, b.title, parentId)
  flash(id)
}

// ---------- Glisser une carte de Kanban ----------

function cardDropAt(x: number, y: number, cardId: string) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest('.ui-layer')) return null
    const col = el.closest<HTMLElement>('[data-kcol]')
    if (!col) continue
    const cards = [...col.querySelectorAll<HTMLElement>('[data-kcard]')].filter((c) => c.dataset.kcard !== cardId)
    let index = cards.length
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect()
      if (y < r.top + r.height / 2) {
        index = i
        break
      }
    }
    return { kanbanId: col.dataset.kanban!, colId: col.dataset.kcol!, index }
  }
  return null
}

export function onCardPointerDown(e: React.PointerEvent, kanbanId: string, cardId: string) {
  if (e.button !== 0) return
  e.stopPropagation()
  closeMenu()
  trackPointer(e, {
    onStart(ev) {
      set({ cardDrag: { kanbanId, cardId, x: ev.clientX, y: ev.clientY } })
    },
    onMove(ev) {
      set({ cardDrag: { kanbanId, cardId, x: ev.clientX, y: ev.clientY }, cardDrop: cardDropAt(ev.clientX, ev.clientY, cardId) })
    },
    onEnd(_ev, started) {
      if (!started) return openCard(kanbanId, cardId)
      const drop = get().cardDrop
      set({ cardDrag: null, cardDrop: null })
      if (drop) moveCard(kanbanId, cardId, drop.kanbanId, drop.colId, drop.index)
    },
  })
}

// ---------- Créer un lien ----------

export function onLinkHandleDown(e: React.PointerEvent, from: string) {
  if (e.button !== 0) return
  e.stopPropagation()
  e.preventDefault()
  closeMenu()
  trackPointer(e, {
    threshold: 2,
    onMove(ev) {
      const w = screenToWorld(get().viewport, ev.clientX, ev.clientY)
      set({ linkDraft: { from, x: w.x, y: w.y, target: nodeUnder(ev.clientX, ev.clientY, from) } })
    },
    onEnd() {
      const draft = get().linkDraft
      set({ linkDraft: null })
      if (draft?.target) createLink(from, draft.target)
    },
  })
}

// ---------- Actions diverses ----------

export function openUrl(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function openItem(id: string) {
  const n = get().data.nodes[id]
  if (!n) return
  if (n.kind === 'folder') toggleExpanded(id)
  else if (n.kind === 'boardlink') openLinkedBoard(n.boardId)
  else if (n.kind === 'page') openPage(id)
  else if (n.kind === 'bookmark') openUrl(n.url)
  else if (n.kind === 'file' || n.kind === 'note') set({ previewId: id })
  else if (n.kind !== 'kanban') set({ editingId: id })
}

/** Renommer (ou modifier une note). Une note rangée dans un dossier s'édite dans l'aperçu. */
export function startEditing(id: string) {
  const n = get().data.nodes[id]
  if (!n) return
  if (n.kind === 'note' && n.parentId) set({ previewId: id })
  else if (n.kind === 'boardlink') renameLinkedBoard(n.boardId)
  else if (n.kind === 'page') openPage(id, true)
  else set({ editingId: id })
}

/** La tuile affiche le nom du tableau : la renommer, c'est renommer le tableau. */
function renameLinkedBoard(boardId: string) {
  const s = get()
  const b = s.boards.find((x) => x.id === boardId)
  if (!b) return showToast('Ce tableau n’existe plus ou n’est pas partagé avec vous')
  askText('Renommer le tableau', { value: b.title, placeholder: 'Nom du tableau', confirmLabel: 'Renommer' }, (v) => renameBoard(boardId, v))
}

export async function downloadNode(n: BoardNode) {
  let url: string | null = null
  let name = n.name
  if (n.kind === 'page') return downloadPage(n)
  if (n.kind === 'file') url = await getBlobUrl(n.blobId)
  else if (n.kind === 'note') {
    url = URL.createObjectURL(new Blob([n.text], { type: 'text/plain' }))
    name = 'note.txt'
  }
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
}

let picker: HTMLInputElement | null = null

export function pickFiles(onPick: (files: File[]) => void, accept = '') {
  if (!picker) {
    picker = document.createElement('input')
    picker.type = 'file'
    picker.style.display = 'none'
    document.body.appendChild(picker)
  }
  picker.multiple = !accept
  picker.accept = accept
  picker.value = ''
  picker.onchange = () => onPick(Array.from(picker!.files ?? []))
  picker.click()
}

export function importAt(at: { x: number; y: number }, parentId: string | null = null) {
  pickFiles((files) => importItems(filesToItems(files), { parentId, at }))
}

export function askBookmark(at: { x: number; y: number }, parentId: string | null = null) {
  askText('Ajouter un lien web', { placeholder: 'https://exemple.com', confirmLabel: 'Ajouter' }, (v) => {
    const url = normalizeUrl(v)
    if (!url) return showToast('Adresse web invalide')
    createBookmark(at, url, parentId)
  })
}

function moveOut(ids: string[]) {
  const { nodes } = get().data
  const root = rootAncestor(nodes, ids[0])
  const at = root ? { x: root.x + 150, y: root.y + 20 } : { x: 0, y: 0 }
  commit((d) => moveToCanvas(d, ids, at))
}

// ---------- Menus contextuels ----------

export const FOLDER_SWATCHES = [
  { id: 'blue', title: 'Bleu', color: '#5DA8EE' },
  { id: 'gray', title: 'Gris', color: '#A3A8B0' },
  { id: 'green', title: 'Vert', color: '#56BE74' },
  { id: 'yellow', title: 'Jaune', color: '#F2C94C' },
  { id: 'orange', title: 'Orange', color: '#F5A04A' },
  { id: 'red', title: 'Rouge', color: '#EE6E6E' },
  { id: 'purple', title: 'Violet', color: '#AE85EE' },
]

const NOTE_SWATCHES = [
  { id: 'default', title: 'Blanc', color: '#FFFFFF' },
  { id: 'yellow', title: 'Jaune', color: '#FFF1A8' },
  { id: 'green', title: 'Vert', color: '#CDEFD6' },
  { id: 'blue', title: 'Bleu', color: '#D3E6FF' },
  { id: 'pink', title: 'Rose', color: '#FFD9E6' },
  { id: 'purple', title: 'Violet', color: '#E6DAFF' },
]

const FRAME_SWATCHES = [
  { id: 'gray', title: 'Gris', color: '#C9CBD1' },
  { id: 'blue', title: 'Bleu', color: '#9CC7F5' },
  { id: 'green', title: 'Vert', color: '#A6DDB6' },
  { id: 'yellow', title: 'Jaune', color: '#F3DB8A' },
  { id: 'red', title: 'Rouge', color: '#F2AAAA' },
  { id: 'purple', title: 'Violet', color: '#CDB6F4' },
]

const TAGGABLE = new Set(['folder', 'file', 'note', 'bookmark', 'checklist', 'page'])

export function showNodeMenu(e: React.MouseEvent, id: string) {
  e.preventDefault()
  e.stopPropagation()
  const s = get()
  const n = s.data.nodes[id]
  if (!n) return
  const sel = s.selection.includes(id) ? s.selection : [id]
  set({ selection: sel, selectedLink: null })
  const many = sel.length > 1
  const items: MenuItem[] = []

  if (!many) {
    switch (n.kind) {
      case 'folder':
        items.push({ label: s.expanded[id] ? 'Replier' : 'Dérouler', shortcut: 'Espace', action: () => toggleExpanded(id) })
        items.push({ label: 'Nouveau dossier ici', action: () => createFolder({ x: 0, y: 0 }, id) })
        items.push({ label: 'Importer des fichiers ici…', action: () => importAt({ x: 0, y: 0 }, id) })
        items.push({ label: 'Ajouter un lien web ici…', action: () => askBookmark({ x: 0, y: 0 }, id) })
        items.push({ label: 'Renommer', shortcut: '↩', action: () => startEditing(id) })
        break
      case 'file':
        items.push({ label: 'Aperçu', shortcut: 'Espace', action: () => openItem(id) })
        if (docKind(n) && n.parentId === null)
          items.push({
            label: n.embed ? 'Afficher en icône' : 'Afficher ouvert sur le tableau',
            action: () => setNodeProps([id], { embed: !n.embed }),
          })
        items.push({ label: 'Télécharger', action: () => downloadNode(n) })
        items.push({ label: 'Renommer', shortcut: '↩', action: () => startEditing(id) })
        break
      case 'note':
        items.push({ label: 'Modifier', shortcut: '↩', action: () => startEditing(id) })
        items.push({ label: 'Aperçu', shortcut: 'Espace', action: () => openItem(id) })
        break
      case 'bookmark':
        items.push({ label: 'Ouvrir le lien', shortcut: 'Espace', action: () => openUrl(n.url) })
        items.push({ label: 'Copier l’adresse', action: () => navigator.clipboard?.writeText(n.url) })
        items.push({ label: 'Renommer', shortcut: '↩', action: () => startEditing(id) })
        break
      case 'page':
        items.push({ label: 'Ouvrir le document', shortcut: 'Espace', action: () => openPage(id) })
        items.push({ label: 'Renommer', shortcut: '↩', action: () => startEditing(id) })
        items.push({ label: 'Télécharger (Markdown)', action: () => downloadPage(n) })
        break
      case 'boardlink':
        items.push({ label: 'Ouvrir le tableau', shortcut: 'Espace', action: () => openLinkedBoard(n.boardId) })
        items.push({ label: 'Renommer le tableau', shortcut: '↩', action: () => startEditing(id) })
        break
      case 'kanban':
        items.push({ label: 'Ajouter une colonne', action: () => addColumn(id) })
        items.push({ label: 'Renommer', shortcut: '↩', action: () => startEditing(id) })
        break
      case 'checklist':
        items.push({ label: 'Renommer', shortcut: '↩', action: () => startEditing(id) })
        items.push({ label: 'Retirer les éléments cochés', action: () => clearDone(id) })
        break
      case 'frame':
        items.push({ label: 'Renommer la zone', shortcut: '↩', action: () => startEditing(id) })
        break
      case 'text':
        items.push({ label: 'Modifier', shortcut: '↩', action: () => startEditing(id) })
        for (const [size, label] of [
          ['h1', 'Titre'],
          ['h2', 'Sous-titre'],
          ['body', 'Texte'],
        ] as const)
          items.push({ label, shortcut: n.size === size ? '✓' : undefined, action: () => setNodeProps([id], { size }) })
        break
    }
  }

  if (!many && isResizable(n))
    items.push({ label: 'Taille par défaut', action: () => (isImageNode(n) ? resetImageSize(id) : commit((d) => updateNodes(d, [id], resetSize))) })
  if (!many) items.push({ label: n.comments?.length ? `Commentaires (${n.comments.length})…` : 'Commenter…', action: () => set({ commentsFor: id }) })
  if (sel.every((x) => TAGGABLE.has(s.data.nodes[x]?.kind))) {
    items.push({ label: 'Étiquettes…', action: () => set({ tagPicker: sel }) })
  }
  const kinds = new Set(sel.map((x) => s.data.nodes[x]?.kind))
  if (kinds.size === 1) {
    const swatches = n.kind === 'folder' ? FOLDER_SWATCHES : n.kind === 'note' ? NOTE_SWATCHES : n.kind === 'frame' ? FRAME_SWATCHES : null
    if (swatches) {
      const value = 'color' in n ? (n.color ?? swatches[0].id) : undefined
      items.push('sep', { heading: 'Couleur' }, { swatches, value, onPick: (c) => setNodeProps(sel, { color: c }) })
    }
  }
  if (sel.some((x) => s.data.nodes[x]?.parentId)) {
    items.push('sep', { label: 'Sortir sur le tableau', action: () => moveOut(sel.filter((x) => s.data.nodes[x]?.parentId)) })
  }
  if (many && sel.every((x) => s.data.nodes[x]?.parentId === null)) {
    items.push('sep', { label: 'Grouper dans une zone', action: () => frameAround(sel) })
  }
  items.push('sep', {
    label: many ? `Supprimer ${sel.length} éléments` : n.kind === 'frame' ? 'Supprimer la zone' : 'Supprimer',
    shortcut: '⌫',
    danger: true,
    action: () => deleteNodes(sel),
  })
  openMenu(e.clientX, e.clientY, items)
}

/** Éléments qu'on peut ajouter (clic droit, barre d'outils). `smart` = chercher une place libre. */
export function addItems(at: { x: number; y: number }, smart = false): MenuItem[] {
  const place = (w: number, h: number) => {
    const p = { x: at.x - w / 2, y: at.y - h / 2 }
    return smart ? freeSpot(p, w, h) : p
  }
  return [
    { label: 'Dossier', action: () => createFolder(place(ICON_W, ICON_H + 36)) },
    { label: 'Note', action: () => createNote(place(NOTE_W, 100)) },
    { label: 'Document', action: () => createPage(place(PAGE_W, 190)) },
    { label: 'Kanban', action: () => createKanban(place(780, 260)) },
    { label: 'Liste de tâches', action: () => createChecklist(place(CHECKLIST_W, 150)) },
    { label: 'Calendrier', action: () => createCalendar(place(840, 660)) },
    { label: 'Texte / titre', action: () => createText(place(300, 50)) },
    { label: 'Zone', action: () => createFrame(place(640, 400)) },
    { label: 'Lien web…', action: () => askBookmark(place(BOOKMARK_W, 62)) },
    { label: 'Tableau…', action: () => set({ boardPicker: place(ICON_W, ICON_H + 36) }) },
    { label: 'Importer des fichiers…', action: () => importAt(place(ICON_W, ICON_H + 36)) },
  ]
}

export function showCanvasMenu(e: React.MouseEvent) {
  e.preventDefault()
  const at = screenToWorld(get().viewport, e.clientX, e.clientY)
  set({ selection: [], selectedLink: null })
  openMenu(e.clientX, e.clientY, [{ heading: 'Ajouter ici' }, ...addItems(at)])
}

export function showLinkMenu(e: React.MouseEvent, id: string) {
  e.preventDefault()
  e.stopPropagation()
  set({ selectedLink: id, selection: [] })
  const l = get().data.links[id]
  openMenu(e.clientX, e.clientY, [
    { label: l?.label ? 'Modifier le libellé' : 'Ajouter un libellé', action: () => set({ editingLinkId: id }) },
    { label: 'Inverser le sens', action: () => reverseLink(id) },
    'sep',
    { label: 'Supprimer le lien', shortcut: '⌫', danger: true, action: () => deleteLink(id) },
  ])
}

// ---------- Calendrier : glisser un évènement (ou une carte à échéance) vers un autre jour ----------

function calDayAt(x: number, y: number) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest('.ui-layer')) return null
    const cell = el.closest<HTMLElement>('[data-cal-day]')
    if (cell) return { calendarId: cell.dataset.cal!, date: cell.dataset.calDay! }
  }
  return null
}

export function onCalItemDown(
  e: React.PointerEvent,
  calendarId: string,
  item: { eventId?: string; card?: { kanbanId: string; cardId: string }; title: string },
) {
  if (e.button !== 0) return
  e.stopPropagation()
  closeMenu()
  trackPointer(e, {
    onStart(ev) {
      set({ calDrag: { calendarId, ...item, x: ev.clientX, y: ev.clientY } })
    },
    onMove(ev) {
      set({ calDrag: { calendarId, ...item, x: ev.clientX, y: ev.clientY }, calDrop: calDayAt(ev.clientX, ev.clientY) })
    },
    onEnd(_ev, started) {
      if (!started) {
        if (item.eventId) set({ eventEditor: { calendarId, eventId: item.eventId } })
        else if (item.card) openCard(item.card.kanbanId, item.card.cardId)
        return
      }
      const drop = get().calDrop
      set({ calDrag: null, calDrop: null })
      if (!drop) return
      if (item.eventId) moveEvent(calendarId, item.eventId, drop.calendarId, drop.date)
      else if (item.card) updateCard(item.card.kanbanId, item.card.cardId, { due: drop.date })
    },
  })
}

// ---------- Redimensionner un élément en attrapant ses bords (comme une fenêtre) ----------

export type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

/** Bords proposés : tous pour les images, gauche/droite pour le reste (la hauteur suit le contenu). */
export function resizeDirs(n: BoardNode): ResizeDir[] {
  if (!isResizable(n)) return []
  return isImageNode(n) || (n.kind === 'file' && n.embed) ? ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] : ['e', 'w']
}

function widthOf(n: BoardNode, fallback: number) {
  if (n.kind === 'kanban') return n.colW ? 24 + n.columns.length * (n.colW + 10) + 96 : fallback
  if (n.kind === 'file' && n.embed) return n.dw ?? fallback
  return 'w' in n && n.w ? n.w : fallback
}

export function onResizeDown(e: React.PointerEvent, id: string, dir: ResizeDir) {
  if (e.button !== 0) return
  e.stopPropagation()
  e.preventDefault()
  closeMenu()
  const s = get()
  const n0 = s.data.nodes[id]
  if (!n0) return
  set({ selection: [id], selectedLink: null })
  const start = bodySize(n0, s.sizes)
  const x0 = n0.x
  const y0 = n0.y
  trackPointer(e, {
    threshold: 1,
    onStart: begin,
    onMove(ev, dx, dy) {
      const z = get().viewport.zoom
      let w = start.w
      let h = start.h
      if (dir.includes('e')) w = start.w + dx / z
      if (dir.includes('w')) w = start.w - dx / z
      if (dir.includes('s')) h = start.h + dy / z
      if (dir.includes('n')) h = start.h - dy / z
      // un coin garde les proportions (Maj : libre) ; un bord seul change une seule dimension
      const corner = dir.length === 2
      patch((d) =>
        updateNodes(d, [id], (n) => {
          const next = resized(n, w, h, start, !corner || ev.shiftKey || (n.kind === 'file' && !!n.embed))
          const nw = widthOf(next, start.w)
          const nh = next.kind === 'file' ? ((next.embed ? next.dh : next.h) ?? start.h) : start.h
          return {
            ...next,
            x: dir.includes('w') ? Math.round(x0 + (start.w - nw)) : next.x,
            y: dir.includes('n') ? Math.round(y0 + (start.h - nh)) : next.y,
          }
        }),
      )
    },
    onEnd: (_ev, started) => started && end(),
  })
}

/** Image : retrouve ses proportions d'origine (même après un recadrage), 200 px sur le plus grand côté. */
async function resetImageSize(id: string) {
  const n = get().data.nodes[id]
  if (n?.kind !== 'file') return
  const url = await getBlobUrl(n.blobId)
  if (!url) return commit((d) => updateNodes(d, [id], resetSize))
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch {
    return commit((d) => updateNodes(d, [id], resetSize))
  }
  const k = Math.min(1, 200 / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(48, Math.round(img.naturalWidth * k))
  const h = Math.max(48, Math.round(img.naturalHeight * k))
  commit((d) => updateNodes(d, [id], (x) => ({ ...x, w, h })))
}
