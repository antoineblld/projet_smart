import { useEffect, useMemo, useRef, useState } from 'react'
import { showLinkMenu } from '../interactions'
import { closeMenu, setLinkLabel, useBoard } from '../store'
import type { Link } from '../types'
import { curveBetween, routeLink } from '../routing'
import type { Rect } from '../types'
import { linkRect, rectExitPoint, rootAncestor } from '../utils'
import { cls, stop } from './common'

function LabelEditor({ link, x, y }: { link: Link; x: number; y: number }) {
  const [value, setValue] = useState(link.label)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save) setLinkLabel(link.id, value.trim())
    useBoard.setState({ editingLinkId: null })
  }
  return (
    <input
      ref={ref}
      className="link-label editing"
      style={{ left: x, top: y, width: Math.max(90, value.length * 7.5 + 28) }}
      value={value}
      placeholder="Libellé"
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={stop}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
    />
  )
}

export function LinksLayer() {
  const links = useBoard((s) => s.data.links)
  const nodes = useBoard((s) => s.data.nodes)
  const sizes = useBoard((s) => s.sizes)
  const selectedLink = useBoard((s) => s.selectedLink)
  const editingLinkId = useBoard((s) => s.editingLinkId)
  const draft = useBoard((s) => s.linkDraft)

  const shapes = useMemo(() => {
    // Obstacles à contourner : tout ce qui est posé sur le tableau, sauf les zones
    const rects = new Map<string, Rect>()
    for (const id in nodes) {
      const n = nodes[id]
      if (n.parentId === null && n.kind !== 'frame') rects.set(id, linkRect(n, sizes))
    }
    return Object.values(links).flatMap((l) => {
      // Si un élément est rangé dans un dossier, le lien s'accroche au dossier visible
      const a = rootAncestor(nodes, l.from)
      const b = rootAncestor(nodes, l.to)
      if (!a || !b || a.id === b.id) return []
      const ra = linkRect(a, sizes)
      const rb = linkRect(b, sizes)
      const obstacles = [...rects].filter(([id]) => id !== a.id && id !== b.id).map(([, r]) => r)
      const route = routeLink(ra, rb, obstacles)
      return [{ l, d: route.d, mid: route.mid, start: route.start, end: route.end, length: route.length }]
    })
  }, [links, nodes, sizes])

  let draftPath: string | null = null
  if (draft) {
    const src = nodes[draft.from]
    if (src) {
      const r = linkRect(src, sizes)
      const tgt = draft.target ? rootAncestor(nodes, draft.target) : null
      let end = { x: draft.x, y: draft.y }
      if (tgt) {
        const rt = linkRect(tgt, sizes)
        end = rectExitPoint(rt, r.x + r.w / 2, r.y + r.h / 2, 12)
      }
      const start = rectExitPoint(r, end.x, end.y, 8)
      draftPath = curveBetween(start, end).d
    }
  }

  return (
    <>
      <svg className="links" width="1" height="1">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M1.5 1.5 7.5 5 1.5 8.5" fill="none" style={{ stroke: 'var(--flow-b)' }} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
          <marker id="arrow-sel" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M1.5 1.5 7.5 5 1.5 8.5" fill="none" style={{ stroke: 'var(--accent)' }} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        {shapes.map(({ l, d, start, end, length }) => {
          const gid = `lg-${l.id}`
          // vitesse constante, quelle que soit la longueur du lien
          const dur = Math.min(4, Math.max(0.9, length / 240))
          const sel = selectedLink === l.id
          return (
            <g key={l.id} className={cls('link', { selected: sel })}>
              <path
                className="link-hit"
                d={d}
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  e.stopPropagation()
                  closeMenu()
                  useBoard.setState({ selectedLink: l.id, selection: [] })
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  useBoard.setState({ editingLinkId: l.id })
                }}
                onContextMenu={(e) => showLinkMenu(e, l.id)}
              />
              <defs>
                <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={start.x} y1={start.y} x2={end.x} y2={end.y}>
                  <stop offset="0" style={{ stopColor: 'var(--flow-a)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--flow-b)' }} />
                </linearGradient>
              </defs>
              <path className="link-glow" d={d} style={{ stroke: `url(#${gid})` }} />
              <path className="link-line" d={d} style={{ stroke: `url(#${gid})` }} markerEnd={`url(#${sel ? 'arrow-sel' : 'arrow'})`} />
              <g className="link-comet" style={{ ['--dur' as string]: `${dur}s` }}>
                <path className="comet-trail" d={d} pathLength={100} />
                <path className="comet-halo" d={d} pathLength={100} />
                <path className="comet-core" d={d} pathLength={100} />
              </g>
              <circle className="link-port" cx={start.x} cy={start.y} r={3.2} />
            </g>
          )
        })}
        {draftPath && <path className="link-line draft" d={draftPath} markerEnd="url(#arrow-sel)" />}
      </svg>
      {shapes.map(({ l, mid }) =>
        editingLinkId === l.id ? (
          <LabelEditor key={l.id} link={l} x={mid.x} y={mid.y} />
        ) : l.label ? (
          <div
            key={l.id}
            className={cls('link-label', { selected: selectedLink === l.id })}
            style={{ left: mid.x, top: mid.y }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              useBoard.setState({ selectedLink: l.id, selection: [] })
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              useBoard.setState({ editingLinkId: l.id })
            }}
            onContextMenu={(e) => showLinkMenu(e, l.id)}
          >
            {l.label}
          </div>
        ) : null,
      )}
    </>
  )
}
