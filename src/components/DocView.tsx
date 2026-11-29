import { useEffect, useRef, useState } from 'react'
import { getBlob } from '../blobs'
import { docKind, loadPdf, loadSheets, loadWord, renderPdfPage, type SheetTable } from '../docs'
import { useBoard } from '../store'
import type { FileNode } from '../types'
import { IconExpand, MiniDoc } from './Icons'
import { cls } from './common'

const MAX_PDF_PAGES = 60

function useBlob(blobId: string) {
  const [blob, setBlob] = useState<Blob | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    setBlob(undefined)
    getBlob(blobId).then((b) => alive && setBlob(b))
    return () => {
      alive = false
    }
  }, [blobId])
  return blob
}

function Status({ children }: { children: React.ReactNode }) {
  return <div className="doc-status">{children}</div>
}

// ---------- PDF : les pages, l'une sous l'autre ----------

function PdfView({ blobId, blob }: { blobId: string; blob: Blob }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ pages: number; error?: boolean } | null>(null)
  useEffect(() => {
    let alive = true
    const box = ref.current
    if (!box) return
    box.replaceChildren()
    ;(async () => {
      try {
        const doc = await loadPdf(blobId, blob)
        if (!alive) return
        setState({ pages: doc.numPages })
        const width = Math.min(1600, Math.round(900 * Math.min(2, window.devicePixelRatio || 1)))
        for (let i = 1; i <= Math.min(doc.numPages, MAX_PDF_PAGES); i++) {
          const canvas = await renderPdfPage(doc, i, width)
          if (!alive) return
          canvas.className = 'pdf-page'
          box.appendChild(canvas)
        }
      } catch (e) {
        console.error(e)
        if (alive) setState({ pages: 0, error: true })
      }
    })()
    return () => {
      alive = false
    }
  }, [blobId, blob])
  return (
    <div className="pdf-view">
      {!state && <Status>Ouverture du PDF…</Status>}
      {state?.error && <Status>Impossible d’afficher ce PDF.</Status>}
      <div ref={ref} className="pdf-pages" />
      {state && state.pages > MAX_PDF_PAGES && <Status>Aperçu limité aux {MAX_PDF_PAGES} premières pages.</Status>}
    </div>
  )
}

// ---------- Excel / CSV : un tableau, avec les onglets des feuilles ----------

const colName = (i: number) => {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

function SheetView({ blob, name }: { blob: Blob; name: string }) {
  const [sheets, setSheets] = useState<SheetTable[] | null | 'error'>(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    let alive = true
    setSheets(null)
    setActive(0)
    loadSheets(blob, name)
      .then((s) => alive && setSheets(s))
      .catch((e) => {
        console.error(e)
        if (alive) setSheets('error')
      })
    return () => {
      alive = false
    }
  }, [blob, name])
  if (sheets === null) return <Status>Ouverture du tableur…</Status>
  if (sheets === 'error') return <Status>Impossible de lire ce fichier (les anciens fichiers .xls ne sont pas pris en charge).</Status>
  const sheet = sheets[active]
  const cols = Math.max(1, ...sheet.rows.map((r) => r.length))
  return (
    <div className="sheet-view">
      <div className="sheet-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th className="sheet-corner" />
              {Array.from({ length: cols }, (_, i) => (
                <th key={i}>{colName(i)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, r) => (
              <tr key={r}>
                <th>{r + 1}</th>
                {Array.from({ length: cols }, (_, c) => (
                  <td key={c} className={cls({ num: /^-?[\d\s.,]+%?$/.test(row[c] ?? '') })}>
                    {row[c] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!sheet.rows.length && <Status>Feuille vide</Status>}
      </div>
      {sheets.length > 1 && (
        <div className="sheet-tabs">
          {sheets.map((s, i) => (
            <button key={s.name + i} className={cls({ on: i === active })} onClick={() => setActive(i)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- Word : le texte mis en forme, comme une page ----------

function WordView({ blob }: { blob: Blob }) {
  const [html, setHtml] = useState<string | null | 'error'>(null)
  useEffect(() => {
    let alive = true
    setHtml(null)
    loadWord(blob)
      .then((h) => alive && setHtml(h))
      .catch((e) => {
        console.error(e)
        if (alive) setHtml('error')
      })
    return () => {
      alive = false
    }
  }, [blob])
  if (html === null) return <Status>Ouverture du document…</Status>
  if (html === 'error') return <Status>Impossible de lire ce document Word.</Status>
  return <div className="word-page" dangerouslySetInnerHTML={{ __html: html || '<p><i>Document vide</i></p>' }} />
}

function TextDoc({ blob }: { blob: Blob }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const slice = blob.size > 2_000_000 ? blob.slice(0, 2_000_000) : blob
    slice.text().then((t) => alive && setText(t))
    return () => {
      alive = false
    }
  }, [blob])
  return <pre className="doc-text">{text ?? 'Chargement…'}</pre>
}

/** Affiche le contenu d'un document (PDF, Excel/CSV, Word, texte). */
export function DocView({ node }: { node: FileNode }) {
  const kind = docKind(node)
  const blob = useBlob(node.blobId)
  if (blob === undefined) return <Status>Chargement…</Status>
  if (blob === null) return <Status>Fichier introuvable sur cet appareil.</Status>
  switch (kind) {
    case 'pdf':
      return <PdfView blobId={node.blobId} blob={blob} />
    case 'sheet':
      return <SheetView blob={blob} name={node.name} />
    case 'word':
      return <WordView blob={blob} />
    case 'text':
      return <TextDoc blob={blob} />
    default:
      return <Status>Aperçu non disponible pour ce type de fichier.</Status>
  }
}

/** Document affiché ouvert directement sur le tableau (redimensionnable). */
export function DocCard({ node, w, h }: { node: FileNode; w: number; h: number }) {
  return (
    <div className="body widget doc-card" style={{ width: w, height: h }}>
      <header className="widget-head doc-head">
        <MiniDoc name={node.name} />
        <span className="widget-title">{node.name}</span>
        <button
          className="icon-btn sm doc-open"
          title="Ouvrir en grand"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => useBoard.setState({ previewId: node.id })}
        >
          <IconExpand />
        </button>
      </header>
      <div
        className="doc-scroll"
        // au doigt : faire défiler le document plutôt que déplacer la carte
        onPointerDown={(e) => e.pointerType === 'touch' && e.stopPropagation()}
      >
        <DocView node={node} />
      </div>
    </div>
  )
}
