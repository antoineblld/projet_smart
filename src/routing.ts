// Tracé des liens : courbes en S qui s'écartent pour contourner les autres éléments.

import type { Rect } from './types'
import { rectExitPoint } from './utils'

type Pt = { x: number; y: number }

export interface Route {
  d: string
  mid: Pt
  start: Pt
  end: Pt
  /** longueur approximative de la courbe */
  length: number
}

function cubic(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return { x: a * p0.x + b * c1.x + c * c2.x + d * p3.x, y: a * p0.y + b * c1.y + c * c2.y + d * p3.y }
}

const inside = (r: Rect, p: Pt, m: number) => p.x > r.x - m && p.x < r.x + r.w + m && p.y > r.y - m && p.y < r.y + r.h + m

// Formes essayées : d'abord une vague en S, puis des arcs de plus en plus larges pour contourner
const SHAPES: [number, number][] = [
  [38, -38],
  [-38, 38],
  [80, 80],
  [-80, -80],
  [140, 140],
  [-140, -140],
  [210, 210],
  [-210, -210],
  [290, 290],
  [-290, -290],
]
const SAMPLES = 24

/** Courbe entre deux rectangles, en évitant au mieux les obstacles. */
export function routeLink(a: Rect, b: Rect, obstacles: Rect[]): Route {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const p1 = rectExitPoint(a, cb.x, cb.y, 8)
  const p2 = rectExitPoint(b, ca.x, ca.y, 12)
  return curveBetween(p1, p2, obstacles)
}

export function curveBetween(p1: Pt, p2: Pt, obstacles: Rect[] = []): Route {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  // Départ et arrivée en douceur : tangentes horizontales ou verticales selon l'orientation
  const k = Math.min(len * 0.42, 200)
  const t = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx || 1) * k, y: 0 } : { x: 0, y: Math.sign(dy || 1) * k }
  // Lien très court : un simple arc
  const shapes: [number, number][] = len < 60 ? [[12, 12]] : SHAPES
  let best: { score: number; c1: Pt; c2: Pt } | null = null
  for (const [o1, o2] of shapes) {
    const s = Math.min(1, len / 300)
    const c1 = { x: p1.x + t.x + nx * o1 * s, y: p1.y + t.y + ny * o1 * s }
    const c2 = { x: p2.x - t.x + nx * o2 * s, y: p2.y - t.y + ny * o2 * s }
    let hits = 0
    if (obstacles.length)
      // on ignore le tout début et la toute fin : près des extrémités, frôler un voisin est inévitable
      for (let i = 3; i < SAMPLES - 2; i++) {
        const p = cubic(p1, c1, c2, p2, i / SAMPLES)
        for (const r of obstacles)
          if (inside(r, p, 8)) {
            hits++
            break
          }
      }
    const score = hits * 1000 + Math.abs(o1) + Math.abs(o2)
    if (!best || score < best.score) best = { score, c1, c2 }
    if (hits === 0) break
  }
  const { c1, c2 } = best!
  const r = (n: number) => Math.round(n * 10) / 10
  return {
    d: `M${r(p1.x)} ${r(p1.y)}C${r(c1.x)} ${r(c1.y)} ${r(c2.x)} ${r(c2.y)} ${r(p2.x)} ${r(p2.y)}`,
    mid: cubic(p1, c1, c2, p2, 0.5),
    start: p1,
    end: p2,
    length: (Math.hypot(c1.x - p1.x, c1.y - p1.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(p2.x - c2.x, p2.y - c2.y) + len) / 2,
  }
}
