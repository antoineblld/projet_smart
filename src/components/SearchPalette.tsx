import { useEffect, useMemo, useRef, useState } from 'react'
import { loadBoardRecord, switchBoard } from '../boards'
import { openPage, pageText } from '../pages'
import { flash, useBoard } from '../store'
import type { BoardNode } from '../types'
import { KIND_LABEL, ancestorsOf, bodyRect, clamp, displayName, normalize, rootAncestor } from '../utils'
import { RowIcon } from './FolderPanel'
import { IconCalendar, IconChecklist, IconFrame, IconKanban, IconSearch, IconText } from './Icons'
import { cls } from './common'

interface Entry {
  key: string
  boardId: string
  boardIcon: string
  nodeId?: string
  cardId?: string
  title: string
  sub: string
  hay: string
  node?: BoardNode
  type: 'board' | 'node' | 'card'
}

async function buildIndex(): Promise<Entry[]> {
  const s = useBoard.getState()
  const out: Entry[] = []
  const titles = new Map(s.boards.map((b) => [b.id, (b.id === s.boardId ? s.data.title : b.title) || 'Sans titre']))
  for (const b of s.boards) {
    const boardTitle = (b.id === s.boardId ? s.data.title : b.title) || 'Sans titre'
    out.push({ key: b.id, boardId: b.id, boardIcon: b.icon, title: boardTitle, sub: 'Tableau', hay: normalize(boardTitle), type: 'board' })
    const rec = await loadBoardRecord(b.id)
    if (!rec) continue
    const nodes = rec.data.nodes
    for (const n of Object.values(nodes)) {
      const path = ancestorsOf(nodes, n.id)
        .reverse()
        .map((id) => nodes[id]?.name)
      const sub = [boardTitle, ...path].join(' › ')
      let extra = ''
      if (n.kind === 'note' || n.kind === 'text') extra = n.text
      if (n.kind === 'bookmark') extra = n.url
      if (n.kind === 'checklist') extra = n.items.map((i) => i.text).join(' ')
      if (n.kind === 'calendar') extra = n.events.map((e) => e.title).join(' ')
      if (n.kind === 'page') extra = pageText(n.doc)
      const title = n.kind === 'boardlink' ? (titles.get(n.boardId) ?? displayName(n)) : displayName(n)
      out.push({ key: n.id, boardId: b.id, boardIcon: b.icon, nodeId: n.id, title, sub, hay: normalize(`${title} ${extra}`), node: n, type: 'node' })
      if (n.kind === 'kanban')
        for (const c of n.columns)
          for (const k of c.cards)
            out.push({
              key: k.id,
              boardId: b.id,
              boardIcon: b.icon,
              nodeId: n.id,
              cardId: k.id,
              title: k.title,
              sub: `${boardTitle} › ${displayName(n)} › ${c.title}`,
              hay: normalize(`${k.title} ${k.notes}`),
              type: 'card',
            })
    }
  }
  return out
}

/** Centre la vue sur un élément (en dépliant les dossiers qui le contiennent). */
export function focusNode(nodeId: string, cardId?: string) {
  const s = useBoard.getState()
  const n = s.data.nodes[nodeId]
  if (!n) return
  const expanded = { ...s.expanded }
  for (const a of ancestorsOf(s.data.nodes, nodeId)) expanded[a] = true
  const root = rootAncestor(s.data.nodes, nodeId)!
  const r = bodyRect(root, s.sizes)
  const zoom = clamp(s.viewport.zoom, 0.6, 1.2)
  const left = s.sidebarOpen ? 280 : 0
  const W = window.innerWidth - left
  useBoard.setState({
    expanded,
    selection: cardId ? [] : [nodeId],
    viewport: {
      zoom,
      x: left + W / 2 - (r.x + r.w / 2) * zoom,
      y: window.innerHeight / 2.3 - (r.y + Math.min(r.h, 280) / 2) * zoom,
    },
  })
  flash(cardId ?? nodeId)
}

function EntryIcon({ e }: { e: Entry }) {
  if (e.type === 'board') return <span className="emoji">{e.boardIcon}</span>
  if (e.type === 'card') return <IconKanban width={15} height={15} />
  const n = e.node!
  if (n.kind === 'kanban') return <IconKanban width={15} height={15} />
  if (n.kind === 'checklist') return <IconChecklist width={15} height={15} />
  if (n.kind === 'frame') return <IconFrame width={15} height={15} />
  if (n.kind === 'text') return <IconText width={15} height={15} />
  if (n.kind === 'calendar') return <IconCalendar width={15} height={15} />
  return <RowIcon node={n} />
}

export function SearchPalette() {
  const open = useBoard((s) => s.searchOpen)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<Entry[]>([])
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    buildIndex().then(setIndex)
  }, [open])

  const results = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean)
    const boardId = useBoard.getState().boardId
    if (!words.length) return index.filter((e) => e.type === 'board')
    return index
      .filter((e) => words.every((w) => e.hay.includes(w)))
      .map((e) => {
        const t = normalize(e.title)
        const score = (t.startsWith(words[0]) ? 0 : t.includes(words[0]) ? 1 : 2) + (e.boardId === boardId ? 0 : 0.5)
        return { e, score }
      })
      .sort((a, b) => a.score - b.score)
      .slice(0, 60)
      .map((x) => x.e)
  }, [index, query])

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null
  const close = () => useBoard.setState({ searchOpen: false })
  const go = async (e: Entry | undefined) => {
    if (!e) return
    close()
    if (e.boardId !== useBoard.getState().boardId) await switchBoard(e.boardId)
    if (e.nodeId)
      requestAnimationFrame(() => {
        focusNode(e.nodeId!, e.cardId)
        // un document trouvé s'ouvre directement
        if (e.node?.kind === 'page') openPage(e.nodeId!)
      })
  }

  return (
    <div className="modal-backdrop top ui-layer" onPointerDown={(ev) => ev.target === ev.currentTarget && close()}>
      <div className="palette" role="dialog" aria-label="Rechercher">
        <label className="palette-input">
          <IconSearch />
          <input
            autoFocus
            value={query}
            placeholder="Rechercher un tableau, un fichier, une note, une carte…"
            onChange={(ev) => {
              setQuery(ev.target.value)
              setActive(0)
            }}
            onKeyDown={(ev) => {
              ev.stopPropagation()
              if (ev.key === 'Escape') close()
              if (ev.key === 'ArrowDown') {
                ev.preventDefault()
                setActive((a) => Math.min(a + 1, results.length - 1))
              }
              if (ev.key === 'ArrowUp') {
                ev.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              }
              if (ev.key === 'Enter') go(results[active])
            }}
          />
        </label>
        <div className="palette-list" ref={listRef}>
          {!query && <div className="palette-heading">Tableaux</div>}
          {results.map((e, i) => (
            <button
              key={e.key + i}
              className={cls('palette-item', { active: i === active })}
              onMouseMove={() => setActive(i)}
              onClick={() => go(e)}
            >
              <span className="palette-icon">
                <EntryIcon e={e} />
              </span>
              <span className="palette-text">
                <span className="palette-title">{e.title}</span>
                <span className="palette-sub">{e.sub}</span>
              </span>
              <span className="palette-kind">{e.type === 'card' ? 'Carte' : e.type === 'board' ? '' : KIND_LABEL[e.node!.kind]}</span>
            </button>
          ))}
          {query && !results.length && <div className="palette-empty">Aucun résultat pour « {query} »</div>}
        </div>
      </div>
    </div>
  )
}
