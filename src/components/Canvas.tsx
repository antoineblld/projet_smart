import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { collectDropped, importItems } from '../importer'
import { hitTest, showCanvasMenu, trackPointer } from '../interactions'
import { closeMenu, useBoard } from '../store'
import type { BoardNode } from '../types'
import { ICON_H, ICON_W, bodyRect, rectsIntersect, screenToWorld, zoomAround } from '../utils'
import { sendCursor } from '../cloud'
import { Cursors } from './CloudUI'
import { LinksLayer } from './LinksLayer'
import { NodeView } from './NodeView'
import { FilterContext, cls } from './common'

const DOT_GAP = 22

function dotsStyle(x: number, y: number, zoom: number): React.CSSProperties {
  let gap = DOT_GAP * zoom
  while (gap < 11) gap *= 2
  return {
    backgroundSize: `${gap}px ${gap}px`,
    backgroundPosition: `${x - gap / 2}px ${y - gap / 2}px`,
  }
}

/** Le panneau sous le pointeur peut-il défiler dans ce sens ? */
function scrollableUnder(target: EventTarget | null, dy: number) {
  const el = (target as HTMLElement | null)?.closest?.('.panel-scroll') as HTMLElement | null
  if (!el) return false
  if (el.scrollHeight <= el.clientHeight) return false
  return dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1
}

/** Éléments qui portent l'étiquette (avec les dossiers qui les contiennent). */
function computeMatches(nodes: Record<string, BoardNode>, tag: string | null) {
  const set = new Set<string>()
  if (!tag) return set
  for (const id in nodes) {
    const n = nodes[id]
    const hit =
      n.tags?.includes(tag) ||
      (n.kind === 'kanban' && n.columns.some((c) => c.cards.some((k) => k.labels.includes(tag)))) ||
      n.kind === 'calendar' ||
      n.kind === 'frame' ||
      n.kind === 'text'
    if (!hit) continue
    let cur: BoardNode | undefined = n
    while (cur && !set.has(cur.id)) {
      set.add(cur.id)
      cur = cur.parentId ? nodes[cur.parentId] : undefined
    }
  }
  return set
}

export function Canvas() {
  const ref = useRef<HTMLDivElement>(null)
  const viewport = useBoard((s) => s.viewport)
  const rootIds = useBoard(useShallow((s) => Object.keys(s.data.nodes).filter((id) => s.data.nodes[id].parentId === null)))
  const marquee = useBoard((s) => s.marquee)
  const nodes = useBoard((s) => s.data.nodes)
  const tag = useBoard((s) => s.tagFilter)
  const filter = useMemo(() => ({ tag, matches: computeMatches(nodes, tag) }), [nodes, tag])
  const [panning, setPanning] = useState(false)
  const [fileOver, setFileOver] = useState(false)

  // Molette / trackpad : défilement = déplacement, pincement ou ⌘ + molette = zoom
  useEffect(() => {
    const el = ref.current!
    const onWheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey
      if (!zooming && scrollableUnder(e.target, e.deltaY)) return
      e.preventDefault()
      closeMenu()
      const k = e.deltaMode === 1 ? 16 : 1
      const vp = useBoard.getState().viewport
      if (zooming) {
        const d = Math.max(-60, Math.min(60, e.deltaY * k))
        useBoard.setState({ viewport: zoomAround(vp, vp.zoom * Math.exp(-d * 0.0075), e.clientX, e.clientY) })
      } else {
        useBoard.setState({ viewport: { ...vp, x: vp.x - e.deltaX * k, y: vp.y - e.deltaY * k } })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    closeMenu()
    const st = useBoard.getState()
    if (st.editingId || st.editingLinkId) (document.activeElement as HTMLElement | null)?.blur()
    // Maj + glisser : sélection rectangulaire
    if (e.button === 0 && e.shiftKey) {
      const x0 = e.clientX
      const y0 = e.clientY
      const before = st.selection
      trackPointer(e, {
        onMove(ev) {
          useBoard.setState({ marquee: { x0, y0, x1: ev.clientX, y1: ev.clientY } })
        },
        onEnd(ev, started) {
          useBoard.setState({ marquee: null })
          if (!started) return
          const s = useBoard.getState()
          const a = screenToWorld(s.viewport, Math.min(x0, ev.clientX), Math.min(y0, ev.clientY))
          const b = screenToWorld(s.viewport, Math.max(x0, ev.clientX), Math.max(y0, ev.clientY))
          const box = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
          const hits = Object.values(s.data.nodes)
            .filter((n) => {
              if (n.parentId !== null) return false
              const r = bodyRect(n, s.sizes)
              // une zone n'est sélectionnée que si elle est entièrement dans le cadre
              if (n.kind === 'frame') return r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h
              return rectsIntersect(box, r)
            })
            .map((n) => n.id)
          useBoard.setState({ selection: Array.from(new Set([...before, ...hits])), selectedLink: null })
        },
      })
      return
    }
    // Glisser le fond : déplacer le tableau
    const start = st.viewport
    trackPointer(e, {
      onStart() {
        setPanning(true)
      },
      onMove(_ev, dx, dy) {
        useBoard.setState({ viewport: { ...start, x: start.x + dx, y: start.y + dy } })
      },
      onEnd(_ev, started) {
        setPanning(false)
        if (!started) useBoard.setState({ selection: [], selectedLink: null })
      },
    })
  }

  // ---------- Fichiers glissés depuis le Finder ----------
  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

  const onDragOver = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!fileOver) setFileOver(true)
    const hit = hitTest(e.clientX, e.clientY, [])
    const dropTarget = hit && hit !== 'canvas' ? hit.folder : null
    if (useBoard.getState().dropTarget !== dropTarget) useBoard.setState({ dropTarget })
  }

  const onDragLeave = (e: React.DragEvent) => {
    if (e.relatedTarget && ref.current?.contains(e.relatedTarget as Node)) return
    setFileOver(false)
    useBoard.setState({ dropTarget: null })
  }

  const onDrop = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    setFileOver(false)
    const hit = hitTest(e.clientX, e.clientY, [])
    useBoard.setState({ dropTarget: null })
    if (!hit) return
    const parentId = hit === 'canvas' ? null : hit.folder
    const w = screenToWorld(useBoard.getState().viewport, e.clientX, e.clientY)
    collectDropped(e.dataTransfer).then((items) =>
      importItems(items, { parentId, at: { x: w.x - ICON_W / 2, y: w.y - ICON_H / 2 } }),
    )
  }

  return (
    <FilterContext.Provider value={filter}>
      <div
        ref={ref}
        className={cls('canvas', { panning, 'file-over': fileOver })}
        style={dotsStyle(viewport.x, viewport.y, viewport.zoom)}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          if (!useBoard.getState().account) return
          const w = screenToWorld(useBoard.getState().viewport, e.clientX, e.clientY)
          sendCursor(Math.round(w.x), Math.round(w.y))
        }}
        onPointerLeave={() => useBoard.getState().account && sendCursor(null, null)}
        onContextMenu={showCanvasMenu}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="world" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}>
          <LinksLayer />
          {rootIds.map((id) => (
            <NodeView key={id} id={id} />
          ))}
        </div>
        <Cursors />
        {marquee && (
          <div
            className="marquee"
            style={{
              left: Math.min(marquee.x0, marquee.x1),
              top: Math.min(marquee.y0, marquee.y1),
              width: Math.abs(marquee.x1 - marquee.x0),
              height: Math.abs(marquee.y1 - marquee.y0),
            }}
          />
        )}
        {rootIds.length === 0 && (
          <div className="empty-hint">
            <div className="empty-title">Ce tableau est vide</div>
            <div>Glissez des fichiers ou des dossiers ici, ou utilisez la barre ci-dessous.</div>
            <div className="empty-sub">Clic droit pour ajouter un Kanban, une liste, une zone…</div>
          </div>
        )}
      </div>
    </FilterContext.Provider>
  )
}
