// Plusieurs tableaux : sauvegarde locale (IndexedDB), changement de tableau, étiquettes.

import { buildBoardTree, treeDescendants } from './boardTree'
import { blobDelete, blobKeys, kvDelete, kvGet, kvSet } from './db'
import { boardLinkNode, commit, emptyBoard, flash, freeSpot, freeSpotIn, showToast, useBoard, viewportCenterWorld, type NestMove } from './store'
import type { BoardData, BoardMeta, BoardNode, Label, Link, Viewport } from './types'
import { ICON_H, ICON_W, boardLinksOf, maxZ, sameLinks, screenToWorld, uid } from './utils'

export const INDEX_KEY = 'boards-index'
const LABELS_KEY = 'labels'
export const boardKey = (id: string) => `board:${id}`

/** Identifiant unique (aussi entre utilisateurs, pour la version en ligne) */
export const newBoardId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : uid() + uid())

/** Points d'accroche pour la synchronisation en ligne (remplis par cloud.ts une fois connecté). */
export const boardHooks: {
  created?: (meta: BoardMeta) => void
  metaChanged?: (meta: BoardMeta, changes: { title?: string; icon?: string }) => void
  deleted?: (metas: BoardMeta[]) => Promise<void>
  opened?: (id: string) => void
  /** un tableau fermé a été modifié sur cet appareil (tuile rangée…) : à envoyer en ligne */
  edited?: (id: string, change: BoardChange) => void
} = {}

export interface BoardRecord {
  data: BoardData
  viewport: Viewport
  expanded: Record<string, boolean>
}

export interface IndexRecord {
  boards: BoardMeta[]
  currentId: string
}

export const DEFAULT_LABELS: Label[] = [
  { id: 'urgent', name: 'Urgent', color: '#E5484D' },
  { id: 'important', name: 'Important', color: '#F76808' },
  { id: 'attente', name: 'En attente', color: '#E5A800' },
  { id: 'fait', name: 'Terminé', color: '#30A46C' },
  { id: 'idee', name: 'Idée', color: '#8E4EC6' },
  { id: 'perso', name: 'Perso', color: '#0A7AFF' },
]

export const LABEL_COLORS = ['#E5484D', '#F76808', '#E5A800', '#30A46C', '#12A594', '#0A7AFF', '#3E63DD', '#8E4EC6', '#D6409F', '#8E8E93']

/** Pastilles « couleur » des menus (Kanban…) : « aucune » puis la palette */
export const COLOR_SWATCHES: { id: string; title: string; color?: string }[] = [
  { id: 'none', title: 'Aucune' },
  ...LABEL_COLORS.map((c) => ({ id: c, title: c, color: c })),
]

export const BOARD_ICONS = ['📋', '📁', '💡', '🎯', '🚀', '📚', '💼', '🎨', '🧪', '🏠', '✈️', '⭐️']

const get = useBoard.getState
const set = useBoard.setState
export const defaultViewport = (): Viewport => ({ x: 80, y: 90, zoom: 1 })

let boardTimer: number | undefined
let indexTimer: number | undefined
let labelsTimer: number | undefined
let dirty = false
let dataChanged = false

function snapshot(): BoardRecord {
  const { data, viewport, expanded } = get()
  return { data, viewport, expanded }
}

function saveIndex() {
  const { boards, boardId } = get()
  kvSet(INDEX_KEY, { boards, currentId: boardId }).catch((e) => console.error('Index non enregistré', e))
}

function saveIndexSoon() {
  window.clearTimeout(indexTimer)
  indexTimer = window.setTimeout(saveIndex, 250)
}

/** Enregistre tout de suite le tableau ouvert (s'il a changé). */
export function flushBoard(): Promise<unknown> {
  window.clearTimeout(boardTimer)
  if (!dirty) return Promise.resolve()
  dirty = false
  const s = get()
  const saving = kvSet(boardKey(s.boardId), snapshot()).catch((e) => console.error('Tableau non enregistré', e))
  if (dataChanged) {
    dataChanged = false
    set({
      boards: s.boards.map((b) =>
        b.id === s.boardId
          ? { ...b, title: s.data.title, updatedAt: Date.now(), count: Object.keys(s.data.nodes).length, links: boardLinksOf(s.data) }
          : b,
      ),
    })
  }
  return saving
}

/** Copies en ligne des autres tableaux mises à jour : leurs raccourcis aussi (arborescence du menu). */
type OtherBoards = Record<string, { title: string; data: BoardData }>

function linksFromOtherBoards(next: OtherBoards, prev: OtherBoards) {
  const s = get()
  let changed = false
  const boards = s.boards.map((b) => {
    const o = next[b.id]
    if (!o || o === prev[b.id] || b.id === s.boardId) return b
    const links = boardLinksOf(o.data)
    if (sameLinks(links, b.links)) return b
    changed = true
    return { ...b, links }
  })
  if (changed) set({ boards })
}

/** Tableaux dont on ne connaît pas encore les raccourcis (version précédente, autre appareil…). */
async function fillMissingLinks() {
  const found = new Map<string, Record<string, number>>()
  for (const b of get().boards) {
    if (b.links) continue
    const s = get()
    const data = b.id === s.boardId ? s.data : (s.otherBoards[b.id]?.data ?? (await kvGet<BoardRecord>(boardKey(b.id)))?.data)
    if (data) found.set(b.id, boardLinksOf(data))
  }
  if (found.size) set((s) => ({ boards: s.boards.map((b) => (!b.links && found.has(b.id) ? { ...b, links: found.get(b.id) } : b)) }))
}

function startAutosave() {
  useBoard.subscribe((s, prev) => {
    if (s.loaded && s.otherBoards !== prev.otherBoards) {
      const [next, before] = [s.otherBoards, prev.otherBoards]
      queueMicrotask(() => linksFromOtherBoards(next, before))
    }
    if (!s.loaded || s.boardId !== prev.boardId) return
    if (s.data !== prev.data || s.viewport !== prev.viewport || s.expanded !== prev.expanded) {
      dirty = true
      if (s.data !== prev.data) dataChanged = true
      window.clearTimeout(boardTimer)
      boardTimer = window.setTimeout(flushBoard, 400)
    }
    if (s.boards !== prev.boards) saveIndexSoon()
    if (s.labels !== prev.labels) {
      window.clearTimeout(labelsTimer)
      labelsTimer = window.setTimeout(() => kvSet(LABELS_KEY, get().labels), 250)
    }
  })
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushBoard())
  window.addEventListener('pagehide', flushBoard)
}

export async function loadBoardRecord(id: string): Promise<BoardRecord | null> {
  if (id === get().boardId) return snapshot()
  return (await kvGet<BoardRecord>(boardKey(id))) ?? null
}

/** Supprime les fichiers qu'aucun tableau n'utilise plus. */
async function collectGarbage() {
  const s = get()
  const used = new Set<string>()
  const scan = (d: BoardData) => {
    for (const id in d.nodes) {
      const n = d.nodes[id]
      if (n.kind === 'file') used.add(n.blobId)
    }
  }
  for (const b of s.boards) {
    const rec = await loadBoardRecord(b.id)
    if (!rec) return // prudence : on ne supprime rien si un tableau est illisible
    scan(rec.data)
  }
  ;[...s.past, ...s.future].forEach(scan)
  const keys = await blobKeys()
  await Promise.all(keys.filter((k) => !used.has(String(k))).map((k) => blobDelete(String(k))))
}

export async function loadApp() {
  try {
    let index = await kvGet<IndexRecord>(INDEX_KEY)
    if (!index?.boards?.length) {
      // Première ouverture, ou ancienne version avec un seul tableau
      const legacy = await kvGet<BoardRecord>('board-v1')
      const rec: BoardRecord = legacy?.data ? legacy : { data: emptyBoard('Mon tableau'), viewport: defaultViewport(), expanded: {} }
      const id = uid()
      const now = Date.now()
      await kvSet(boardKey(id), rec)
      index = {
        boards: [{ id, title: rec.data.title, icon: '📋', createdAt: now, updatedAt: now, count: Object.keys(rec.data.nodes).length }],
        currentId: id,
      }
      await kvSet(INDEX_KEY, index)
      if (legacy) await kvDelete('board-v1')
    }
    const labels = (await kvGet<Label[]>(LABELS_KEY)) ?? DEFAULT_LABELS
    const currentId = index.boards.some((b) => b.id === index!.currentId) ? index.currentId : index.boards[0].id
    const rec = await kvGet<BoardRecord>(boardKey(currentId))
    set({
      boards: index.boards,
      boardId: currentId,
      labels,
      data: rec?.data ?? emptyBoard(),
      viewport: rec?.viewport ?? defaultViewport(),
      expanded: rec?.expanded ?? {},
    })
    window.setTimeout(() => collectGarbage().catch(() => {}), 1500)
  } catch (e) {
    console.error('Chargement impossible', e)
    const id = uid()
    set({ boardId: id, boards: [{ id, title: '', icon: '📋', createdAt: Date.now(), updatedAt: Date.now(), count: 0 }], labels: DEFAULT_LABELS })
  }
  set({ loaded: true })
  startAutosave()
  fillMissingLinks().catch(() => {})
}

// ---------- Actions sur les tableaux ----------

let switchQueue: Promise<unknown> = Promise.resolve()

/**
 * Ouvre un tableau. `trail` : chemin des tableaux d'où l'on vient (raccourcis), vidé sinon.
 * Les ouvertures passent l'une après l'autre : un double-clic ou des clics rapides
 * n'ouvrent pas deux fois le même tableau.
 */
export function switchBoard(id: string, opts: { trail?: string[] } = {}): Promise<void> {
  const run = switchQueue.then(() => doSwitchBoard(id, opts))
  switchQueue = run.catch(() => {})
  return run
}

async function doSwitchBoard(id: string, opts: { trail?: string[] }) {
  const s = get()
  if (id === s.boardId || !s.boards.some((b) => b.id === id)) return
  set({ boardTrail: opts.trail ?? [] })
  flushBoard()
  const rec = await kvGet<BoardRecord>(boardKey(id))
  const meta = get().boards.find((b) => b.id === id)
  // La copie en ligne du tableau qu'on quitte reprend ses dernières modifications
  const leaving = get()
  const otherBoards = leaving.otherBoards[leaving.boardId]
    ? { ...leaving.otherBoards, [leaving.boardId]: { title: leaving.data.title, data: leaving.data } }
    : leaving.otherBoards
  set({
    otherBoards,
    boardId: id,
    data: rec?.data ?? emptyBoard(meta?.title ?? ''),
    viewport: rec?.viewport ?? defaultViewport(),
    expanded: rec?.expanded ?? {},
    past: [],
    future: [],
    selection: [],
    selectedLink: null,
    editingId: null,
    editingLinkId: null,
    previewId: null,
    cardEditor: null,
    pageOpen: null,
    tagFilter: null,
    sizes: {},
    menu: null,
    cursors: {},
    peers: [],
  })
  saveIndexSoon()
  boardHooks.opened?.(id)
  // l'« Annuler » du tableau quitté est vidé : ses fichiers supprimés libèrent la place de l'appareil
  window.setTimeout(() => collectGarbage().catch(() => {}), 2000)
}

export async function createBoard(title = '', icon?: string, open = true) {
  const id = newBoardId()
  const now = Date.now()
  const used = new Set(get().boards.map((b) => b.icon))
  const meta: BoardMeta = {
    id,
    title,
    icon: icon ?? BOARD_ICONS.find((i) => !used.has(i)) ?? '📋',
    createdAt: now,
    updatedAt: now,
    count: 0,
  }
  await kvSet(boardKey(id), { data: emptyBoard(title), viewport: defaultViewport(), expanded: {} })
  set((s) => ({ boards: [...s.boards, meta] }))
  boardHooks.created?.(meta)
  if (open) await switchBoard(id)
  return id
}

/** Raccourci : ouvre le tableau cible en retenant d'où l'on vient. */
export async function openLinkedBoard(targetId: string) {
  const s = get()
  if (!s.boards.some((b) => b.id === targetId)) {
    showToast('Ce tableau n’existe plus ou n’est pas partagé avec vous')
    return
  }
  if (targetId === s.boardId) return
  // Revenir à un tableau déjà dans le chemin : on reprend le chemin à cet endroit (pas de boucle)
  const i = s.boardTrail.indexOf(targetId)
  await switchBoard(targetId, { trail: i >= 0 ? s.boardTrail.slice(0, i) : [...s.boardTrail, s.boardId] })
}

/** Revient au tableau précédent (celui qui contenait le raccourci). */
export async function goBackBoard() {
  const trail = get().boardTrail
  const prev = trail[trail.length - 1]
  if (!prev) return
  if (!get().boards.some((b) => b.id === prev)) return set({ boardTrail: [] })
  await switchBoard(prev, { trail: trail.slice(0, -1) })
}

export async function renameBoard(id: string, title: string) {
  const clean = title.trim()
  if (id === get().boardId) {
    useBoard.setState((s) => ({ data: { ...s.data, title: clean } }))
  } else {
    const rec = await kvGet<BoardRecord>(boardKey(id))
    if (rec) await kvSet(boardKey(id), { ...rec, data: { ...rec.data, title: clean } })
  }
  set((s) => ({ boards: s.boards.map((b) => (b.id === id ? { ...b, title: clean } : b)) }))
  const meta = get().boards.find((b) => b.id === id)
  if (meta && id !== get().boardId) boardHooks.metaChanged?.(meta, { title: clean })
}

export function setBoardIcon(id: string, icon: string) {
  set((s) => ({ boards: s.boards.map((b) => (b.id === id ? { ...b, icon } : b)) }))
  const meta = get().boards.find((b) => b.id === id)
  if (meta) boardHooks.metaChanged?.(meta, { icon })
}

export function moveBoard(id: string, toIndex: number) {
  set((s) => {
    const list = s.boards.filter((b) => b.id !== id)
    const item = s.boards.find((b) => b.id === id)
    if (!item) return {}
    list.splice(Math.max(0, Math.min(toIndex, list.length)), 0, item)
    return { boards: list }
  })
}

export async function duplicateBoards(ids: string[]) {
  flushBoard()
  const now = Date.now()
  const created: { meta: BoardMeta; src: string }[] = []
  for (const id of ids) {
    const rec = await loadBoardRecord(id)
    const meta = get().boards.find((b) => b.id === id)
    if (!rec || !meta) continue
    const newId = newBoardId()
    const title = `${rec.data.title || 'Sans titre'} (copie)`
    // Les fichiers sont partagés : pas besoin de les recopier
    await kvSet(boardKey(newId), { ...rec, data: { ...rec.data, title } })
    created.push({ src: id, meta: { ...meta, id: newId, title, createdAt: now, updatedAt: now, cloud: false, owner: undefined, shared: false } })
  }
  set((s) => {
    const list = [...s.boards]
    for (const { meta, src } of created) {
      const srcIndex = list.findIndex((b) => b.id === src)
      list.splice(srcIndex + 1, 0, meta)
    }
    return { boards: list, boardSelection: created.map((c) => c.meta.id) }
  })
  created.forEach((c) => boardHooks.created?.(c.meta))
  showToast(created.length === 1 ? 'Tableau dupliqué' : `${created.length} tableaux dupliqués`)
}

export async function deleteBoards(ids: string[]) {
  await boardHooks.deleted?.(get().boards.filter((b) => ids.includes(b.id)))
  await removeBoardsLocally(ids)
  showToast(ids.length === 1 ? 'Tableau supprimé' : `${ids.length} tableaux supprimés`)
}

/** Retire des tableaux de cet appareil (sans toucher à la version en ligne). */
export async function removeBoardsLocally(ids: string[]) {
  const s = get()
  const remaining = s.boards.filter((b) => !ids.includes(b.id))
  await Promise.all(ids.map((id) => kvDelete(boardKey(id))))
  if (ids.includes(s.boardId)) {
    dirty = false
    if (remaining.length) {
      set({ boards: remaining, boardSelection: [] })
      // force le chargement du premier tableau restant
      set({ boardId: '' })
      await switchBoard(remaining[0].id)
    } else {
      set({ boards: [], boardSelection: [], boardId: '' })
      await createBoard('Mon tableau')
    }
  } else {
    set({ boards: remaining, boardSelection: [] })
  }
  saveIndexSoon()
  window.setTimeout(() => collectGarbage().catch(() => {}), 500)
}

/** Ajoute des tableaux complets (import d'une sauvegarde). */
export async function addBoards(records: { meta: Omit<BoardMeta, 'id'>; record: BoardRecord }[]) {
  const metas: BoardMeta[] = []
  for (const { meta, record } of records) {
    const id = newBoardId()
    await kvSet(boardKey(id), record)
    metas.push({ ...meta, id, cloud: false, owner: undefined, shared: false })
  }
  set((s) => ({ boards: [...s.boards, ...metas] }))
  metas.forEach((m) => boardHooks.created?.(m))
  if (metas[0]) await switchBoard(metas[0].id)
}

// ---------- Ranger un tableau dans un autre (arborescence du menu) ----------

/** Modification d'un tableau : éléments ajoutés (ou remplacés) et retirés, flèches aussi */
export interface BoardChange {
  nodes: Record<string, BoardNode>
  deleted: string[]
  links: Record<string, Link>
  deletedLinks: string[]
}

const emptyChange = (): BoardChange => ({ nodes: {}, deleted: [], links: {}, deletedLinks: [] })
const isEmptyChange = (c: BoardChange) => !Object.keys(c.nodes).length && !c.deleted.length && !Object.keys(c.links).length && !c.deletedLinks.length

export function applyChange(d: BoardData, c: BoardChange): BoardData {
  const nodes = { ...d.nodes }
  for (const id of c.deleted) delete nodes[id]
  Object.assign(nodes, c.nodes)
  const links = { ...d.links }
  for (const id of c.deletedLinks) delete links[id]
  Object.assign(links, c.links)
  return { ...d, nodes, links }
}

/** Modifie un tableau : celui ouvert passe par l'historique, un autre est enregistré (et envoyé en ligne) directement. */
export async function changeBoard(id: string, change: BoardChange) {
  if (isEmptyChange(change)) return
  if (id === get().boardId) {
    commit((d) => applyChange(d, change))
    set((s) => ({ selection: s.selection.filter((x) => s.data.nodes[x]) }))
    return
  }
  const meta = get().boards.find((b) => b.id === id)
  if (!meta) return
  const rec = await kvGet<BoardRecord>(boardKey(id))
  const data = applyChange(rec?.data ?? get().otherBoards[id]?.data ?? emptyBoard(meta.title), change)
  await kvSet(boardKey(id), { data, viewport: rec?.viewport ?? defaultViewport(), expanded: rec?.expanded ?? {} })
  const s = get()
  const o = s.otherBoards[id]
  const otherBoards = o ? { ...s.otherBoards, [id]: { title: o.title, data: applyChange(o.data, change) } } : s.otherBoards
  const fresh = otherBoards[id]?.data ?? data
  set({
    otherBoards,
    boards: s.boards.map((b) =>
      b.id === id ? { ...b, updatedAt: Date.now(), count: Object.keys(fresh.nodes).length, links: boardLinksOf(fresh) } : b,
    ),
  })
  boardHooks.edited?.(id, change)
}

const titleOfBoard = (id: string) => {
  const s = get()
  return (id === s.boardId ? s.data.title : s.boards.find((b) => b.id === id)?.title) || 'Sans titre'
}

/** Arborescence du moment (le tableau ouvert compte avec ses tuiles actuelles) */
export function currentBoardTree(linksOf?: (b: BoardMeta) => Record<string, number>) {
  const s = get()
  return buildBoardTree(
    s.boards,
    linksOf ?? ((b) => (b.id === s.boardId ? boardLinksOf(s.data) : (b.links ?? {}))),
    (b) => titleOfBoard(b.id),
  )
}

/** Copies d'un tableau où chercher ses tuiles : celui ouvert, sinon la copie en ligne et celle de l'appareil */
async function boardCopies(id: string): Promise<{ copies: BoardData[]; viewport: Viewport }> {
  const s = get()
  if (id === s.boardId) return { copies: [s.data], viewport: s.viewport }
  const rec = await kvGet<BoardRecord>(boardKey(id))
  const copies = [get().otherBoards[id]?.data, rec?.data].filter((d): d is BoardData => !!d)
  return { copies, viewport: rec?.viewport ?? defaultViewport() }
}

/** Peut-on ranger `id` (venant de `from`) dans `to` ? Pas dans lui-même ni dans un tableau qu'il contient. */
export function canNest(tree: ReturnType<typeof currentBoardTree>, m: NestMove, to: string | null) {
  if (to === null) return m.from !== null
  return m.id !== to && m.from !== to && !treeDescendants(tree, m.id).has(to)
}

let revealSeq = 0

/**
 * Range des tableaux dans `to` (null : au premier niveau), comme on range un dossier dans le Finder :
 * leur tuile quitte le tableau `from`, et `to` reçoit une tuile s'il n'en a pas déjà une.
 * Un bouton « Annuler » remet tout comme avant.
 */
export async function nestBoards(moves: NestMove[], to: string | null) {
  const s = get()
  if (to && !s.boards.some((b) => b.id === to)) return
  const tree = currentBoardTree()
  const ids = new Set(moves.map((m) => m.id))
  // Un tableau rangé dans un autre tableau déplacé voyage avec lui
  const inside = new Set([...ids].flatMap((id) => [...treeDescendants(tree, id)]))
  const seen = new Set<string>()
  const valid = moves.filter((m) => {
    if (seen.has(m.id) || inside.has(m.id) || !s.boards.some((b) => b.id === m.id)) return false
    seen.add(m.id)
    return canNest(tree, m, to)
  })
  if (!valid.length) {
    if (to && moves.some((m) => m.id === to || treeDescendants(tree, m.id).has(to)))
      showToast('Impossible de ranger un tableau dans lui-même ou dans un tableau qu’il contient')
    return
  }

  const changes = new Map<string, BoardChange>()
  const undos = new Map<string, BoardChange>()
  const entry = (map: Map<string, BoardChange>, id: string) => {
    if (!map.has(id)) map.set(id, emptyChange())
    return map.get(id)!
  }

  // 1. Les tuiles quittent leur ancien tableau (avec les flèches qui y sont reliées)
  for (const from of new Set(valid.map((m) => m.from).filter((f): f is string => !!f))) {
    const leaving = new Set(valid.filter((m) => m.from === from).map((m) => m.id))
    const { copies } = await boardCopies(from)
    const ch = entry(changes, from)
    const inv = entry(undos, from)
    for (const d of copies)
      for (const n of Object.values(d.nodes))
        if (n.kind === 'boardlink' && leaving.has(n.boardId) && !(n.id in inv.nodes)) {
          ch.deleted.push(n.id)
          inv.nodes[n.id] = n
        }
    const gone = new Set(ch.deleted)
    for (const d of copies)
      for (const l of Object.values(d.links))
        if ((gone.has(l.from) || gone.has(l.to)) && !(l.id in inv.links)) {
          ch.deletedLinks.push(l.id)
          inv.links[l.id] = l
        }
  }

  // 2. Le nouveau tableau reçoit une tuile pour chacun (à une place libre, au centre de sa vue)
  const placed: string[] = []
  if (to) {
    const { copies, viewport } = await boardCopies(to)
    const open = to === get().boardId
    let work = copies[0] ?? emptyBoard()
    const has = new Set(copies.flatMap((d) => Object.values(d.nodes).flatMap((n) => (n.kind === 'boardlink' ? [n.boardId] : []))))
    const c = open ? viewportCenterWorld() : screenToWorld(viewport, window.innerWidth / 2, window.innerHeight / 2)
    const at = { x: c.x - ICON_W / 2, y: c.y - ICON_H / 2 }
    const ch = entry(changes, to)
    const inv = entry(undos, to)
    for (const m of valid) {
      if (has.has(m.id)) continue
      has.add(m.id)
      const p = open ? freeSpot(at, ICON_W, ICON_H + 36, work) : freeSpotIn(work, {}, at)
      const node = { ...boardLinkNode(p, m.id, titleOfBoard(m.id)), z: maxZ(work) + 1 }
      ch.nodes[node.id] = node
      inv.deleted.push(node.id)
      placed.push(node.id)
      work = applyChange(work, { ...emptyChange(), nodes: { [node.id]: node } })
    }

    // Une tuile « retour » (vers un tableau au-dessus) peut renverser l'arbre : on vérifie le résultat avant
    const after = currentBoardTree((b) => {
      const now = b.id === get().boardId ? boardLinksOf(get().data) : (b.links ?? {})
      const next = { ...now }
      for (const m of valid) if (m.from === b.id) delete next[m.id]
      if (b.id === to) for (const n of Object.values(ch.nodes)) if (n.kind === 'boardlink') next[n.boardId] = n.createdAt
      return next
    })
    const stray = valid.find((m) => !(after.parents.get(m.id) ?? []).includes(to))
    if (stray) {
      showToast(`Impossible : « ${titleOfBoard(stray.id)} » contient un raccourci qui mène déjà à « ${titleOfBoard(to)} »`)
      return
    }
  }

  for (const [id, ch] of changes) await changeBoard(id, ch)
  if (to === get().boardId && placed.length) {
    set({ selection: placed })
    flash(placed[0])
  }

  set({ revealBoards: { ids: valid.map((m) => m.id), parent: to, seq: ++revealSeq } })
  const one = valid.length === 1
  const what = one ? `« ${titleOfBoard(valid[0].id)} »` : `${valid.length} tableaux`
  const from = valid[0].from
  showToast(
    to
      ? `${what} rangé${one ? '' : 's'} dans « ${titleOfBoard(to)} »`
      : one && from
        ? `${what} sorti de « ${titleOfBoard(from)} »`
        : `${what} remis au premier niveau`,
    async () => {
      for (const [id, ch] of undos) await changeBoard(id, ch)
      set({ revealBoards: { ids: valid.map((m) => m.id), parent: from, seq: ++revealSeq } })
    },
  )
}

// ---------- Étiquettes ----------

export function addLabel(name: string, color: string) {
  const id = uid()
  set((s) => ({ labels: [...s.labels, { id, name, color }] }))
  return id
}

export function updateLabel(id: string, patch: Partial<Label>) {
  set((s) => ({ labels: s.labels.map((l) => (l.id === id ? { ...l, ...patch } : l)) }))
}

export function deleteLabel(id: string) {
  set((s) => ({ labels: s.labels.filter((l) => l.id !== id), tagFilter: s.tagFilter === id ? null : s.tagFilter }))
}

export function mergeLabels(incoming: Label[]) {
  set((s) => {
    const have = new Set(s.labels.map((l) => l.id))
    return { labels: [...s.labels, ...incoming.filter((l) => !have.has(l.id))] }
  })
}
