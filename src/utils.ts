import type { BoardData, BoardNode, FileNode, NodeKind, Rect, Size, Viewport } from './types'

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

// ---------- Tailles des éléments ----------

export const ICON_W = 96
export const ICON_H = 80
export const NOTE_W = 220
export const CHECKLIST_W = 250
export const BOOKMARK_W = 260
export const PAGE_W = 280

const AUTO_DEFAULT: Partial<Record<NodeKind, Size>> = {
  note: { w: NOTE_W, h: 96 },
  checklist: { w: CHECKLIST_W, h: 150 },
  kanban: { w: 780, h: 260 },
  text: { w: 220, h: 44 },
  bookmark: { w: BOOKMARK_W, h: 62 },
  calendar: { w: 840, h: 660 },
  page: { w: PAGE_W, h: 190 },
}

/** Taille du « corps » d'un élément ; certaines sont mesurées dans le DOM (`sizes`). */
export function bodySize(n: BoardNode, sizes: Record<string, Size>): Size {
  switch (n.kind) {
    case 'folder':
    case 'boardlink':
      return { w: ICON_W, h: ICON_H }
    case 'file':
      if (n.embed) return { w: n.dw ?? 440, h: n.dh ?? 560 }
      return n.w && n.h ? { w: n.w, h: n.h } : { w: ICON_W, h: ICON_H }
    case 'frame':
      return { w: n.w, h: n.h }
    default: {
      if (sizes[n.id]) return sizes[n.id]
      const d = AUTO_DEFAULT[n.kind]!
      return 'w' in n && n.w ? { w: n.w, h: d.h } : d
    }
  }
}

export const KANBAN_COL_W = 236

/** Éléments dont on peut changer la taille avec la poignée */
export function isResizable(n: BoardNode) {
  return (
    n.kind === 'note' ||
    n.kind === 'checklist' ||
    n.kind === 'bookmark' ||
    n.kind === 'text' ||
    n.kind === 'kanban' ||
    n.kind === 'calendar' ||
    n.kind === 'page' ||
    (n.kind === 'file' && !!n.embed) ||
    isImageNode(n)
  )
}

/** Nouvelle taille d'un élément pendant un redimensionnement. `free` : sans garder les proportions (images). */
export function resized(n: BoardNode, w: number, h: number, start: Size, free: boolean): BoardNode {
  const r = Math.round
  switch (n.kind) {
    case 'file': {
      if (n.embed) return { ...n, dw: clamp(r(w), 260, 2000), dh: clamp(r(h), 220, 2400) }
      if (!n.w || !n.h) return n
      if (!free) {
        const k = Math.max(w / start.w, h / start.h)
        w = start.w * k
        h = start.h * k
      }
      return { ...n, w: clamp(r(w), 40, 2400), h: clamp(r(h), 40, 2400) }
    }
    case 'note':
      return { ...n, w: clamp(r(w), 140, 1000) }
    case 'checklist':
      return { ...n, w: clamp(r(w), 180, 1000) }
    case 'bookmark':
      return { ...n, w: clamp(r(w), 180, 800) }
    case 'text':
      return { ...n, w: clamp(r(w), 80, 1400) }
    case 'calendar':
      return { ...n, w: clamp(r(w), 560, 2000) }
    case 'page':
      return { ...n, w: clamp(r(w), 200, 900) }
    case 'kanban': {
      // largeur totale = marges + colonnes + espaces + bouton « Colonne »
      const cols = Math.max(1, n.columns.length)
      return { ...n, colW: clamp(r((w - 24 - 10 * cols - 96) / cols), 170, 520) }
    }
    default:
      return n
  }
}

/** Revient à la taille par défaut. */
export function resetSize(n: BoardNode): BoardNode {
  switch (n.kind) {
    case 'file': {
      if (n.embed) return { ...n, dw: undefined, dh: undefined }
      if (!n.w || !n.h) return n
      const k = 200 / Math.max(n.w, n.h)
      return { ...n, w: Math.round(n.w * k), h: Math.round(n.h * k) }
    }
    case 'kanban':
      return { ...n, colW: undefined }
    case 'note':
    case 'checklist':
    case 'bookmark':
    case 'text':
    case 'calendar':
    case 'page':
      return { ...n, w: undefined }
    default:
      return n
  }
}

export function bodyRect(n: BoardNode, sizes: Record<string, Size>): Rect {
  const s = bodySize(n, sizes)
  return { x: n.x, y: n.y, w: s.w, h: s.h }
}

/** Zone d'accroche des liens : inclut le nom (et la flèche des dossiers) pour ne pas les traverser. */
export function linkRect(n: BoardNode, sizes: Record<string, Size>): Rect {
  const r = bodyRect(n, sizes)
  if (n.kind === 'folder') return { x: r.x - 30, y: r.y, w: r.w + 30, h: r.h + 36 }
  if (n.kind === 'boardlink') return { x: r.x, y: r.y, w: r.w, h: r.h + 36 }
  if (n.kind === 'file' && !n.embed) return { x: r.x, y: r.y, w: r.w, h: r.h + 24 }
  return r
}

export function rectsIntersect(a: Rect, b: Rect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function rectContainsPoint(r: Rect, x: number, y: number) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

/** Point où le segment centre(rect) -> cible sort du rectangle (avec une marge). */
export function rectExitPoint(r: Rect, tx: number, ty: number, pad = 8) {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const dx = tx - cx
  const dy = ty - cy
  if (dx === 0 && dy === 0) return { x: cx, y: cy }
  const hw = r.w / 2 + pad
  const hh = r.h / 2 + pad
  const t = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity)
  return { x: cx + dx * t, y: cy + dy * t }
}

// ---------- Vue ----------

export const MIN_ZOOM = 0.15
export const MAX_ZOOM = 3

export function zoomAround(vp: Viewport, nextZoom: number, sx: number, sy: number): Viewport {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM)
  const k = zoom / vp.zoom
  return { zoom, x: sx - (sx - vp.x) * k, y: sy - (sy - vp.y) * k }
}

export function screenToWorld(vp: Viewport, sx: number, sy: number) {
  return { x: (sx - vp.x) / vp.zoom, y: (sy - vp.y) / vp.zoom }
}

// ---------- Arborescence ----------

/** Éléments qu'on peut ranger dans un dossier. */
export const BOXABLE = new Set<NodeKind>(['folder', 'file', 'note', 'bookmark', 'boardlink', 'page'])

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

/** Ordre alphabétique « naturel » (Projet 2 avant Projet 10, sans tenir compte des accents) */
export const compareText = (a: string, b: string) => collator.compare(a, b)

/** Tableaux vers lesquels ce tableau a des raccourcis (même rangés dans un dossier) → date de la première tuile. */
export function boardLinksOf(d: BoardData): Record<string, number> {
  const out: Record<string, number> = {}
  for (const id in d.nodes) {
    const n = d.nodes[id]
    if (n.kind === 'boardlink') out[n.boardId] = Math.min(out[n.boardId] ?? Infinity, n.createdAt || 0)
  }
  return out
}

export function sameLinks(a: Record<string, number> | undefined, b: Record<string, number> | undefined) {
  if (!a || !b) return false
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k])
}

export function sortForList(a: BoardNode, b: BoardNode) {
  if ((a.kind === 'folder') !== (b.kind === 'folder')) return a.kind === 'folder' ? -1 : 1
  return collator.compare(displayName(a), displayName(b))
}

export function childrenOf(nodes: Record<string, BoardNode>, parentId: string): BoardNode[] {
  const out: BoardNode[] = []
  for (const id in nodes) if (nodes[id].parentId === parentId) out.push(nodes[id])
  return out.sort(sortForList)
}

export function countChildren(nodes: Record<string, BoardNode>, parentId: string) {
  let c = 0
  for (const id in nodes) if (nodes[id].parentId === parentId) c++
  return c
}

/** Vrai si `id` est `ancestorId` ou se trouve (à n'importe quelle profondeur) dans ce dossier. */
export function isInside(nodes: Record<string, BoardNode>, id: string, ancestorId: string) {
  let cur: string | null = id
  let guard = 0
  while (cur && guard++ < 1000) {
    if (cur === ancestorId) return true
    cur = nodes[cur]?.parentId ?? null
  }
  return false
}

export function ancestorsOf(nodes: Record<string, BoardNode>, id: string): string[] {
  const out: string[] = []
  let p = nodes[id]?.parentId ?? null
  let guard = 0
  while (p && guard++ < 1000) {
    out.push(p)
    p = nodes[p]?.parentId ?? null
  }
  return out
}

export function rootAncestor(nodes: Record<string, BoardNode>, id: string): BoardNode | null {
  let n: BoardNode | undefined = nodes[id]
  let guard = 0
  while (n && n.parentId && guard++ < 1000) n = nodes[n.parentId]
  return n ?? null
}

export function descendantsOf(nodes: Record<string, BoardNode>, ids: string[]): Set<string> {
  const out = new Set(ids)
  let grew = true
  while (grew) {
    grew = false
    for (const id in nodes) {
      const p = nodes[id].parentId
      if (p && out.has(p) && !out.has(id)) {
        out.add(id)
        grew = true
      }
    }
  }
  return out
}

/** Garde seulement les éléments dont aucun ancêtre n'est aussi dans la liste. */
export function topLevelOnly(nodes: Record<string, BoardNode>, ids: string[]) {
  const set = new Set(ids)
  return ids.filter((id) => {
    let p = nodes[id]?.parentId
    while (p) {
      if (set.has(p)) return false
      p = nodes[p]?.parentId ?? null
    }
    return true
  })
}

export function canMoveInto(nodes: Record<string, BoardNode>, ids: string[], folderId: string) {
  if (nodes[folderId]?.kind !== 'folder') return false
  if (!ids.every((id) => nodes[id] && BOXABLE.has(nodes[id].kind))) return false
  return ids.every((id) => !isInside(nodes, folderId, id)) && ids.some((id) => nodes[id]?.parentId !== folderId)
}

export function maxZ(data: BoardData) {
  let z = 0
  for (const id in data.nodes) z = Math.max(z, data.nodes[id].z)
  return z
}

// ---------- Textes ----------

export function extOf(name: string) {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

const firstLine = (t: string) => t.trim().split('\n')[0]?.slice(0, 60) ?? ''

export function displayName(n: BoardNode) {
  switch (n.kind) {
    case 'note':
      return firstLine(n.text) || 'Note'
    case 'text':
      return firstLine(n.text) || 'Texte'
    case 'kanban':
      return n.name || 'Kanban'
    case 'checklist':
      return n.name || 'Liste'
    case 'frame':
      return n.name || 'Zone'
    case 'calendar':
      return n.name || 'Planning'
    case 'page':
      return n.name || 'Sans titre'
    default:
      return n.name
  }
}

export const KIND_LABEL: Record<NodeKind, string> = {
  folder: 'Dossier',
  file: 'Fichier',
  note: 'Note',
  bookmark: 'Lien web',
  kanban: 'Kanban',
  checklist: 'Liste',
  frame: 'Zone',
  text: 'Texte',
  calendar: 'Calendrier',
  boardlink: 'Tableau',
  page: 'Document',
}

/** Minuscules sans accents, pour la recherche. */
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

export function normalizeUrl(raw: string): string | null {
  let s = raw.trim()
  if (!s || /\s/.test(s)) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s
  try {
    const u = new URL(s)
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) return null
    return u.href
  } catch {
    return null
  }
}

export function prettyUrl(url: string) {
  try {
    const u = new URL(url)
    const path = u.pathname === '/' ? '' : u.pathname
    return (u.hostname.replace(/^www\./, '') + path).slice(0, 80)
  } catch {
    return url
  }
}

// ---------- Fichiers ----------

const TEXT_EXT = new Set(
  'txt md markdown csv tsv json js mjs cjs ts tsx jsx py rb go rs java c h cpp hpp cs swift kt php html htm css scss sass less xml yml yaml toml ini cfg conf log sh zsh bash sql env gitignore'.split(' '),
)

export type PreviewType = 'image' | 'pdf' | 'video' | 'audio' | 'text' | 'none'

export function previewType(n: FileNode): PreviewType {
  const ext = extOf(n.name)
  const m = n.mime
  if (m.startsWith('image/') && !['heic', 'heif', 'tif', 'tiff', 'psd'].includes(ext)) return 'image'
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('audio/')) return 'audio'
  if (m.startsWith('text/') || m.includes('json') || m.includes('xml') || m.includes('javascript') || TEXT_EXT.has(ext)) return 'text'
  return 'none'
}

export function isImageNode(n: BoardNode): n is FileNode & { w: number; h: number } {
  return n.kind === 'file' && !!n.w && !!n.h && !n.embed
}

const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${nf1.format(bytes / 1024)} Ko`
  if (bytes < 1024 * 1024 * 1024) return `${nf1.format(bytes / 1024 / 1024)} Mo`
  return `${nf1.format(bytes / 1024 / 1024 / 1024)} Go`
}

export function formatCount(n: number) {
  return n === 0 ? 'Vide' : n === 1 ? '1 élément' : `${n} éléments`
}

const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

/** « 12 déc. » à partir de AAAA-MM-JJ */
export function formatDue(due: string) {
  const [y, m, d] = due.split('-').map(Number)
  return dateFmt.format(new Date(y, m - 1, d))
}

export function dueState(due: string): 'late' | 'soon' | 'later' {
  const [y, m, d] = due.split('-').map(Number)
  const day = new Date(y, m - 1, d).getTime()
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diff = (day - today.getTime()) / 86_400_000
  return diff < 0 ? 'late' : diff <= 2 ? 'soon' : 'later'
}

export function timeAgo(ts: number) {
  const s = (Date.now() - ts) / 1000
  if (s < 60) return "à l'instant"
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`
  if (s < 86400 * 7) return `il y a ${Math.floor(s / 86400)} j`
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(ts)
}

export function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

// ---------- Dates (calendrier) ----------

export const pad2 = (n: number) => String(n).padStart(2, '0')

export const isoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

export const todayIso = () => isoDate(new Date())

/** Couleur stable dérivée d'un identifiant (avatars, curseurs). */
export function colorFor(id: string) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `hsl(${h % 360} 72% 50%)`
}
