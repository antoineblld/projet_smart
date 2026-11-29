import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { collectDropped, importItems } from '../importer'
import { fakeMouse, hitTest, longPress, showCanvasMenu, trackPointer } from '../interactions'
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
function scrollableUnder(target: EventTarget | null, dx: number, dy: number) {
  let el = target as HTMLElement | null
  // remonte jusqu'à une zone qui peut défiler dans ce sens (contenu d'un dossier, document…)
  while (el && !el.classList?.contains('canvas')) {
    if (el.matches?.('.panel-scroll, .doc-scroll, .sheet-wrap')) {
      if (Math.abs(dx) > Math.abs(dy)) {
        if (el.scrollWidth > el.clientWidth && (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1)) return true
      } else if (el.scrollHeight > el.clientHeight && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true
    }
    el = el.parentElement
  }
  return false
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
  const selectMode = useBoard((s) => s.selectMode)
  const filter = useMemo(() => ({ tag, matches: computeMatches(nodes, tag) }), [nodes, tag])
  const [panning, setPanning] = useState(false)
  const [fileOver, setFileOver] = useState(false)

  // Molette / trackpad : défilement = déplacement, pincement ou ⌘ + molette = zoom
  useEffect(() => {
    const el = ref.current!
    const onWheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey
      if (!zooming && scrollableUnder(e.target, e.deltaX, e.deltaY)) return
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

  // Sélection rectangulaire (Maj + glisser, clic droit glissé, ou mode sélection)
  const suppressMenu = useRef(false)
  const marqueeSelect = (e: React.PointerEvent, right: boolean) => {
    const x0 = e.clientX
    const y0 = e.clientY
    const before = useBoard.getState().selection
    trackPointer(e, {
      threshold: 5,
      onStart() {
        if (right) {
          suppressMenu.current = true
          closeMenu()
        }
      },
      onMove(ev) {
        useBoard.setState({ marquee: { x0, y0, x1: ev.clientX, y1: ev.clientY } })
      },
      onEnd(ev, started) {
        useBoard.setState({ marquee: null })
        if (!started) {
          if (!right) useBoard.setState({ selection: [], selectedLink: null })
          return
        }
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
        if (right) window.setTimeout(() => (suppressMenu.current = false), 400)
      },
    })
  }

  // Deux doigts : pincer pour zoomer, glisser pour se déplacer
  const touches = useRef(new Map<number, { x: number; y: number }>()).current
  const pinching = useRef(false)
  const startPinch = () => {
    pinching.current = true
    setPanning(false)
    const pts = () => [...touches.values()]
    const [a, b] = pts()
    const d0 = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y))
    const c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const vp0 = useBoard.getState().viewport
    const move = (ev: PointerEvent) => {
      if (!touches.has(ev.pointerId)) return
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
      const [p, q] = pts()
      if (!q) return
      const d = Math.hypot(p.x - q.x, p.y - q.y)
      const c = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
      const z = zoomAround(vp0, (vp0.zoom * d) / d0, c0.x, c0.y)
      useBoard.setState({ viewport: { ...z, x: z.x + c.x - c0.x, y: z.y + c.y - c0.y } })
    }
    const up = (ev: PointerEvent) => {
      touches.delete(ev.pointerId)
      if (touches.size >= 2) return
      pinching.current = false
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return
    const st = useBoard.getState()
    if (e.button !== 2) closeMenu()
    if (st.editingId || st.editingLinkId) (document.activeElement as HTMLElement | null)?.blur()
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const clear = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return
        if (!pinching.current) touches.delete(e.pointerId)
        window.removeEventListener('pointerup', clear)
        window.removeEventListener('pointercancel', clear)
      }
      window.addEventListener('pointerup', clear)
      window.addEventListener('pointercancel', clear)
      if (touches.size === 2) return startPinch()
      if (touches.size > 2) return
    }
    if (e.button === 2 || (e.button === 0 && (e.shiftKey || st.selectMode))) return marqueeSelect(e, e.button === 2)
    // Glisser le fond : déplacer le tableau (appui long au doigt : menu)
    const lp = longPress(e, (x, y) => showCanvasMenu(fakeMouse(x, y)))
    const start = st.viewport
    trackPointer(e, {
      onStart() {
        lp.cancel()
        if (!pinching.current) setPanning(true)
      },
      onMove(_ev, dx, dy) {
        if (pinching.current) return
        useBoard.setState({ viewport: { ...start, x: start.x + dx, y: start.y + dy } })
      },
      onEnd(_ev, started) {
        lp.cancel()
        setPanning(false)
        if (!started && !lp.fired()) useBoard.setState({ selection: [], selectedLink: null })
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
        className={cls('canvas', { panning, 'file-over': fileOver, 'select-mode': selectMode })}
        style={dotsStyle(viewport.x, viewport.y, viewport.zoom)}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          if (!useBoard.getState().account) return
          const w = screenToWorld(useBoard.getState().viewport, e.clientX, e.clientY)
          sendCursor(Math.round(w.x), Math.round(w.y))
        }}
        onPointerLeave={() => useBoard.getState().account && sendCursor(null, null)}
        onContextMenu={(e) => {
          if (suppressMenu.current) {
            e.preventDefault()
            suppressMenu.current = false
            return
          }
          showCanvasMenu(e)
        }}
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
            <div className="empty-sub only-pointer">Clic droit pour ajouter un Kanban, une liste, une zone…</div>
            <div className="empty-sub only-touch">Appui long sur le fond pour ajouter un Kanban, une liste, une zone…</div>
          </div>
        )}
      </div>
    </FilterContext.Provider>
  )
}
