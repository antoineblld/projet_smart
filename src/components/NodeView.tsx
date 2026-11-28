import { memo } from 'react'
import { onLinkHandleDown, onNodePointerDown, openItem, showNodeMenu } from '../interactions'
import { toggleExpanded, useBoard } from '../store'
import type { BoardNode } from '../types'
import { ICON_H, ICON_W, bodySize, countChildren, formatCount, isImageNode } from '../utils'
import { FolderPanel } from './FolderPanel'
import { FileDoc, IconChevron, MacFolder } from './Icons'
import { CalendarBody } from './Calendar'
import { KanbanBody } from './Kanban'
import { BookmarkBody, ChecklistBody, FrameBody, NoteBody, TextBody } from './Widgets'
import { RenameInput, TagDots, Thumb, cls, stop, useDimmed } from './common'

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

const WIDGETS = new Set(['note', 'kanban', 'checklist', 'frame', 'text', 'bookmark', 'calendar'])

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
  const dimmed = useDimmed(id)

  if (!node) return null
  const size = bodySize(node, measured ? { [id]: measured } : {})
  const isFrame = node.kind === 'frame'
  const z = (isFrame ? 0 : 100_000) + node.z + (expanded ? 100_000 : 0) + (dragging && !isFrame ? 1_000_000 : 0)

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
          {expanded && <FolderPanel folderId={id} />}
        </>
      )
      break
    case 'file': {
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
  }

  return (
    <div
      className={cls('node', `node-${node.kind}`, {
        'node-widget': WIDGETS.has(node.kind),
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
    >
      {content}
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
