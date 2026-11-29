import { memo, useLayoutEffect, useRef, useState } from 'react'
import { onCardPointerDown } from '../interactions'
import { COLOR_SWATCHES } from '../boards'
import { addCard, addColumn, deleteCard, deleteColumn, moveColumn, openCard, renameColumn, setColumnColor, updateCard } from '../kanban'
import { openMenu, showToast, useBoard } from '../store'
import type { KanbanCard, KanbanColumn, KanbanNode } from '../types'
import { KANBAN_COL_W, dueState, formatDue } from '../utils'
import { IconCalendar, IconKanban, IconLines, IconMore, IconPlus } from './Icons'
import { TaskRefs } from './TaskRefs'
import { InlineInput, RenameInput, cls, stop, useFilterTag, useLabels, useMeasure } from './common'

function AddCardBox({ onAdd, onClose }: { onAdd: (t: string) => void; onClose: () => void }) {
  const [v, setV] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => ref.current?.focus(), [])
  useLayoutEffect(() => {
    const el = ref.current
    if (el) {
      el.style.height = '0px'
      el.style.height = el.scrollHeight + 'px'
    }
  }, [v])
  return (
    <textarea
      ref={ref}
      className="kadd-input"
      rows={1}
      value={v}
      placeholder="Titre de la carte…"
      onChange={(e) => setV(e.target.value)}
      onPointerDown={stop}
      onDoubleClick={stop}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          if (v.trim()) {
            onAdd(v)
            setV('')
          } else onClose()
        }
        if (e.key === 'Escape') onClose()
      }}
      onBlur={() => {
        if (v.trim()) onAdd(v)
        onClose()
      }}
    />
  )
}

const KCard = memo(function KCard({
  kanbanId,
  card,
  dragging,
  dimmed,
}: {
  kanbanId: string
  card: KanbanCard
  dragging: boolean
  dimmed: boolean
}) {
  const labels = useLabels(card.labels)
  const flash = useBoard((s) => s.flashId === card.id)
  const taskDrop = useBoard((s) => s.taskDrop?.taskId === card.id)
  return (
    <div
      className={cls('kcard', { dragging, dimmed, done: !!card.done, flash, 'task-drop': taskDrop, colored: !!card.color })}
      style={card.color ? { ['--cc' as string]: card.color } : undefined}
      data-kcard={card.id}
      data-task={`${kanbanId}:${card.id}`}
      onPointerDown={(e) => onCardPointerDown(e, kanbanId, card.id)}
      onDoubleClick={stop}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        openMenu(e.clientX, e.clientY, [
          { label: 'Ouvrir', action: () => openCard(kanbanId, card.id) },
          { label: card.done ? 'Marquer comme à faire' : 'Marquer comme terminée', action: () => updateCard(kanbanId, card.id, { done: !card.done }) },
          'sep',
          { heading: 'Couleur de la carte' },
          {
            swatches: COLOR_SWATCHES,
            value: card.color ?? 'none',
            onPick: (c) => updateCard(kanbanId, card.id, { color: c === 'none' ? undefined : c }),
          },
          'sep',
          { label: 'Supprimer la carte', danger: true, action: () => deleteCard(kanbanId, card.id) },
        ])
      }}
    >
      {labels.length > 0 && (
        <div className="kcard-labels">
          {labels.map((l) => (
            <span key={l.id} className="kchip" style={{ ['--c' as string]: l.color }}>
              {l.name}
            </span>
          ))}
        </div>
      )}
      <div className="kcard-title">{card.title}</div>
      <TaskRefs widgetId={kanbanId} taskId={card.id} refs={card.refs} />
      {(card.due || card.notes) && (
        <div className="kcard-meta">
          {card.due && (
            <span className={cls('kdue', card.done ? 'later' : dueState(card.due))}>
              <IconCalendar width={12} height={12} />
              {formatDue(card.due)}
            </span>
          )}
          {card.notes && <IconLines width={13} height={13} />}
        </div>
      )}
    </div>
  )
})

function KColumn({ kanbanId, col, index, count }: { kanbanId: string; col: KanbanColumn; index: number; count: number }) {
  const [renaming, setRenaming] = useState(false)
  const [adding, setAdding] = useState(false)
  const drop = useBoard((s) =>
    s.cardDrop && s.cardDrop.kanbanId === kanbanId && s.cardDrop.colId === col.id ? s.cardDrop.index : -1,
  )
  const dragId = useBoard((s) => s.cardDrag?.cardId)
  const tag = useFilterTag()

  const items: React.ReactNode[] = []
  let vi = 0
  for (const card of col.cards) {
    const isDragged = card.id === dragId
    if (!isDragged) {
      if (vi === drop) items.push(<div key="__drop" className="kdrop" />)
      vi++
    }
    items.push(<KCard key={card.id} kanbanId={kanbanId} card={card} dragging={isDragged} dimmed={!!tag && !card.labels.includes(tag)} />)
  }
  if (drop >= vi) items.push(<div key="__drop" className="kdrop" />)

  const menu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    openMenu(r.left, r.bottom + 4, [
      { label: 'Renommer', action: () => setRenaming(true) },
      { label: 'Ajouter une carte', action: () => setAdding(true) },
      { label: 'Déplacer à gauche', disabled: index === 0, action: () => moveColumn(kanbanId, col.id, -1) },
      { label: 'Déplacer à droite', disabled: index === count - 1, action: () => moveColumn(kanbanId, col.id, 1) },
      'sep',
      { heading: 'Couleur de la colonne' },
      {
        swatches: COLOR_SWATCHES,
        value: col.color ?? 'none',
        onPick: (c) => setColumnColor(kanbanId, col.id, c === 'none' ? undefined : c),
      },
      'sep',
      {
        label: 'Supprimer la colonne',
        danger: true,
        action: () => {
          deleteColumn(kanbanId, col.id)
          showToast('Colonne supprimée', true)
        },
      },
    ])
  }

  return (
    <div
      className={cls('kcol', { 'drop-over': drop >= 0, colored: !!col.color })}
      style={col.color ? { ['--kc' as string]: col.color } : undefined}
      data-kcol={col.id}
      data-kanban={kanbanId}
    >
      <div className="kcol-head">
        {renaming ? (
          <InlineInput
            value={col.title}
            className="kcol-rename"
            onDone={(v) => {
              setRenaming(false)
              if (v !== null) renameColumn(kanbanId, col.id, v)
            }}
          />
        ) : (
          <span
            className="kcol-title"
            onDoubleClick={(e) => {
              e.stopPropagation()
              setRenaming(true)
            }}
          >
            {col.title}
          </span>
        )}
        <span className="kcol-count">{col.cards.length}</span>
        <button className="icon-btn sm kcol-menu" onPointerDown={stop} onClick={menu} aria-label="Options de la colonne">
          <IconMore />
        </button>
      </div>
      <div className="kcol-cards">{items}</div>
      {adding ? (
        <AddCardBox onAdd={(t) => addCard(kanbanId, col.id, t)} onClose={() => setAdding(false)} />
      ) : (
        <button className="kadd" onPointerDown={stop} onDoubleClick={stop} onClick={() => setAdding(true)}>
          <IconPlus width={13} height={13} />
          Ajouter une carte
        </button>
      )}
    </div>
  )
}

export function KanbanBody({ node, editing }: { node: KanbanNode; editing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  const total = node.columns.reduce((n, c) => n + c.cards.length, 0)
  return (
    <div ref={ref} className="body widget kanban" style={{ ['--col-w' as string]: `${node.colW ?? KANBAN_COL_W}px` }}>
      <header className="widget-head">
        <IconKanban className="widget-icon" />
        {editing ? (
          <RenameInput node={node} className="widget-rename" placeholder="Nom du Kanban" />
        ) : (
          <span
            className="widget-title"
            onDoubleClick={(e) => {
              e.stopPropagation()
              useBoard.setState({ editingId: node.id })
            }}
          >
            {node.name || 'Kanban'}
          </span>
        )}
        <span className="widget-meta">{total === 1 ? '1 carte' : `${total} cartes`}</span>
      </header>
      <div className="kanban-cols">
        {node.columns.map((col, i) => (
          <KColumn key={col.id} kanbanId={node.id} col={col} index={i} count={node.columns.length} />
        ))}
        <button className="kcol-add" onPointerDown={stop} onDoubleClick={stop} onClick={() => addColumn(node.id)}>
          <IconPlus width={13} height={13} />
          Colonne
        </button>
      </div>
    </div>
  )
}
