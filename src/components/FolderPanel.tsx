import { memo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { onRowPointerDown, openItem, showNodeMenu } from '../interactions'
import { toggleExpanded, useBoard } from '../store'
import type { BoardNode } from '../types'
import { childrenOf, countChildren, displayName, formatSize, isImageNode, prettyUrl } from '../utils'
import { Collapse, RenameInput, TagDots, Thumb, cls, stop, useDimmed } from './common'
import { IconChevron, IconGlobe, MiniBoard, MiniDoc, MiniFolder, MiniNote } from './Icons'

function BoardRowIcon({ boardId }: { boardId: string }) {
  const icon = useBoard((s) => s.boards.find((b) => b.id === boardId)?.icon)
  return <MiniBoard icon={icon} />
}

/** Le raccourci porte le nom actuel du tableau (même s'il a été renommé depuis). */
function BoardLinkName({ boardId, fallback }: { boardId: string; fallback: string }) {
  const title = useBoard((s) => {
    const b = s.boards.find((x) => x.id === boardId)
    return b ? (b.id === s.boardId ? s.data.title : b.title) || 'Sans titre' : null
  })
  return <>{title ?? fallback}</>
}

/** Contenu déroulé d'un dossier posé sur le tableau. */
export function FolderPanel({ folderId, peek }: { folderId: string; peek?: boolean }) {
  const children = useBoard(useShallow((s) => childrenOf(s.data.nodes, folderId)))
  const isDrop = useBoard((s) => s.dropTarget === folderId)
  return (
    <div className={cls('panel', { 'drop-target': isDrop, peek: !!peek })} data-drop-folder={folderId} onDoubleClick={stop}>
      <div className="panel-scroll">
        {children.length === 0 ? (
          <div className="panel-empty">
            Dossier vide
            <span>Glissez des éléments ici</span>
          </div>
        ) : (
          children.map((c) => <Row key={c.id} node={c} depth={0} />)
        )}
      </div>
    </div>
  )
}

function SubRows({ folderId, depth }: { folderId: string; depth: number }) {
  const children = useBoard(useShallow((s) => childrenOf(s.data.nodes, folderId)))
  if (!children.length)
    return (
      <div className="row row-empty" style={{ paddingLeft: 30 + depth * 16 }}>
        Vide
      </div>
    )
  return (
    <>
      {children.map((c) => (
        <Row key={c.id} node={c} depth={depth} />
      ))}
    </>
  )
}

export function RowIcon({ node }: { node: BoardNode }) {
  if (node.kind === 'folder') return <MiniFolder color={node.color} />
  if (node.kind === 'note') return <MiniNote />
  if (node.kind === 'bookmark') return <IconGlobe width={15} height={15} className="row-globe" />
  if (node.kind === 'boardlink') return <BoardRowIcon boardId={node.boardId} />
  if (node.kind === 'page') return <span className="row-page-icon">{node.icon ?? '📄'}</span>
  if (isImageNode(node)) return <Thumb blobId={node.blobId} w={18} h={18} className="row-thumb" />
  if (node.kind === 'file') return <MiniDoc name={node.name} />
  return <MiniNote />
}

const Row = memo(function Row({ node, depth }: { node: BoardNode; depth: number }) {
  const id = node.id
  const isFolder = node.kind === 'folder'
  const selected = useBoard((s) => s.selection.includes(id))
  const editing = useBoard((s) => s.editingId === id)
  const expanded = useBoard((s) => isFolder && !!s.expanded[id])
  // Aperçu au survol (option des réglages) : un sous-dossier se déroule aussi
  const hoverPreview = useBoard((s) => s.hoverPreview)
  const [peek, setPeek] = useState(false)
  const peekTimer = useRef<number | undefined>(undefined)
  const isDrop = useBoard((s) => s.dropTarget === id)
  const count = useBoard((s) => (isFolder ? countChildren(s.data.nodes, id) : 0))
  const dragged = useBoard((s) => !!s.rowDrag?.ids.includes(id))
  const showChildren = expanded || (isFolder && hoverPreview && peek && !dragged)
  const flash = useBoard((s) => s.flashId === id)
  const dimmed = useDimmed(id)

  const meta =
    node.kind === 'file'
      ? formatSize(node.size)
      : node.kind === 'folder'
        ? count
          ? String(count)
          : ''
        : node.kind === 'bookmark'
          ? prettyUrl(node.url).split('/')[0]
          : ''

  return (
    <div
      className="row-group"
      onMouseEnter={() => {
        if (!isFolder || !hoverPreview || expanded) return
        window.clearTimeout(peekTimer.current)
        peekTimer.current = window.setTimeout(() => setPeek(true), 280)
      }}
      onMouseLeave={() => {
        window.clearTimeout(peekTimer.current)
        if (peek) peekTimer.current = window.setTimeout(() => setPeek(false), 220)
      }}
    >
      <div
        className={cls('row', { selected, 'drop-target': isDrop, dimmed: dragged || dimmed, flash })}
        style={{ paddingLeft: 6 + depth * 16 }}
        data-drop-folder={isFolder ? id : undefined}
        data-row-id={id}
        onPointerDown={(e) => onRowPointerDown(e, id)}
        onDoubleClick={(e) => {
          e.stopPropagation()
          openItem(id)
        }}
        onContextMenu={(e) => showNodeMenu(e, id)}
      >
        {isFolder ? (
          <button
            className={cls('row-chevron', { open: showChildren })}
            onPointerDown={stop}
            onDoubleClick={stop}
            onClick={() => toggleExpanded(id)}
            aria-label={expanded ? 'Replier' : 'Dérouler'}
          >
            <IconChevron width={11} height={11} strokeWidth={2} />
          </button>
        ) : (
          <span className="row-chevron-space" />
        )}
        <span className="row-icon">
          <RowIcon node={node} />
        </span>
        {editing && node.kind !== 'note' ? (
          <RenameInput node={node} className="row-rename" />
        ) : (
          <span className="row-name">{node.kind === 'boardlink' ? <BoardLinkName boardId={node.boardId} fallback={displayName(node)} /> : displayName(node)}</span>
        )}
        <TagDots tags={node.tags} />
        {meta && <span className="row-meta">{meta}</span>}
      </div>
      {isFolder && (
        <Collapse open={showChildren}>
          {expanded ? (
            <SubRows folderId={id} depth={depth + 1} />
          ) : (
            <div className="row-peek">
              <SubRows folderId={id} depth={depth + 1} />
            </div>
          )}
        </Collapse>
      )}
    </div>
  )
})
