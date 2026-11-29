import { useEffect, useMemo, useRef, useState } from 'react'
import { getBlob, useBlobUrl } from '../blobs'
import { downloadNode } from '../interactions'
import { setNoteText, useBoard } from '../store'
import type { BoardNode, FileNode, NoteNode } from '../types'
import { childrenOf, extOf, formatSize, previewType } from '../utils'
import { docKind } from '../docs'
import { setNodeProps } from '../store'
import { DocView } from './DocView'
import { FileDoc, IconClose, IconDownload, IconExpand, IconLeft, IconRight } from './Icons'

const close = () => useBoard.setState({ previewId: null })

function siblingsOf(nodes: Record<string, BoardNode>, n: BoardNode): BoardNode[] {
  const list = n.parentId
    ? childrenOf(nodes, n.parentId)
    : Object.values(nodes)
        .filter((x) => x.parentId === null)
        .sort((a, b) => a.y - b.y || a.x - b.x)
  return list.filter((x) => x.kind === 'file' || x.kind === 'note')
}

function TextPreview({ node }: { node: FileNode }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setText(null)
    getBlob(node.blobId).then(async (b) => {
      if (!b || !alive) return
      const slice = b.size > 2_000_000 ? b.slice(0, 2_000_000) : b
      const t = await slice.text()
      if (alive) setText(b.size > 2_000_000 ? t + '\n\n… (aperçu tronqué)' : t)
    })
    return () => {
      alive = false
    }
  }, [node.blobId])
  return <pre className="pv-text">{text ?? 'Chargement…'}</pre>
}

function FilePreview({ node }: { node: FileNode }) {
  const url = useBlobUrl(node.blobId)
  const type = previewType(node)
  if (docKind(node) === 'sheet' || docKind(node) === 'word' || docKind(node) === 'pdf')
    return (
      <div className="pv-doc">
        <DocView node={node} />
      </div>
    )
  if (type === 'text') return <TextPreview node={node} />
  if (type === 'none' || !url) {
    return (
      <div className="pv-none">
        <FileDoc name={node.name} size={96} />
        <p>{url ? 'Aperçu non disponible pour ce type de fichier' : 'Chargement…'}</p>
        {url && (
          <button className="btn" onClick={() => downloadNode(node)}>
            <IconDownload /> Télécharger
          </button>
        )}
      </div>
    )
  }
  if (type === 'image') return <img className="pv-image" src={url} alt={node.name} draggable={false} />
  if (type === 'pdf') return <iframe className="pv-frame" src={url} title={node.name} />
  if (type === 'video') return <video className="pv-media" src={url} controls autoPlay />
  return (
    <div className="pv-audio">
      <FileDoc name={node.name} size={88} />
      <audio src={url} controls autoPlay />
    </div>
  )
}

function NotePreview({ node }: { node: NoteNode }) {
  const [text, setText] = useState(node.text)
  const latest = useRef(text)
  latest.current = text
  useEffect(() => {
    setText(node.text)
    return () => setNoteText(node.id, latest.current.replace(/\s+$/, ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id])
  return (
    <textarea
      className="pv-note"
      value={text}
      placeholder="Écrire une note…"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') close()
      }}
    />
  )
}

export function PreviewModal() {
  const previewId = useBoard((s) => s.previewId)
  const nodes = useBoard((s) => s.data.nodes)
  const node = previewId ? nodes[previewId] : undefined
  const siblings = useMemo(() => (node ? siblingsOf(nodes, node) : []), [nodes, node])
  const index = node ? siblings.findIndex((x) => x.id === node.id) : -1

  const go = (delta: number) => {
    if (siblings.length < 2) return
    const next = siblings[(index + delta + siblings.length) % siblings.length]
    useBoard.setState({ previewId: next.id, selection: [next.id] })
  }

  useEffect(() => {
    if (!node) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA') return
      if (e.key === 'Escape' || e.key === ' ') {
        e.preventDefault()
        close()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault()
        go(1)
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault()
        go(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!node || (node.kind !== 'file' && node.kind !== 'note')) return null

  const title = node.kind === 'note' ? 'Note' : node.name
  const meta = node.kind === 'file' ? [extOf(node.name).toUpperCase(), formatSize(node.size)].filter(Boolean).join(' · ') : ''

  return (
    <div className="pv-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      {siblings.length > 1 && (
        <button className="pv-nav left" onClick={() => go(-1)} aria-label="Précédent">
          <IconLeft width={20} height={20} />
        </button>
      )}
      <div className="preview" role="dialog" aria-label={title}>
        <header className="pv-head">
          <div className="pv-title">
            <span className="pv-name">{title}</span>
            {meta && <span className="pv-meta">{meta}</span>}
          </div>
          <div className="pv-actions">
            {node.kind === 'file' && docKind(node) && node.parentId === null && (
              <button
                className="btn sm"
                onClick={() => {
                  setNodeProps([node.id], { embed: !node.embed })
                  close()
                }}
                title={node.embed ? 'Revenir à l’icône' : 'Afficher le document ouvert sur le tableau'}
              >
                <IconExpand width={13} height={13} /> {node.embed ? 'Afficher en icône' : 'Afficher sur le tableau'}
              </button>
            )}
            {node.kind === 'file' && (
              <button className="icon-btn" onClick={() => downloadNode(node)} title="Télécharger">
                <IconDownload />
              </button>
            )}
            <button className="icon-btn" onClick={close} title="Fermer (Échap)">
              <IconClose />
            </button>
          </div>
        </header>
        <div className="pv-body">
          {node.kind === 'file' ? <FilePreview key={node.id} node={node} /> : <NotePreview node={node} />}
        </div>
      </div>
      {siblings.length > 1 && (
        <button className="pv-nav right" onClick={() => go(1)} aria-label="Suivant">
          <IconRight width={20} height={20} />
        </button>
      )}
    </div>
  )
}
