// Actions des widgets Kanban et Liste (checklist). Toutes passent par l'historique.

import { commit, updateNodes, useBoard } from './store'
import type { BoardData, ChecklistItem, ChecklistNode, KanbanCard, KanbanColumn, KanbanNode } from './types'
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
