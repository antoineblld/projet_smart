// Lecture des documents (PDF, Excel/CSV, Word) pour les afficher dans l'application.
// Les bibliothèques ne sont chargées qu'au premier document ouvert.

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { FileNode } from './types'
import { extOf, previewType } from './utils'

export type DocKind = 'pdf' | 'sheet' | 'word' | 'text'

export function docKind(n: FileNode): DocKind | null {
  const ext = extOf(n.name)
  if (ext === 'pdf' || n.mime === 'application/pdf') return 'pdf'
  if (['xlsx', 'xlsm', 'csv', 'tsv'].includes(ext)) return 'sheet'
  if (ext === 'docx') return 'word'
  if (previewType(n) === 'text') return 'text'
  return null
}

// ---------- PDF (pdf.js) ----------

type PdfLib = typeof import('pdfjs-dist')
let pdfLib: Promise<PdfLib> | null = null

function loadPdfLib() {
  pdfLib ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    lib.GlobalWorkerOptions.workerSrc = worker.default
    return lib
  })()
  return pdfLib
}

const pdfCache = new Map<string, Promise<PDFDocumentProxy>>()

export function loadPdf(blobId: string, blob: Blob) {
  let p = pdfCache.get(blobId)
  if (!p) {
    p = (async () => {
      const lib = await loadPdfLib()
      return lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
    })()
    p.catch(() => pdfCache.delete(blobId))
    pdfCache.set(blobId, p)
  }
  return p
}

/** Dessine une page dans un canvas (largeur en pixels de rendu). */
export async function renderPdfPage(doc: PDFDocumentProxy, num: number, width: number) {
  const page = await doc.getPage(num)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: width / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await page.render({ canvas, viewport }).promise
  return canvas
}

// ---------- Tableurs (Excel, CSV) ----------

export interface SheetTable {
  name: string
  rows: string[][]
}

const MAX_ROWS = 2000
const MAX_COLS = 60

function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return v.toLocaleDateString('fr-FR')
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toLocaleString('fr-FR', { maximumFractionDigits: 6 })
  if (typeof v === 'boolean') return v ? 'VRAI' : 'FAUX'
  return String(v)
}

/** CSV simple : guillemets, séparateur deviné (virgule, point-virgule ou tabulation). */
function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  const sep = ['\t', ';', ','].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      if (rows.length >= MAX_ROWS) break
    } else cell += ch
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

export async function loadSheets(blob: Blob, name: string): Promise<SheetTable[]> {
  const ext = extOf(name)
  if (ext === 'csv' || ext === 'tsv') return [{ name: 'Feuille 1', rows: parseCsv(await blob.text()) }]
  const { default: readXlsxFile } = await import('read-excel-file/browser')
  const sheets = await readXlsxFile(blob)
  return sheets.map((s) => ({
    name: s.sheet,
    rows: s.data.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map(cellText)),
  }))
}

// ---------- Word (.docx) ----------

const ALLOWED = new Set(
  'p h1 h2 h3 h4 h5 h6 strong b em i u s sub sup ul ol li table thead tbody tfoot tr td th br a img span blockquote pre code hr'.split(' '),
)

/** Garde seulement une mise en forme simple et sûre (pas de scripts ni d'attributs dangereux). */
export function sanitizeHtml(html: string) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const clean = (el: Element) => {
    for (const child of [...el.children]) {
      const tag = child.tagName.toLowerCase()
      if (!ALLOWED.has(tag)) {
        if (['script', 'style', 'iframe', 'object', 'embed'].includes(tag)) child.remove()
        else child.replaceWith(...child.childNodes)
        continue
      }
      for (const attr of [...child.attributes]) {
        const name = attr.name.toLowerCase()
        const keep =
          (tag === 'a' && name === 'href' && /^(https?:|mailto:)/i.test(attr.value)) ||
          (tag === 'img' && name === 'src' && /^data:image\//i.test(attr.value)) ||
          (['td', 'th'].includes(tag) && ['colspan', 'rowspan'].includes(name)) ||
          name === 'alt'
        if (!keep) child.removeAttribute(attr.name)
      }
      if (tag === 'a') {
        child.setAttribute('target', '_blank')
        child.setAttribute('rel', 'noopener noreferrer')
      }
      clean(child)
    }
  }
  const root = doc.body.firstElementChild!
  clean(root)
  return root.innerHTML
}

interface Mammoth {
  convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>
}

export async function loadWord(blob: Blob): Promise<string> {
  const mod = (await import('mammoth/mammoth.browser.js')) as unknown as { default?: Mammoth } & Mammoth
  const mammoth = mod.default ?? mod
  const res = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() })
  return sanitizeHtml(res.value)
}
