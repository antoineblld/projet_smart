import { create } from 'zustand'
import type {
  BoardData,
  BoardLinkNode,
  BoardMeta,
  BoardNode,
  CalendarNode,
  ChecklistNode,
  FolderNode,
  FrameNode,
  KanbanNode,
  Label,
  Link,
  NoteNode,
  PageNode,
  Size,
  TextNode,
  Viewport,
} from './types'
import {
  ICON_H,
  ICON_W,
  canMoveInto,
  descendantsOf,
  linkRect,
  maxZ,
  prettyUrl,
  rectsIntersect,
  screenToWorld,
  topLevelOnly,
  uid,
} from './utils'

export interface Swatch {
  id: string
  title: string
  color?: string
  emoji?: string
}

export type MenuItem =
  | { label: string; shortcut?: string; danger?: boolean; disabled?: boolean; action: () => void }
  | { swatches: Swatch[]; value?: string; onPick: (id: string) => void }
  | { heading: string }
  | 'sep'

export interface MenuState {
  x: number
  y: number
  items: MenuItem[]
  /** le menu s'ouvre au-dessus du point (barre d'outils du bas) */
  above?: boolean
}

export interface ToastState {
  id: number
  message: string
  undo?: boolean
  /** « Annuler » propre à l'action (sinon : l'historique du tableau ouvert) */
  onUndo?: () => void
}

/** Un tableau à ranger, et le tableau d'où il part (null : premier niveau) */
export interface NestMove {
  id: string
  from: string | null
}

export interface DialogState {
  title: string
  message?: string
  input?: { value: string; placeholder?: string }
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: (value: string) => void
  onCancel?: () => void
}

export interface Account {
  id: string
  email: string
  name: string
  color: string
}

export interface Peer {
  key: string
  id: string
  name: string
  color: string
  /** tableau sur lequel la personne se trouve */
  boardId?: string
}

interface State {
  loaded: boolean
  boardId: string
  boards: BoardMeta[]
  labels: Label[]
  data: BoardData
  viewport: Viewport
  expanded: Record<string, boolean>
  selection: string[]
  selectedLink: string | null
  sizes: Record<string, Size>
  editingId: string | null
  editingLinkId: string | null
  previewId: string | null
  dropTarget: string | null
  draggingIds: string[]
  linkDraft: { from: string; x: number; y: number; target: string | null } | null
  rowDrag: { ids: string[]; x: number; y: number } | null
  marquee: { x0: number; y0: number; x1: number; y1: number } | null
  menu: MenuState | null
  toast: ToastState | null
  past: BoardData[]
  future: BoardData[]
  sidebarOpen: boolean
  boardSelection: string[]
  tagFilter: string | null
  searchOpen: boolean
  cardEditor: { kanbanId: string; cardId: string } | null
  cardDrag: { kanbanId: string; cardId: string; x: number; y: number } | null
  cardDrop: { kanbanId: string; colId: string; index: number } | null
  dialog: DialogState | null
  tagPicker: string[] | null
  labelManager: boolean
  flashId: string | null
  account: Account | null
  sync: 'off' | 'syncing' | 'ok' | 'offline' | 'error'
  authOpen: false | 'login' | 'signup'
  authMessage: string | null
  shareOpen: string | null
  peers: Peer[]
  cursors: Record<string, { x: number; y: number; name: string; color: string; t: number }>
  remoteMoving: Record<string, true>
  eventEditor: { calendarId: string; eventId: string } | null
  calDrag: { calendarId: string; eventId?: string; card?: { kanbanId: string; cardId: string }; title: string; x: number; y: number } | null
  calDrop: { calendarId: string; date: string } | null
  selectMode: boolean
  hoverPreview: boolean
  commentsFor: string | null
  readAt: Record<string, number>
  theme: Theme
  settingsOpen: boolean
  taskDrop: { widgetId: string; taskId: string } | null
  online: Peer[]
  otherBoards: Record<string, { title: string; data: BoardData }>
  popover: 'online' | 'notifs' | null
  storage: StorageInfo | null
  install: { available: boolean; ios: boolean; standalone: boolean; help: boolean }
  /** tableaux traversés en ouvrant des raccourcis (pour revenir en arrière) */
  boardTrail: string[]
  boardPicker: { x: number; y: number } | null
  /** tableau glissé depuis le menu ; `over` : ligne du menu visée (« root » : premier niveau) */
  boardDrag: { id: string; x: number; y: number; over?: string | null; hint?: string; src?: string } | null
  /** fenêtre « Ranger dans… » */
  nestPicker: { moves: NestMove[] } | null
  /** document ouvert dans l'éditeur (`focusTitle` : curseur dans le titre) */
  pageOpen: { id: string; focusTitle?: boolean } | null
  /** tableaux qui viennent d'être rangés : le menu les montre (déplie, fait défiler, éclaire) */
  revealBoards: { ids: string[]; parent: string | null; seq: number } | null
}

export interface StorageInfo {
  /** fichiers en ligne de tout le projet (octets) */
  total?: number
  /** dont ceux de mes tableaux */
  mine?: number
  /** calcul approximatif (fonction de la base pas encore installée) */
  estimated?: boolean
  /** stockage utilisé par l'app sur cet appareil */
  device?: { usage: number; quota: number }
}

export type Theme = 'dark' | 'light' | 'auto'

export function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}

export function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* stockage indisponible */
  }
}

export const emptyBoard = (title = ''): BoardData => ({ title, nodes: {}, links: {} })

function readSidebarPref() {
  try {
    if (window.innerWidth < 760) return false
    return localStorage.getItem('tableau:sidebar') !== '0'
  } catch {
    return true
  }
}

export const useBoard = create<State>(() => ({
  loaded: false,
  boardId: '',
  boards: [],
  labels: [],
  data: emptyBoard(),
  viewport: { x: 0, y: 0, zoom: 1 },
  expanded: {},
  selection: [],
  selectedLink: null,
  sizes: {},
  editingId: null,
  editingLinkId: null,
  previewId: null,
  dropTarget: null,
  draggingIds: [],
  linkDraft: null,
  rowDrag: null,
  marquee: null,
  menu: null,
  toast: null,
  past: [],
  future: [],
  sidebarOpen: readSidebarPref(),
  boardSelection: [],
  tagFilter: null,
  searchOpen: false,
  cardEditor: null,
  cardDrag: null,
  cardDrop: null,
  dialog: null,
  tagPicker: null,
  labelManager: false,
  flashId: null,
  account: null,
  sync: 'off',
  authOpen: false,
  authMessage: null,
  shareOpen: null,
  peers: [],
  cursors: {},
  remoteMoving: {},
  eventEditor: null,
  calDrag: null,
  calDrop: null,
  selectMode: false,
  hoverPreview: readPref('tableau:hover-preview', false),
  commentsFor: null,
  readAt: readPref('tableau:read', {}),
  theme: readPref<Theme>('tableau:theme', 'dark'),
  settingsOpen: false,
  taskDrop: null,
  online: [],
  otherBoards: {},
  popover: null,
  storage: null,
  install: { available: false, ios: false, standalone: false, help: false },
  boardTrail: [],
  boardPicker: null,
  boardDrag: null,
  nestPicker: null,
  pageOpen: null,
  revealBoards: null,
}))

const get = useBoard.getState
const set = useBoard.setState

// ---------- Historique (annuler / rétablir) ----------

const HISTORY = 100
let txBase: BoardData | null = null

/** Modification enregistrée dans l'historique. */
export function commit(fn: (d: BoardData) => BoardData) {
  const s = get()
  const next = fn(s.data)
  if (next === s.data) return
  if (txBase) return set({ data: next })
  set({ data: next, past: [...s.past.slice(-HISTORY), s.data], future: [] })
}

/** Modification sans historique (pendant un glisser, par ex.). */
export function patch(fn: (d: BoardData) => BoardData) {
  const s = get()
  const next = fn(s.data)
  if (next !== s.data) set({ data: next })
}

export function begin() {
  if (!txBase) txBase = get().data
}

export function end() {
  const base = txBase
  txBase = null
  if (base && base !== get().data) set((s) => ({ past: [...s.past.slice(-HISTORY), base], future: [] }))
}

function cleanSelection(data: BoardData) {
  const s = get()
  return {
    selection: s.selection.filter((id) => data.nodes[id]),
    selectedLink: s.selectedLink && data.links[s.selectedLink] ? s.selectedLink : null,
  }
}

export function undo() {
  const s = get()
  const prev = s.past[s.past.length - 1]
  if (!prev) return
  set({ data: prev, past: s.past.slice(0, -1), future: [s.data, ...s.future].slice(0, HISTORY), ...cleanSelection(prev) })
}

export function redo() {
  const s = get()
  const next = s.future[0]
  if (!next) return
  set({ data: next, future: s.future.slice(1), past: [...s.past, s.data].slice(-HISTORY), ...cleanSelection(next) })
}

// ---------- Utilitaires d'état ----------

export function updateNodes(d: BoardData, ids: string[], fn: (n: BoardNode) => BoardNode): BoardData {
  const nodes = { ...d.nodes }
  let changed = false
  for (const id of ids) {
    const n = nodes[id]
    if (!n) continue
    const next = fn(n)
    if (next !== n) {
      nodes[id] = next
      changed = true
    }
  }
  return changed ? { ...d, nodes } : d
}

export function updateNode<T extends BoardNode>(id: string, fn: (n: T) => T) {
  commit((d) => updateNodes(d, [id], (n) => fn(n as T)))
}

export function setNodeProps(ids: string[], props: Record<string, unknown>) {
  commit((d) => updateNodes(d, ids, (n) => ({ ...n, ...props }) as BoardNode))
}

export function viewportCenterWorld() {
  const { viewport, sidebarOpen } = get()
  const left = sidebarOpen && window.innerWidth > 760 ? 284 : 0
  return screenToWorld(viewport, left + (window.innerWidth - left) / 2, window.innerHeight / 2)
}

/** Cherche une place libre autour de `at` pour ne pas poser un élément sur un autre. */
export function freeSpot(at: { x: number; y: number }, w = ICON_W, h = ICON_H + 36, inData?: BoardData) {
  const { data: current, sizes, viewport: vp, sidebarOpen } = get()
  const data = inData ?? current
  // Visible à l'écran (hors menu latéral et barres) ?
  const left = sidebarOpen && window.innerWidth > 760 ? 284 : 0
  const visible = (x: number, y: number) => {
    const sx = x * vp.zoom + vp.x
    const sy = y * vp.zoom + vp.y
    return sx >= left + 12 && sy >= 64 && sx + w * vp.zoom <= window.innerWidth - 12 && sy + h * vp.zoom <= window.innerHeight - 76
  }
  return freeSpotIn(data, sizes, at, w, h, visible)
}

/** Place libre dans un tableau quelconque (aussi un tableau fermé : tailles estimées). */
export function freeSpotIn(
  data: BoardData,
  sizes: Record<string, Size>,
  at: { x: number; y: number },
  w = ICON_W,
  h = ICON_H + 36,
  visible: (x: number, y: number) => boolean = () => true,
) {
  const rects = Object.values(data.nodes)
    .filter((n) => n.parentId === null && n.kind !== 'frame')
    .map((n) => linkRect(n, sizes))
  const fits = (x: number, y: number) => !rects.some((r) => rectsIntersect({ x: x - 20, y: y - 20, w: w + 40, h: h + 40 }, r))
  const stepX = Math.min(w, 400) + 48
  const stepY = Math.min(h, 300) + 40
  // Ordre de préférence : à droite, à gauche, en dessous, au-dessus
  const candidates: { dx: number; dy: number; p: number }[] = []
  for (let ring = 0; ring < 10; ring++)
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === ring)
          candidates.push({ dx, dy, p: ring * 10 + (dy < 0 ? 4 : dy > 0 ? 2 : 0) + (dx < 0 ? 1 : 0) })
  candidates.sort((a, b) => a.p - b.p)
  let fallback: { x: number; y: number } | null = null
  for (const c of candidates) {
    const x = at.x + c.dx * stepX
    const y = at.y + c.dy * stepY
    if (!fits(x, y)) continue
    if (visible(x, y)) return { x, y }
    fallback ??= { x, y }
  }
  return fallback ?? at
}

function uniqueName(d: BoardData, parentId: string | null, base: string) {
  const taken = new Set(Object.values(d.nodes).filter((n) => n.parentId === parentId).map((n) => n.name))
  if (!taken.has(base)) return base
  let i = 2
  while (taken.has(`${base} ${i}`)) i++
  return `${base} ${i}`
}

// ---------- Création ----------

function baseNode(at: { x: number; y: number }, parentId: string | null = null) {
  return { id: uid(), name: '', parentId, x: Math.round(at.x), y: Math.round(at.y), z: 0, createdAt: Date.now() }
}

/** Ajoute un élément, le sélectionne et (option) passe en édition. */
export function insertNode(node: BoardNode, edit = false) {
  commit((d) => ({ ...d, nodes: { ...d.nodes, [node.id]: { ...node, z: maxZ(d) + 1 } } }))
  if (node.parentId) set((s) => ({ expanded: { ...s.expanded, [node.parentId!]: true } }))
  set({ selection: [node.id], selectedLink: null, editingId: edit ? node.id : null })
  return node.id
}

export function createFolder(at: { x: number; y: number }, parentId: string | null = null) {
  const node: FolderNode = { ...baseNode(at, parentId), kind: 'folder', name: uniqueName(get().data, parentId, 'Nouveau dossier') }
  return insertNode(node, true)
}

export function createNote(at: { x: number; y: number }, text = '') {
  const node: NoteNode = { ...baseNode(at), kind: 'note', text }
  return insertNode(node, !text)
}

export function createKanban(at: { x: number; y: number }) {
  const col = (title: string) => ({ id: uid(), title, cards: [] })
  const node: KanbanNode = {
    ...baseNode(at),
    kind: 'kanban',
    name: 'Kanban',
    columns: [col('À faire'), col('En cours'), col('Terminé')],
  }
  return insertNode(node)
}

export function createChecklist(at: { x: number; y: number }) {
  const node: ChecklistNode = { ...baseNode(at), kind: 'checklist', name: 'Liste', items: [] }
  return insertNode(node, true)
}

export function createCalendar(at: { x: number; y: number }) {
  const node: CalendarNode = { ...baseNode(at), kind: 'calendar', name: 'Planning', events: [] }
  return insertNode(node)
}

/** Pose un raccourci vers un autre tableau. */
/** Nouveau document, ouvert tout de suite dans l'éditeur (curseur dans le titre) */
export function createPage(at: { x: number; y: number }, parentId: string | null = null) {
  const node: PageNode = { ...baseNode(at, parentId), kind: 'page', name: '', doc: { type: 'doc', content: [{ type: 'paragraph' }] } }
  const id = insertNode(node)
  set({ pageOpen: { id, focusTitle: true } })
  return id
}

/** Tuile « Tableau » (raccourci qui ouvre un autre tableau), pas encore posée */
export function boardLinkNode(at: { x: number; y: number }, boardId: string, title: string, parentId: string | null = null): BoardLinkNode {
  return { ...baseNode(at, parentId), kind: 'boardlink', name: title, boardId }
}

export function createBoardLink(at: { x: number; y: number }, boardId: string, title: string, parentId: string | null = null) {
  return insertNode(boardLinkNode(at, boardId, title, parentId))
}

export function createFrame(at: { x: number; y: number }, w = 640, h = 400, name = 'Zone') {
  const node: FrameNode = { ...baseNode(at), kind: 'frame', name, w: Math.round(w), h: Math.round(h) }
  return insertNode(node, true)
}

export function createText(at: { x: number; y: number }, text = '') {
  const node: TextNode = { ...baseNode(at), kind: 'text', text, size: 'h1' }
  return insertNode(node, !text)
}

export function createBookmark(at: { x: number; y: number }, url: string, parentId: string | null = null) {
  const host = prettyUrl(url).split('/')[0]
  return insertNode({ ...baseNode(at, parentId), kind: 'bookmark', name: host, url })
}

/** Crée une zone autour des éléments sélectionnés. */
export function frameAround(ids: string[]) {
  const { data, sizes } = get()
  const rects = ids
    .map((id) => data.nodes[id])
    .filter((n) => n && n.parentId === null)
    .map((n) => linkRect(n, sizes))
  if (!rects.length) return
  const x0 = Math.min(...rects.map((r) => r.x)) - 36
  const y0 = Math.min(...rects.map((r) => r.y)) - 64
  const x1 = Math.max(...rects.map((r) => r.x + r.w)) + 36
  const y1 = Math.max(...rects.map((r) => r.y + r.h)) + 36
  createFrame({ x: x0, y: y0 }, x1 - x0, y1 - y0)
}

// ---------- Modifications ----------

export function select(ids: string[]) {
  set({ selection: ids, selectedLink: null })
}

export function setTitle(title: string) {
  commit((d) => (d.title === title ? d : { ...d, title }))
}

export function renameNode(id: string, name: string) {
  const clean = name.trim()
  const n = get().data.nodes[id]
  if (!n || (!clean && n.kind !== 'frame')) return
  commit((d) => updateNodes(d, [id], (x) => (x.name === clean ? x : { ...x, name: clean })))
}

export function setNoteText(id: string, text: string) {
  commit((d) =>
    updateNodes(d, [id], (n) => ((n.kind === 'note' || n.kind === 'text') && n.text !== text ? { ...n, text } : n)),
  )
}

/** Ajoute l'étiquette à tous les éléments, ou la retire si tous l'ont déjà. */
export function toggleTag(ids: string[], labelId: string) {
  const { nodes } = get().data
  const all = ids.every((id) => nodes[id]?.tags?.includes(labelId))
  commit((d) =>
    updateNodes(d, ids, (n) => {
      const tags = n.tags ?? []
      const next = all ? tags.filter((t) => t !== labelId) : tags.includes(labelId) ? tags : [...tags, labelId]
      return { ...n, tags: next }
    }),
  )
}

/** Met des éléments dans un dossier. À utiliser dans commit() ou patch(). */
export function moveIntoFolder(d: BoardData, ids: string[], folderId: string): BoardData {
  const movable = topLevelOnly(d.nodes, ids)
  if (!canMoveInto(d.nodes, movable, folderId)) return d
  return updateNodes(d, movable, (n) => (n.parentId === folderId ? n : { ...n, parentId: folderId }))
}

/** Sort des éléments sur le tableau, en cascade à partir de `at`. */
export function moveToCanvas(d: BoardData, ids: string[], at: { x: number; y: number }): BoardData {
  const movable = topLevelOnly(d.nodes, ids)
  let z = maxZ(d)
  let i = 0
  return updateNodes(d, movable, (n) => {
    const k = i++
    return { ...n, parentId: null, x: Math.round(at.x + k * 28), y: Math.round(at.y + k * 28), z: ++z }
  })
}

export function deleteNodes(ids: string[]) {
  const s = get()
  const all = descendantsOf(s.data.nodes, ids.filter((id) => s.data.nodes[id]))
  if (!all.size) return
  commit((d) => {
    const nodes = { ...d.nodes }
    all.forEach((id) => delete nodes[id])
    const links: Record<string, Link> = {}
    for (const lid in d.links) {
      const l = d.links[lid]
      if (!all.has(l.from) && !all.has(l.to)) links[lid] = l
    }
    return { ...d, nodes, links }
  })
  set({ selection: [], editingId: null, previewId: null })
  showToast(all.size === 1 ? 'Élément supprimé' : `${all.size} éléments supprimés`, true)
}

export function toggleExpanded(id: string, value?: boolean) {
  set((s) => ({ expanded: { ...s.expanded, [id]: value ?? !s.expanded[id] } }))
}

// ---------- Liens ----------

export function createLink(from: string, to: string) {
  if (from === to) return
  const s = get()
  const exists = Object.values(s.data.links).some((l) => l.from === from && l.to === to)
  if (exists) return
  const id = uid()
  commit((d) => ({ ...d, links: { ...d.links, [id]: { id, from, to, label: '' } } }))
  set({ selectedLink: id, selection: [] })
}

export function deleteLink(id: string) {
  commit((d) => {
    if (!d.links[id]) return d
    const links = { ...d.links }
    delete links[id]
    return { ...d, links }
  })
  set({ selectedLink: null })
}

export function setLinkLabel(id: string, label: string) {
  commit((d) => {
    const l = d.links[id]
    if (!l || l.label === label) return d
    return { ...d, links: { ...d.links, [id]: { ...l, label } } }
  })
}

export function reverseLink(id: string) {
  commit((d) => {
    const l = d.links[id]
    if (!l) return d
    return { ...d, links: { ...d.links, [id]: { ...l, from: l.to, to: l.from } } }
  })
}

// ---------- Interface ----------

let toastTimer: number | undefined
let toastSeq = 0

/** `undoable` : bouton « Annuler » (true : annule la dernière modification du tableau ouvert) */
export function showToast(message: string, undoable: boolean | (() => void) = false) {
  window.clearTimeout(toastTimer)
  set({ toast: { id: ++toastSeq, message, undo: !!undoable, onUndo: typeof undoable === 'function' ? undoable : undefined } })
  toastTimer = window.setTimeout(() => set({ toast: null }), 4500)
}

export function hideToast() {
  window.clearTimeout(toastTimer)
  set({ toast: null })
}

export function openMenu(x: number, y: number, items: MenuItem[], above = false) {
  set({ menu: { x, y, items, above } })
}

export function closeMenu() {
  if (get().menu) set({ menu: null })
}

export function askText(title: string, opts: { value?: string; placeholder?: string; confirmLabel?: string; message?: string }, onConfirm: (v: string) => void) {
  set({
    dialog: {
      title,
      message: opts.message,
      input: { value: opts.value ?? '', placeholder: opts.placeholder },
      confirmLabel: opts.confirmLabel ?? 'OK',
      onConfirm,
    },
  })
}

export function confirmDialog(title: string, message: string, confirmLabel: string, onConfirm: () => void) {
  set({ dialog: { title, message, confirmLabel, danger: true, onConfirm: () => onConfirm() } })
}

let flashTimer: number | undefined

export function flash(id: string) {
  window.clearTimeout(flashTimer)
  set({ flashId: id })
  flashTimer = window.setTimeout(() => set({ flashId: null }), 1700)
}

export function setSidebar(open: boolean) {
  set({ sidebarOpen: open })
  try {
    localStorage.setItem('tableau:sidebar', open ? '1' : '0')
  } catch {
    /* stockage indisponible */
  }
}

// ---------- Commentaires ----------

export function addComment(nodeId: string, text: string) {
  const clean = text.trim()
  if (!clean) return
  const acc = get().account
  const c = { id: uid(), text: clean, author: acc?.name ?? 'Moi', authorId: acc?.id ?? 'local', at: Date.now() }
  commit((d) => updateNodes(d, [nodeId], (n) => ({ ...n, comments: [...(n.comments ?? []), c] })))
  markRead(nodeId)
}

export function deleteComment(nodeId: string, commentId: string) {
  commit((d) => updateNodes(d, [nodeId], (n) => ({ ...n, comments: (n.comments ?? []).filter((c) => c.id !== commentId) })))
}

export function markRead(nodeId: string) {
  const readAt = { ...get().readAt, [nodeId]: Date.now() }
  set({ readAt })
  writePref('tableau:read', readAt)
}

export function setHoverPreview(on: boolean) {
  set({ hoverPreview: on })
  writePref('tableau:hover-preview', on)
}

// ---------- Thème ----------

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  const dark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1b1b1d' : '#f7f7f5')
}

export function setTheme(theme: Theme) {
  set({ theme })
  writePref('tableau:theme', theme)
  applyTheme(theme)
}
