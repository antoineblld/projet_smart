import { useMemo, useRef, useState } from 'react'
import { onCalItemDown } from '../interactions'
import { addEvent } from '../kanban'
import { useBoard } from '../store'
import type { CalendarEvent, CalendarNode, KanbanCard } from '../types'
import { isoDate, todayIso } from '../utils'
import { IconCalendar, IconCheck, IconKanban, IconLeft, IconPlus, IconRight } from './Icons'
import { InlineInput, RenameInput, cls, stop, useFilterTag, useMeasure } from './common'

const WEEKDAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.']
const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

interface DueCard {
  kanbanId: string
  card: KanbanCard
}

export function CalendarBody({ node, editing }: { node: CalendarNode; editing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [adding, setAdding] = useState<string | null>(null)
  const nodes = useBoard((s) => s.data.nodes)
  const labels = useBoard((s) => s.labels)
  const drop = useBoard((s) => (s.calDrop?.calendarId === node.id ? s.calDrop.date : null))
  const dragged = useBoard((s) => s.calDrag?.eventId ?? s.calDrag?.card?.cardId ?? null)
  const tag = useFilterTag()

  // Évènements du calendrier + cartes de Kanban qui ont une échéance (sur ce tableau)
  const byDate = useMemo(() => {
    const events = new Map<string, CalendarEvent[]>()
    for (const ev of node.events) events.set(ev.date, [...(events.get(ev.date) ?? []), ev])
    for (const list of events.values()) list.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'))
    const cards = new Map<string, DueCard[]>()
    for (const n of Object.values(nodes))
      if (n.kind === 'kanban')
        for (const col of n.columns)
          for (const card of col.cards) if (card.due) cards.set(card.due, [...(cards.get(card.due) ?? []), { kanbanId: n.id, card }])
    return { events, cards }
  }, [node.events, nodes])

  const offset = (month.getDay() + 6) % 7
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - offset)
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const weeks = Math.ceil((offset + daysInMonth) / 7)
  const days = Array.from({ length: weeks * 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  const today = todayIso()
  const color = (id?: string) => labels.find((l) => l.id === id)?.color ?? 'var(--accent)'
  const shift = (delta: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1))
  const title = monthFmt.format(month)

  return (
    <div
      ref={ref}
      className="body widget calendar"
      style={{ width: node.w ?? 840, ['--cell-h' as string]: `${Math.round((node.w ?? 840) / 9.1)}px` }}
    >
      <header className="widget-head">
        <IconCalendar className="widget-icon" />
        {editing ? (
          <RenameInput node={node} className="widget-rename" placeholder="Nom du calendrier" />
        ) : (
          <span
            className="widget-title"
            onDoubleClick={(e) => {
              e.stopPropagation()
              useBoard.setState({ editingId: node.id })
            }}
          >
            {node.name || 'Planning'}
          </span>
        )}
        <span className="cal-month">{title.charAt(0).toUpperCase() + title.slice(1)}</span>
        <span className="cal-nav" onPointerDown={stop} onDoubleClick={stop}>
          <button className="icon-btn sm" onClick={() => shift(-1)} aria-label="Mois précédent">
            <IconLeft />
          </button>
          <button
            className="cal-today-btn"
            onClick={() => {
              const d = new Date()
              setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
            }}
          >
            Aujourd’hui
          </button>
          <button className="icon-btn sm" onClick={() => shift(1)} aria-label="Mois suivant">
            <IconRight />
          </button>
        </span>
      </header>
      <div className="cal-grid">
        {WEEKDAYS.map((d) => (
          <div key={d} className="cal-weekday">
            {d}
          </div>
        ))}
        {days.map((d) => {
          const iso = isoDate(d)
          const events = byDate.events.get(iso) ?? []
          const cards = byDate.cards.get(iso) ?? []
          const weekend = d.getDay() === 0 || d.getDay() === 6
          return (
            <div
              key={iso}
              className={cls('cal-cell', {
                other: d.getMonth() !== month.getMonth(),
                today: iso === today,
                past: iso < today,
                weekend,
                'drop-over': drop === iso,
              })}
              data-cal-day={iso}
              data-cal={node.id}
              onDoubleClick={(e) => {
                e.stopPropagation()
                setAdding(iso)
              }}
            >
              <div className="cal-day">
                <span className="cal-num">{d.getDate()}</span>
                <button className="cal-add" onPointerDown={stop} onDoubleClick={stop} onClick={() => setAdding(iso)} aria-label="Ajouter un évènement">
                  <IconPlus width={11} height={11} />
                </button>
              </div>
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className={cls('cal-event', { dragging: dragged === ev.id, dimmed: !!tag && ev.label !== tag })}
                  style={{ ['--c' as string]: color(ev.label) }}
                  onPointerDown={(e) => onCalItemDown(e, node.id, { eventId: ev.id, title: ev.title })}
                  onDoubleClick={stop}
                  title={ev.title}
                >
                  {ev.time && <b>{ev.time}</b>}
                  {ev.title}
                </div>
              ))}
              {cards.map(({ kanbanId, card }) => (
                <div
                  key={card.id}
                  className={cls('cal-event cal-card', { done: !!card.done, dragging: dragged === card.id, dimmed: !!tag && !card.labels.includes(tag) })}
                  style={{ ['--c' as string]: color(card.labels[0]) }}
                  onPointerDown={(e) => onCalItemDown(e, node.id, { card: { kanbanId, cardId: card.id }, title: card.title })}
                  onDoubleClick={stop}
                  title={`Carte Kanban : ${card.title}`}
                >
                  {card.done ? <IconCheck width={10} height={10} strokeWidth={2.4} /> : <IconKanban width={10} height={10} />}
                  {card.title}
                </div>
              ))}
              {adding === iso && (
                <InlineInput
                  value=""
                  placeholder="Nouvel évènement"
                  className="cal-input"
                  onDone={(v) => {
                    setAdding(null)
                    if (v) addEvent(node.id, iso, v)
                  }}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
