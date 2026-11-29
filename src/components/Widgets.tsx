import { useLayoutEffect, useRef, useState } from 'react'
import { onFrameResizeDown } from '../interactions'
import { addItem, deleteItem, editItem, toggleItem } from '../kanban'
import { setNoteText, useBoard } from '../store'
import type { BookmarkNode, ChecklistNode, FrameNode, NoteNode, TextNode } from '../types'
import { BOOKMARK_W, CHECKLIST_W, NOTE_W, prettyUrl } from '../utils'
import { IconCheck, IconChecklist, IconClose, IconPlus } from './Icons'
import { TaskRefs } from './TaskRefs'
import { InlineInput, RenameInput, TagDots, cls, stop, useMeasure } from './common'

/** Zone de texte qui s'agrandit avec son contenu. */
function AutoTextarea({
  initial,
  onDone,
  className,
  placeholder,
}: {
  initial: string
  onDone: (v: string) => void
  className: string
  placeholder: string
}) {
  const [draft, setDraft] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const ta = ref.current
    if (!ta) return
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }, [])
  useLayoutEffect(() => {
    const ta = ref.current
    if (ta) {
      ta.style.height = '0px'
      ta.style.height = ta.scrollHeight + 'px'
    }
  }, [draft])
  const finish = () => onDone(draft.replace(/\s+$/, ''))
  return (
    <textarea
      ref={ref}
      className={className}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onPointerDown={stop}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) (e.target as HTMLTextAreaElement).blur()
      }}
    />
  )
}

const stopEditing = () => useBoard.setState({ editingId: null })

// ---------- Note ----------

export function NoteBody({ node, editing }: { node: NoteNode; editing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  return (
    <div ref={ref} className={cls('body note-card', node.color && node.color !== 'default' && `note-${node.color}`)} style={{ width: node.w ?? NOTE_W }}>
      {editing ? (
        <AutoTextarea
          initial={node.text}
          className="note-input"
          placeholder="Écrire une note…"
          onDone={(v) => {
            setNoteText(node.id, v)
            stopEditing()
          }}
        />
      ) : node.text ? (
        <div className="note-text">{node.text}</div>
      ) : (
        <div className="note-text placeholder">Note vide</div>
      )}
      {node.tags?.length ? (
        <div className="note-tags">
          <TagDots tags={node.tags} />
        </div>
      ) : null}
    </div>
  )
}

// ---------- Texte libre (titres) ----------

export function TextBody({ node, editing }: { node: TextNode; editing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  return (
    <div ref={ref} className={cls('body text-block', `text-${node.size}`, { editing, sized: !!node.w })} style={node.w ? { width: node.w } : undefined}>
      {editing ? (
        <AutoTextarea
          initial={node.text}
          className="text-input"
          placeholder="Votre titre"
          onDone={(v) => {
            setNoteText(node.id, v)
            stopEditing()
          }}
        />
      ) : node.text ? (
        node.text
      ) : (
        <span className="placeholder">Texte</span>
      )}
    </div>
  )
}

// ---------- Liste de tâches ----------

function AddLine({ placeholder, onAdd, autoFocus }: { placeholder: string; onAdd: (t: string) => void; autoFocus?: boolean }) {
  const [v, setV] = useState('')
  return (
    <label className="add-line" onPointerDown={stop} onDoubleClick={stop}>
      <IconPlus width={13} height={13} />
      <input
        value={v}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter' && v.trim()) {
            onAdd(v)
            setV('')
          }
          if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
        }}
      />
    </label>
  )
}

export function ChecklistBody({ node, editing }: { node: ChecklistNode; editing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  const [editingItem, setEditingItem] = useState<string | null>(null)
  const taskDrop = useBoard((s) => (s.taskDrop?.widgetId === node.id ? s.taskDrop.taskId : null))
  const flashId = useBoard((s) => s.flashId)
  const done = node.items.filter((i) => i.done).length
  const total = node.items.length
  return (
    <div ref={ref} className="body widget checklist" style={{ width: node.w ?? CHECKLIST_W }}>
      <header className="widget-head">
        <IconChecklist className="widget-icon" />
        {editing ? (
          <RenameInput node={node} className="widget-rename" placeholder="Nom de la liste" />
        ) : (
          <span
            className="widget-title"
            onDoubleClick={(e) => {
              e.stopPropagation()
              useBoard.setState({ editingId: node.id })
            }}
          >
            {node.name || 'Liste'}
          </span>
        )}
        <TagDots tags={node.tags} />
        <span className="widget-meta">
          {done}/{total}
        </span>
      </header>
      {total > 0 && (
        <div className="progress">
          <div className={cls({ complete: done === total })} style={{ width: `${(done / total) * 100}%` }} />
        </div>
      )}
      {total > 0 && (
        <ul className="check-items">
          {node.items.map((it) => (
            <li
              key={it.id}
              className={cls('check-item', { done: it.done, 'task-drop': taskDrop === it.id, flash: flashId === it.id })}
              data-task={`${node.id}:${it.id}`}
            >
              <button
                className="check-box"
                onPointerDown={stop}
                onDoubleClick={stop}
                onClick={() => toggleItem(node.id, it.id)}
                aria-label={it.done ? 'Décocher' : 'Cocher'}
              >
                {it.done && <IconCheck width={11} height={11} strokeWidth={2.4} />}
              </button>
              {editingItem === it.id ? (
                <InlineInput
                  value={it.text}
                  className="check-edit"
                  onDone={(v) => {
                    setEditingItem(null)
                    if (v !== null) editItem(node.id, it.id, v)
                  }}
                />
              ) : (
                <span className="check-main">
                  <span
                    className="check-text"
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      setEditingItem(it.id)
                    }}
                  >
                    {it.text}
                  </span>
                  <TaskRefs widgetId={node.id} taskId={it.id} refs={it.refs} />
                </span>
              )}
              <button className="check-del" onPointerDown={stop} onClick={() => deleteItem(node.id, it.id)} aria-label="Supprimer">
                <IconClose width={12} height={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <AddLine placeholder="Ajouter un élément" onAdd={(t) => addItem(node.id, t)} autoFocus={!editing && total === 0} />
    </div>
  )
}

// ---------- Zone ----------

export function FrameBody({ node, editing }: { node: FrameNode; editing: boolean }) {
  return (
    <div className={cls('body frame', `frame-${node.color ?? 'gray'}`)} style={{ width: node.w, height: node.h }}>
      <div
        className="frame-title"
        onDoubleClick={(e) => {
          e.stopPropagation()
          useBoard.setState({ editingId: node.id })
        }}
      >
        {editing ? <RenameInput node={node} className="frame-rename" placeholder="Nom de la zone" /> : node.name || 'Zone'}
      </div>
      <div className="frame-resize" onPointerDown={(e) => onFrameResizeDown(e, node.id)} title="Redimensionner" />
    </div>
  )
}

// ---------- Lien web ----------

const HUES = [4, 24, 42, 145, 170, 205, 225, 262, 290, 330]

export function BookmarkBody({ node, editing }: { node: BookmarkNode; editing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  const host = prettyUrl(node.url).split('/')[0]
  let hash = 0
  for (const ch of host) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  const hue = HUES[hash % HUES.length]
  return (
    <div ref={ref} className="body bookmark" style={{ width: node.w ?? BOOKMARK_W }}>
      <span className="bm-avatar" style={{ background: `hsl(${hue} 70% 52%)` }}>
        {host.charAt(0).toUpperCase()}
      </span>
      <span className="bm-text">
        {editing ? <RenameInput node={node} className="bm-rename" /> : <span className="bm-title">{node.name || host}</span>}
        <span className="bm-url">{prettyUrl(node.url)}</span>
      </span>
      <TagDots tags={node.tags} />
    </div>
  )
}
