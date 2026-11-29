import { rememberBlob } from './blobs'
import { refreshStorageSoon } from './cloud'
import { blobPut } from './db'
import { commit, showToast, toggleExpanded, useBoard } from './store'
import type { BoardNode, FileNode, FolderNode } from './types'
import { ICON_H, ICON_W, maxZ, uid } from './utils'

export type ImportItem = { kind: 'file'; file: File } | { kind: 'dir'; name: string; children: ImportItem[] }

const IGNORED = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
const THUMB_MAX = 200

// ---------- Lecture d'un glisser-déposer (fichiers et dossiers du Finder) ----------

type AnyEntry = FileSystemEntry & {
  file?: (ok: (f: File) => void, ko: (e: unknown) => void) => void
  createReader?: () => { readEntries: (ok: (e: FileSystemEntry[]) => void, ko: (e: unknown) => void) => void }
}

async function readEntry(entry: AnyEntry): Promise<ImportItem | null> {
  if (IGNORED.has(entry.name) || entry.name.startsWith('.')) return null
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((ok, ko) => entry.file!(ok, ko))
    return { kind: 'file', file }
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader()
    const all: FileSystemEntry[] = []
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, ko) => reader.readEntries(ok, ko))
      if (!batch.length) break
      all.push(...batch)
    }
    const children = (await Promise.all(all.map((e) => readEntry(e as AnyEntry)))).filter(Boolean) as ImportItem[]
    return { kind: 'dir', name: entry.name, children }
  }
  return null
}

/** À appeler pendant l'événement drop (les entrées ne sont plus lisibles après). */
export function collectDropped(dt: DataTransfer): Promise<ImportItem[]> {
  const entries: AnyEntry[] = []
  const loose: File[] = []
  for (const item of Array.from(dt.items)) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry?.() as AnyEntry | null
    if (entry) entries.push(entry)
    else {
      const f = item.getAsFile()
      if (f) loose.push(f)
    }
  }
  if (!entries.length && !loose.length) loose.push(...Array.from(dt.files))
  return Promise.all(entries.map(readEntry)).then((items) => [
    ...(items.filter(Boolean) as ImportItem[]),
    ...loose.filter((f) => !IGNORED.has(f.name)).map((file) => ({ kind: 'file' as const, file })),
  ])
}

export function filesToItems(files: FileList | File[]): ImportItem[] {
  return Array.from(files)
    .filter((f) => !IGNORED.has(f.name))
    .map((file) => ({ kind: 'file', file }))
}

// ---------- Création des éléments ----------

async function imageSize(file: File): Promise<{ w: number; h: number } | null> {
  if (!file.type.startsWith('image/')) return null
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    let w = img.naturalWidth || 160
    let h = img.naturalHeight || 160
    const k = Math.min(1, THUMB_MAX / Math.max(w, h))
    w = Math.max(48, Math.round(w * k))
    h = Math.max(48, Math.round(h * k))
    return { w, h }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

function countFiles(items: ImportItem[]): number {
  return items.reduce((s, it) => s + (it.kind === 'file' ? 1 : 1 + countFiles(it.children)), 0)
}

/**
 * Importe des fichiers/dossiers soit dans un dossier (parentId), soit sur le tableau
 * à partir du point `at` (coordonnées du tableau).
 */
export async function importItems(items: ImportItem[], opts: { parentId: string | null; at: { x: number; y: number } }) {
  if (!items.length) return
  const total = countFiles(items)
  if (total > 8) showToast(`Import de ${total} éléments…`)

  const created: BoardNode[] = []
  const now = Date.now()

  async function build(item: ImportItem, parentId: string | null): Promise<BoardNode> {
    if (item.kind === 'file') {
      const blobId = uid()
      const [size] = await Promise.all([imageSize(item.file), blobPut(blobId, item.file)])
      rememberBlob(blobId, item.file)
      const node: FileNode = {
        id: uid(),
        kind: 'file',
        name: item.file.name,
        mime: item.file.type || '',
        size: item.file.size,
        blobId,
        parentId,
        x: 0,
        y: 0,
        z: 0,
        createdAt: now,
        ...(size ?? {}),
      }
      created.push(node)
      return node
    }
    const folder: FolderNode = { id: uid(), kind: 'folder', name: item.name, parentId, x: 0, y: 0, z: 0, createdAt: now }
    created.push(folder)
    for (const child of item.children) await build(child, folder.id)
    return folder
  }

  let tops: BoardNode[]
  try {
    tops = []
    for (const it of items) tops.push(await build(it, opts.parentId))
  } catch (e) {
    console.error(e)
    showToast("Impossible d'importer certains fichiers")
    return
  }

  // Disposition en grille sur le tableau
  let z = maxZ(useBoard.getState().data)
  if (!opts.parentId) {
    const GAP = 36
    const maxRowW = 760
    let cx = opts.at.x
    let cy = opts.at.y
    let rowH = 0
    for (const n of tops) {
      const w = n.kind === 'file' && n.w ? n.w : ICON_W
      const h = n.kind === 'file' && n.h ? n.h : ICON_H
      if (cx > opts.at.x && cx + w - opts.at.x > maxRowW) {
        cx = opts.at.x
        cy += rowH + 60
        rowH = 0
      }
      n.x = Math.round(cx)
      n.y = Math.round(cy)
      n.z = ++z
      cx += Math.max(w, 120) + GAP
      rowH = Math.max(rowH, h)
    }
  }

  commit((d) => {
    const nodes = { ...d.nodes }
    for (const n of created) nodes[n.id] = n
    return { ...d, nodes }
  })
  if (opts.parentId) toggleExpanded(opts.parentId, true)
  refreshStorageSoon()
  useBoard.setState({ selection: tops.map((n) => n.id), selectedLink: null })
  if (total > 8 || opts.parentId) showToast(total === 1 ? '1 élément importé' : `${total} éléments importés`)
}
