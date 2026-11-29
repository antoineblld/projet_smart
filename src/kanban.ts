// Actions des widgets Kanban et Liste (checklist). Toutes passent par l'historique.

import { commit, updateNodes, useBoard } from './store'
import type { BoardData, CalendarEvent, CalendarNode, ChecklistItem, ChecklistNode, KanbanCard, KanbanColumn, KanbanNode } from './types'
import { uid } from './utils'

function editKanban(d: BoardData, id: string, fn: (cols: KanbanColumn[]) => KanbanColumn[]): BoardData {
  return updateNodes(d, [id], (n) => (n.kind === 'kanban' ? { ...n, columns: fn(n.columns) } : n))
}

const mapCards = (cols: KanbanColumn[], colId: string, fn: (cards: KanbanCard[]) => KanbanCard[]) =>
  cols.map((c) => (c.id === colId ? { ...c, cards: fn(c.cards) } : c))

export function addColumn(kanbanId: string, title = 'Nouvelle colonne') {
  const col: KanbanColumn = { id: uid(), title, cards: [] }
  commit((d) => editKanban(d, kanbanId, (cols) => [...cols, col]))
  return col.id
}

export function renameColumn(kanbanId: string, colId: string, title: string) {
  const clean = title.trim()
  if (!clean) return
  commit((d) => editKanban(d, kanbanId, (cols) => cols.map((c) => (c.id === colId ? { ...c, title: clean } : c))))
}

export function deleteColumn(kanbanId: string, colId: string) {
  commit((d) => editKanban(d, kanbanId, (cols) => cols.filter((c) => c.id !== colId)))
}

export function moveColumn(kanbanId: string, colId: string, delta: number) {
  commit((d) =>
    editKanban(d, kanbanId, (cols) => {
      const i = cols.findIndex((c) => c.id === colId)
      const j = i + delta
      if (i < 0 || j < 0 || j >= cols.length) return cols
      const next = [...cols]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    }),
  )
}

export function addCard(kanbanId: string, colId: string, title: string) {
  const clean = title.trim()
  if (!clean) return
  const card: KanbanCard = { id: uid(), title: clean, notes: '', labels: [] }
  commit((d) => editKanban(d, kanbanId, (cols) => mapCards(cols, colId, (cards) => [...cards, card])))
}

export function findCard(kanban: KanbanNode, cardId: string) {
  for (const col of kanban.columns) {
    const card = col.cards.find((c) => c.id === cardId)
    if (card) return { col, card }
  }
  return null
}

export function updateCard(kanbanId: string, cardId: string, patch: Partial<KanbanCard>) {
  commit((d) =>
    editKanban(d, kanbanId, (cols) =>
      cols.map((c) => ({ ...c, cards: c.cards.map((k) => (k.id === cardId ? { ...k, ...patch } : k)) })),
    ),
  )
}

export function deleteCard(kanbanId: string, cardId: string) {
  commit((d) => editKanban(d, kanbanId, (cols) => cols.map((c) => ({ ...c, cards: c.cards.filter((k) => k.id !== cardId) }))))
}

/** Déplace une carte (y compris vers un autre Kanban). `index` = position dans la colonne sans la carte. */
export function moveCard(fromKanban: string, cardId: string, toKanban: string, toCol: string, index: number) {
  commit((d) => {
    const src = d.nodes[fromKanban]
    if (src?.kind !== 'kanban') return d
    const found = findCard(src, cardId)
    if (!found) return d
    const removed = editKanban(d, fromKanban, (cols) => cols.map((c) => ({ ...c, cards: c.cards.filter((k) => k.id !== cardId) })))
    return editKanban(removed, toKanban, (cols) =>
      mapCards(cols, toCol, (cards) => {
        const next = [...cards]
        next.splice(Math.max(0, Math.min(index, next.length)), 0, found.card)
        return next
      }),
    )
  })
}

export function openCard(kanbanId: string, cardId: string) {
  useBoard.setState({ cardEditor: { kanbanId, cardId } })
}

// ---------- Liste (checklist) ----------

function editChecklist(id: string, fn: (items: ChecklistItem[]) => ChecklistItem[]) {
  commit((d) => updateNodes(d, [id], (n) => (n.kind === 'checklist' ? ({ ...n, items: fn(n.items) } as ChecklistNode) : n)))
}

export function addItem(id: string, text: string) {
  const clean = text.trim()
  if (!clean) return
  editChecklist(id, (items) => [...items, { id: uid(), text: clean, done: false }])
}

export function toggleItem(id: string, itemId: string) {
  editChecklist(id, (items) => items.map((it) => (it.id === itemId ? { ...it, done: !it.done } : it)))
}

export function editItem(id: string, itemId: string, text: string) {
  const clean = text.trim()
  editChecklist(id, (items) =>
    clean ? items.map((it) => (it.id === itemId ? { ...it, text: clean } : it)) : items.filter((it) => it.id !== itemId),
  )
}

export function deleteItem(id: string, itemId: string) {
  editChecklist(id, (items) => items.filter((it) => it.id !== itemId))
}

export function clearDone(id: string) {
  editChecklist(id, (items) => items.filter((it) => !it.done))
}

// ---------- Calendrier ----------

function editCalendar(d: BoardData, id: string, fn: (events: CalendarEvent[]) => CalendarEvent[]): BoardData {
  return updateNodes(d, [id], (n) => (n.kind === 'calendar' ? ({ ...n, events: fn(n.events) } as CalendarNode) : n))
}

export function addEvent(calendarId: string, date: string, title: string) {
  const clean = title.trim()
  if (!clean) return
  commit((d) => editCalendar(d, calendarId, (ev) => [...ev, { id: uid(), title: clean, date }]))
}

export function updateEvent(calendarId: string, eventId: string, patch: Partial<CalendarEvent>) {
  commit((d) => editCalendar(d, calendarId, (ev) => ev.map((e) => (e.id === eventId ? { ...e, ...patch } : e))))
}

export function deleteEvent(calendarId: string, eventId: string) {
  commit((d) => editCalendar(d, calendarId, (ev) => ev.filter((e) => e.id !== eventId)))
}

/** Déplace un évènement à une autre date (éventuellement vers un autre calendrier). */
export function moveEvent(fromId: string, eventId: string, toId: string, date: string) {
  commit((d) => {
    const src = d.nodes[fromId]
    if (src?.kind !== 'calendar') return d
    const ev = src.events.find((e) => e.id === eventId)
    if (!ev) return d
    if (fromId === toId) return editCalendar(d, fromId, (list) => list.map((e) => (e.id === eventId ? { ...e, date } : e)))
    const removed = editCalendar(d, fromId, (list) => list.filter((e) => e.id !== eventId))
    return editCalendar(removed, toId, (list) => [...list, { ...ev, date }])
  })
}

// ---------- Éléments joints aux tâches (cartes Kanban et lignes de liste) ----------

export function attachToTask(widgetId: string, taskId: string, ids: string[]) {
  const add = (refs: string[] = []) => [...refs, ...ids.filter((id) => !refs.includes(id))]
  commit((d) =>
    updateNodes(d, [widgetId], (n) => {
      if (n.kind === 'kanban')
        return { ...n, columns: n.columns.map((c) => ({ ...c, cards: c.cards.map((k) => (k.id === taskId ? { ...k, refs: add(k.refs) } : k)) })) }
      if (n.kind === 'checklist') return { ...n, items: n.items.map((it) => (it.id === taskId ? { ...it, refs: add(it.refs) } : it)) }
      return n
    }),
  )
}

export function detachFromTask(widgetId: string, taskId: string, refId: string) {
  const remove = (refs: string[] = []) => refs.filter((r) => r !== refId)
  commit((d) =>
    updateNodes(d, [widgetId], (n) => {
      if (n.kind === 'kanban')
        return { ...n, columns: n.columns.map((c) => ({ ...c, cards: c.cards.map((k) => (k.id === taskId ? { ...k, refs: remove(k.refs) } : k)) })) }
      if (n.kind === 'checklist') return { ...n, items: n.items.map((it) => (it.id === taskId ? { ...it, refs: remove(it.refs) } : it)) }
      return n
    }),
  )
}

export function setColumnColor(kanbanId: string, colId: string, color: string | undefined) {
  commit((d) => editKanban(d, kanbanId, (cols) => cols.map((c) => (c.id === colId ? { ...c, color } : c))))
}
