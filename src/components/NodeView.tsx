import { memo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { onLinkHandleDown, onNodePointerDown, onResizeDown, openItem, resizeDirs, showNodeMenu, type ResizeDir } from '../interactions'
import { toggleExpanded, useBoard } from '../store'
import type { BoardNode } from '../types'
import { ICON_H, ICON_W, bodySize, countChildren, formatCount, isImageNode } from '../utils'
import { FolderPanel } from './FolderPanel'
import { BoardTile, FileDoc, IconChevron, IconComment, MacFolder } from './Icons'
import { docKind } from '../docs'
import { PageBody } from './PageCard'
import { CalendarBody } from './Calendar'
import { DocCard } from './DocView'
import { KanbanBody } from './Kanban'
import { BookmarkBody, ChecklistBody, FrameBody, NoteBody, TextBody } from './Widgets'
import { Collapse, RenameInput, TagDots, Thumb, cls, stop, useDimmed } from './common'

function NameLabel({ node, editing, sub, width }: { node: BoardNode; editing: boolean; sub?: string; width: number }) {
  return (
    <div
      className="label"
      style={{ maxWidth: Math.max(width + 40, 140) }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        useBoard.setState({ editingId: node.id })
      }}
    >
      {editing ? <RenameInput node={node} /> : <span className="label-name">{node.name}</span>}
      {!editing && (sub || node.tags?.length) ? (
        <span className="label-sub">
          <TagDots tags={node.tags} />
          {sub}
        </span>
      ) : null}
    </div>
  )
}

/** Zone sensible le long d'un bord ou dans un coin (8 px de part et d'autre du bord) */
// Au doigt, des zones plus larges pour attraper facilement les bords
const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

function edgeStyle(d: ResizeDir, w: number, h: number): React.CSSProperties {
  const t = COARSE ? 16 : 8
  const c = COARSE ? 34 : 18
  switch (d) {
    case 'e':
      return { left: w - t, top: c / 2, width: t * 2, height: Math.max(0, h - c) }
    case 'w':
      return { left: -t, top: c / 2, width: t * 2, height: Math.max(0, h - c) }
    case 's':
      return { left: c / 2, top: h - t, width: Math.max(0, w - c), height: t * 2 }
    case 'n':
      return { left: c / 2, top: -t, width: Math.max(0, w - c), height: t * 2 }
    case 'se':
      return { left: w - c / 2 - 2, top: h - c / 2 - 2, width: c + 4, height: c + 4 }
    case 'sw':
      return { left: -c / 2 - 2, top: h - c / 2 - 2, width: c + 4, height: c + 4 }
    case 'ne':
      return { left: w - c / 2 - 2, top: -c / 2 - 2, width: c + 4, height: c + 4 }
    case 'nw':
      return { left: -c / 2 - 2, top: -c / 2 - 2, width: c + 4, height: c + 4 }
  }
}

const WIDGETS = new Set(['note', 'kanban', 'checklist', 'frame', 'text', 'bookmark', 'calendar', 'page'])
const isWidget = (n: BoardNode) => WIDGETS.has(n.kind) || (n.kind === 'file' && !!n.embed)

export const NodeView = memo(function NodeView({ id }: { id: string }) {
  const node = useBoard((s) => s.data.nodes[id])
  const selected = useBoard((s) => s.selection.includes(id))
  const dragging = useBoard((s) => s.draggingIds.includes(id))
  const isDrop = useBoard((s) => s.dropTarget === id)
  const isLinkTarget = useBoard((s) => s.linkDraft?.target === id)
  const isLinkSource = useBoard((s) => s.linkDraft?.from === id)
  const expanded = useBoard((s) => !!s.expanded[id])
  const editing = useBoard((s) => s.editingId === id)
  const flash = useBoard((s) => s.flashId === id)
  const count = useBoard((s) => (s.data.nodes[id]?.kind === 'folder' ? countChildren(s.data.nodes, id) : 0))
  const measured = useBoard((s) => s.sizes[id])
  const remote = useBoard((s) => !!s.remoteMoving[id])
  // Raccourci vers un tableau : son icône, son titre et son nombre d'éléments, à jour
  const [targetFound, targetIcon, targetTitle, targetCount] = useBoard(
    useShallow((s) => {
      const n = s.data.nodes[id]
      if (n?.kind !== 'boardlink') return [false, '', '', 0] as const
      const b = s.boards.find((x) => x.id === n.boardId)
      if (!b) return [false, '', '', 0] as const
      return [true, b.icon, b.id === s.boardId ? s.data.title : b.title, b.count] as const
    }),
  )
  const target = targetFound ? { icon: targetIcon, title: targetTitle, count: targetCount } : undefined
  const hoverPreview = useBoard((s) => s.hoverPreview)
  const unread = useBoard((s) => {
    const n = s.data.nodes[id]
    if (!n?.comments?.length) return 0
    const t = s.readAt[id] ?? 0
    const me = s.account?.id ?? 'local'
    return n.comments.filter((c) => c.at > t && c.authorId !== me).length
  })
  // Aperçu du contenu d'un dossier au survol (option)
  const [peek, setPeek] = useState(false)
  const peekTimer = useRef<number | undefined>(undefined)
  const dimmed = useDimmed(id)

  if (!node) return null
  const size = bodySize(node, measured ? { [id]: measured } : {})
  const isFrame = node.kind === 'frame'
  const showPanel = expanded || (peek && hoverPreview && !dragging)
  const z = (isFrame ? 0 : 100_000) + node.z + (showPanel ? 100_000 : 0) + (dragging && !isFrame ? 1_000_000 : 0)

  let content: React.ReactNode
  switch (node.kind) {
    case 'folder':
      content = (
        <>
          <div className="body folder-body" data-drop-folder={id} style={{ width: ICON_W, height: ICON_H }}>
            <MacFolder size={84} color={node.color} />
          </div>
          <button
            className={cls('chevron', { open: expanded })}
            style={{ top: ICON_H / 2 - 11 }}
            onPointerDown={stop}
            onDoubleClick={stop}
            onClick={() => toggleExpanded(id)}
            aria-label={expanded ? 'Replier le dossier' : 'Dérouler le dossier'}
            title={expanded ? 'Replier' : 'Dérouler'}
          >
            <IconChevron width={12} height={12} strokeWidth={2} />
          </button>
          <NameLabel node={node} editing={editing} sub={formatCount(count)} width={ICON_W} />
          <Collapse open={showPanel} className="panel-collapse">
            <FolderPanel folderId={id} peek={!expanded} />
          </Collapse>
        </>
      )
      break
    case 'file': {
      if (node.embed && docKind(node)) {
        content = <DocCard node={node} w={size.w} h={size.h} />
        break
      }
      const image = isImageNode(node)
      content = (
        <>
          <div className={cls('body', image ? 'image-body' : 'file-body')} style={{ width: size.w, height: size.h }}>
            {image ? <Thumb blobId={node.blobId} w={size.w} h={size.h} /> : <FileDoc name={node.name} size={58} />}
          </div>
          <NameLabel node={node} editing={editing} width={size.w} />
        </>
      )
      break
    }
    case 'boardlink':
      content = (
        <>
          <div className="body boardlink-body" style={{ width: ICON_W, height: ICON_H }}>
            <BoardTile icon={target?.icon ?? '📋'} missing={!target} />
          </div>
          <div className="label" style={{ maxWidth: 160 }}>
            <span className="label-name">{target ? target.title || 'Sans titre' : node.name || 'Tableau'}</span>
            <span className="label-sub">
              <TagDots tags={node.tags} />
              {target ? `Tableau · ${target.count ? `${target.count} élém.` : 'vide'}` : 'Tableau introuvable'}
            </span>
          </div>
        </>
      )
      break
    case 'note':
      content = <NoteBody node={node} editing={editing} />
      break
    case 'kanban':
      content = <KanbanBody node={node} editing={editing} />
      break
    case 'checklist':
      content = <ChecklistBody node={node} editing={editing} />
      break
    case 'frame':
      content = <FrameBody node={node} editing={editing} />
      break
    case 'text':
      content = <TextBody node={node} editing={editing} />
      break
    case 'bookmark':
      content = <BookmarkBody node={node} editing={editing} />
      break
    case 'calendar':
      content = <CalendarBody node={node} editing={editing} />
      break
    case 'page':
      content = <PageBody node={node} />
      break
  }

  return (
    <div
      className={cls('node', `node-${node.kind}`, {
        'node-widget': isWidget(node),
        selected,
        dragging,
        dimmed,
        flash,
        'drop-target': isDrop,
        'link-target': isLinkTarget,
        'link-source': isLinkSource,
        expanded,
        remote,
        'node-new': Date.now() - node.createdAt < 1500,
      })}
      data-root-id={id}
      style={{ transform: `translate(${node.x}px, ${node.y}px)`, zIndex: z, width: size.w }}
      onPointerDown={(e) => onNodePointerDown(e, id)}
      onDoubleClick={(e) => {
        e.stopPropagation()
        if (node.kind === 'note' || node.kind === 'text') useBoard.setState({ editingId: id })
        else if (node.kind !== 'kanban' && node.kind !== 'checklist' && node.kind !== 'frame' && node.kind !== 'calendar') openItem(id)
      }}
      onContextMenu={(e) => showNodeMenu(e, id)}
      onMouseEnter={() => {
        if (node.kind !== 'folder' || !hoverPreview) return
        window.clearTimeout(peekTimer.current)
        peekTimer.current = window.setTimeout(() => setPeek(true), 280)
      }}
      onMouseLeave={() => {
        window.clearTimeout(peekTimer.current)
        if (peek) peekTimer.current = window.setTimeout(() => setPeek(false), 220)
      }}
    >
      {content}
      {(node.comments?.length ?? 0) > 0 && !isFrame && (
        <button
          className={cls('comment-badge', { unread: unread > 0 })}
          style={{ left: size.w - 12, top: -9 }}
          onPointerDown={stop}
          onDoubleClick={stop}
          onClick={() => useBoard.setState({ commentsFor: id })}
          title={unread ? `${unread} commentaire(s) non lu(s)` : 'Commentaires'}
        >
          {unread > 0 ? unread : <IconComment width={11} height={11} />}
        </button>
      )}
      {!(node.comments?.length ?? 0) && !isFrame && node.kind !== 'text' && (
        <button
          className="comment-hint"
          style={{ left: size.w - 18, top: -14 }}
          onPointerDown={stop}
          onDoubleClick={stop}
          onClick={() => useBoard.setState({ commentsFor: id })}
          title="Ajouter un commentaire"
        >
          <IconComment width={12} height={12} />
          <span>Commenter</span>
        </button>
      )}
      {resizeDirs(node).map((d) => (
        <div
          key={d}
          className={`rz rz-${d}`}
          style={edgeStyle(d, size.w, size.h)}
          onPointerDown={(e) => onResizeDown(e, id, d)}
          onDoubleClick={stop}
        />
      ))}
      {!isFrame && (
        <div
          className="link-handle"
          style={{ top: Math.min(size.h / 2, 60) - 9, left: size.w + 6 }}
          onPointerDown={(e) => onLinkHandleDown(e, id)}
          onDoubleClick={stop}
          title="Glisser pour relier"
        />
      )}
    </div>
  )
})
