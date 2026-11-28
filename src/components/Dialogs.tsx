import { useEffect, useState } from 'react'
import { LABEL_COLORS, addLabel, deleteLabel, updateLabel } from '../boards'
import { deleteCard, deleteEvent, findCard, moveCard, updateCard, updateEvent } from '../kanban'
import { openMenu, showToast, toggleTag, useBoard } from '../store'
import type { CalendarEvent, KanbanCard } from '../types'
import { displayName } from '../utils'
import { IconCheck, IconClose, IconPlus, IconTrash } from './Icons'
import { cls } from './common'

function Modal({ onClose, children, className }: { onClose: () => void; children: React.ReactNode; className?: string }) {
  return (
    <div className="modal-backdrop ui-layer" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className={cls('dialog', className)}
        role="dialog"
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
        }}
      >
        {children}
      </div>
    </div>
  )
}

// ---------- Boîte de dialogue simple (saisie ou confirmation) ----------

export function Dialog() {
  const d = useBoard((s) => s.dialog)
  const [value, setValue] = useState('')
  useEffect(() => setValue(d?.input?.value ?? ''), [d])
  if (!d) return null
  const close = () => {
    useBoard.setState({ dialog: null })
    d.onCancel?.()
  }
  const ok = () => {
    useBoard.setState({ dialog: null })
    d.onConfirm(value)
  }
  return (
    <Modal onClose={close} className="dialog-sm">
      <h2>{d.title}</h2>
      {d.message && <p className="dialog-msg">{d.message}</p>}
      {d.input && (
        <input
          autoFocus
          className="field"
          value={value}
          placeholder={d.input.placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok()}
        />
      )}
      <div className="dialog-actions">
        <button className="btn" onClick={close}>
          {d.cancelLabel ?? 'Annuler'}
        </button>
        <button className={cls('btn primary', { danger: !!d.danger })} autoFocus={!d.input} onClick={ok}>
          {d.confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

// ---------- Étiquettes d'un ou plusieurs éléments ----------

export function TagPicker() {
  const ids = useBoard((s) => s.tagPicker)
  const labels = useBoard((s) => s.labels)
  const nodes = useBoard((s) => s.data.nodes)
  if (!ids) return null
  const close = () => useBoard.setState({ tagPicker: null })
  const first = nodes[ids[0]]
  return (
    <Modal onClose={close} className="dialog-sm">
      <h2>Étiquettes</h2>
      <p className="dialog-msg">{ids.length > 1 ? `${ids.length} éléments sélectionnés` : first ? displayName(first) : ''}</p>
      <div className="tag-list">
        {labels.map((l) => {
          const all = ids.every((id) => nodes[id]?.tags?.includes(l.id))
          const some = !all && ids.some((id) => nodes[id]?.tags?.includes(l.id))
          return (
            <button key={l.id} className={cls('tag-option', { on: all })} onClick={() => toggleTag(ids, l.id)}>
              <span className="tag-dot lg" style={{ background: l.color }} />
              <span className="tag-name">{l.name}</span>
              <span className="tag-check">{all ? <IconCheck width={14} height={14} /> : some ? '–' : null}</span>
            </button>
          )
        })}
        {!labels.length && <p className="dialog-msg">Aucune étiquette pour l'instant.</p>}
      </div>
      <div className="dialog-actions spread">
        <button className="btn subtle" onClick={() => useBoard.setState({ tagPicker: null, labelManager: true })}>
          Gérer les étiquettes…
        </button>
        <button className="btn primary" onClick={close}>
          OK
        </button>
      </div>
    </Modal>
  )
}

// ---------- Gestion des étiquettes ----------

export function LabelManager() {
  const open = useBoard((s) => s.labelManager)
  const labels = useBoard((s) => s.labels)
  if (!open) return null
  const close = () => useBoard.setState({ labelManager: false })
  return (
    <Modal onClose={close} className="dialog-md">
      <h2>Étiquettes</h2>
      <p className="dialog-msg">Elles servent sur les cartes Kanban et sur les éléments, dans tous vos tableaux.</p>
      <div className="label-rows">
        {labels.map((l) => (
          <div key={l.id} className="label-row">
            <button
              className="swatch"
              style={{ background: l.color }}
              title="Changer la couleur"
              onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                openMenu(r.left, r.bottom + 6, [
                  {
                    swatches: LABEL_COLORS.map((c) => ({ id: c, title: c, color: c })),
                    value: l.color,
                    onPick: (c) => updateLabel(l.id, { color: c }),
                  },
                ])
              }}
            />
            <input className="field" value={l.name} onChange={(e) => updateLabel(l.id, { name: e.target.value })} />
            <button className="icon-btn danger" title="Supprimer l'étiquette" onClick={() => deleteLabel(l.id)}>
              <IconTrash />
            </button>
          </div>
        ))}
      </div>
      <div className="dialog-actions spread">
        <button
          className="btn subtle"
          onClick={() => addLabel('Nouvelle étiquette', LABEL_COLORS[labels.length % LABEL_COLORS.length])}
        >
          <IconPlus /> Nouvelle étiquette
        </button>
        <button className="btn primary" onClick={close}>
          Terminé
        </button>
      </div>
    </Modal>
  )
}

// ---------- Carte de Kanban ----------

export function CardEditor() {
  const ce = useBoard((s) => s.cardEditor)
  const kanban = useBoard((s) => (s.cardEditor ? s.data.nodes[s.cardEditor.kanbanId] : undefined))
  const labels = useBoard((s) => s.labels)
  const found = kanban?.kind === 'kanban' && ce ? findCard(kanban, ce.cardId) : null
  const [draft, setDraft] = useState<KanbanCard | null>(null)
  const [colId, setColId] = useState('')

  useEffect(() => {
    setDraft(found ? { ...found.card } : null)
    setColId(found?.col.id ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ce?.cardId])

  if (!ce || !found || !draft || kanban?.kind !== 'kanban') return null

  const close = (save = true) => {
    useBoard.setState({ cardEditor: null })
    if (!save) return
    const c = found.card
    const next = { ...draft, title: draft.title.trim() || c.title }
    if (JSON.stringify(next) !== JSON.stringify(c)) updateCard(ce.kanbanId, c.id, next)
    if (colId && colId !== found.col.id) {
      const target = kanban.columns.find((x) => x.id === colId)
      moveCard(ce.kanbanId, c.id, ce.kanbanId, colId, target?.cards.length ?? 0)
    }
  }
  const toggleLabel = (id: string) =>
    setDraft({ ...draft, labels: draft.labels.includes(id) ? draft.labels.filter((x) => x !== id) : [...draft.labels, id] })

  return (
    <Modal onClose={() => close()} className="dialog-card">
      <div className="card-top">
        <select className="field select" value={colId} onChange={(e) => setColId(e.target.value)} title="Colonne">
          {kanban.columns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <button className="icon-btn" onClick={() => close()} title="Fermer (Échap)">
          <IconClose />
        </button>
      </div>
      <textarea
        className="card-title-input"
        value={draft.title}
        rows={1}
        placeholder="Titre de la carte"
        onChange={(e) => setDraft({ ...draft, title: e.target.value.replace(/\n/g, ' ') })}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      <div className="card-field">
        <span className="card-label">Étiquettes</span>
        <div className="card-chips">
          {labels.map((l) => (
            <button
              key={l.id}
              className={cls('chip clickable', { active: draft.labels.includes(l.id), off: !draft.labels.includes(l.id) })}
              style={{ ['--c' as string]: l.color }}
              onClick={() => toggleLabel(l.id)}
            >
              {l.name}
            </button>
          ))}
          <button className="chip-add" onClick={() => useBoard.setState({ labelManager: true })} title="Gérer les étiquettes">
            <IconPlus width={12} height={12} />
          </button>
        </div>
      </div>
      <div className="card-row">
        <label className="card-field">
          <span className="card-label">Échéance</span>
          <span className="date-wrap">
            <input className="field" type="date" value={draft.due ?? ''} onChange={(e) => setDraft({ ...draft, due: e.target.value || undefined })} />
            {draft.due && (
              <button className="icon-btn xs" onClick={() => setDraft({ ...draft, due: undefined })} title="Retirer la date">
                <IconClose width={11} height={11} />
              </button>
            )}
          </span>
        </label>
        <label className="card-done">
          <input type="checkbox" checked={!!draft.done} onChange={(e) => setDraft({ ...draft, done: e.target.checked })} />
          Terminée
        </label>
      </div>
      <label className="card-field">
        <span className="card-label">Description</span>
        <textarea
          className="field card-notes"
          value={draft.notes}
          placeholder="Ajouter des détails…"
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </label>
      <div className="dialog-actions spread">
        <button
          className="btn subtle danger-text"
          onClick={() => {
            close(false)
            deleteCard(ce.kanbanId, ce.cardId)
            showToast('Carte supprimée', true)
          }}
        >
          <IconTrash /> Supprimer
        </button>
        <button className="btn primary" onClick={() => close()}>
          Fermer
        </button>
      </div>
    </Modal>
  )
}

// ---------- Évènement du calendrier ----------

export function EventEditor() {
  const ed = useBoard((s) => s.eventEditor)
  const cal = useBoard((s) => (s.eventEditor ? s.data.nodes[s.eventEditor.calendarId] : undefined))
  const labels = useBoard((s) => s.labels)
  const ev = cal?.kind === 'calendar' && ed ? cal.events.find((e) => e.id === ed.eventId) : undefined
  const [draft, setDraft] = useState<CalendarEvent | null>(null)

  useEffect(() => {
    setDraft(ev ? { ...ev } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed?.eventId])

  if (!ed || !ev || !draft) return null

  const close = (save = true) => {
    useBoard.setState({ eventEditor: null })
    if (!save) return
    const next = { ...draft, title: draft.title.trim() || ev.title, date: draft.date || ev.date }
    if (JSON.stringify(next) !== JSON.stringify(ev)) updateEvent(ed.calendarId, ev.id, next)
  }

  return (
    <Modal onClose={() => close()} className="dialog-sm">
      <div className="card-top">
        <span className="card-label">Évènement</span>
        <button className="icon-btn" onClick={() => close()} title="Fermer (Échap)">
          <IconClose />
        </button>
      </div>
      <input
        className="card-title-input"
        value={draft.title}
        placeholder="Titre"
        autoFocus
        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && close()}
      />
      <div className="card-row">
        <label className="card-field">
          <span className="card-label">Date</span>
          <input className="field" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
        </label>
        <label className="card-field">
          <span className="card-label">Heure</span>
          <input
            className="field"
            type="time"
            value={draft.time ?? ''}
            onChange={(e) => setDraft({ ...draft, time: e.target.value || undefined })}
          />
        </label>
      </div>
      <div className="card-field">
        <span className="card-label">Couleur / étiquette</span>
        <div className="card-chips">
          {labels.map((l) => (
            <button
              key={l.id}
              className={cls('chip clickable', { active: draft.label === l.id, off: draft.label !== l.id })}
              style={{ ['--c' as string]: l.color }}
              onClick={() => setDraft({ ...draft, label: draft.label === l.id ? undefined : l.id })}
            >
              {l.name}
            </button>
          ))}
        </div>
      </div>
      <div className="dialog-actions spread">
        <button
          className="btn subtle danger-text"
          onClick={() => {
            close(false)
            deleteEvent(ed.calendarId, ev.id)
            showToast('Évènement supprimé', true)
          }}
        >
          <IconTrash /> Supprimer
        </button>
        <button className="btn primary" onClick={() => close()}>
          Fermer
        </button>
      </div>
    </Modal>
  )
}
