// Arborescence des tableaux pour le menu latéral :
// un tableau « contient » les tableaux dont il porte une tuile (raccourci).

import type { BoardMeta } from './types'
import { compareText } from './utils'

export interface TreeRow {
  id: string
  /** tableaux au-dessus, du plus haut jusqu'au parent direct */
  path: string[]
  /** chemin complet, unique : « parent/…/id » */
  key: string
  /** place principale du tableau : c'est elle qui déroule son contenu */
  primary: boolean
  /** tableaux contenus (vide pour une place secondaire) */
  kids: string[]
}

export interface BoardTree {
  /** toutes les lignes, dans l'ordre d'affichage, tout déplié */
  rows: TreeRow[]
  byKey: Map<string, TreeRow>
  /** tableaux qui contiennent chaque tableau */
  parents: Map<string, string[]>
  /** tableaux contenus par chaque tableau (sans les tuiles « retour » qui feraient une boucle) */
  kids: Map<string, string[]>
  /** place principale de chaque tableau */
  primaryKey: Map<string, string>
  /** au moins un tableau en contient un autre */
  nested: boolean
}

export function buildBoardTree(
  boards: BoardMeta[],
  linksOf: (b: BoardMeta) => Record<string, number>,
  titleOf: (b: BoardMeta) => string,
): BoardTree {
  const byId = new Map(boards.map((b) => [b.id, b]))

  // Liens en boucle (Projet X porte une tuile « retour » vers Travail, qui le contient) :
  // les tuiles sont prises dans l'ordre où elles ont été posées, et celle qui fermerait
  // une boucle est ignorée. L'arbre garde ainsi le sens dans lequel on l'a construit.
  const edges: { from: string; to: string; at: number }[] = []
  for (const b of boards)
    for (const [to, at] of Object.entries(linksOf(b))) if (to !== b.id && byId.has(to)) edges.push({ from: b.id, to, at })
  edges.sort((a, b) => a.at - b.at)
  const out = new Map<string, string[]>()
  const reaches = (from: string, target: string) => {
    const seen = new Set<string>()
    const stack = [from]
    while (stack.length) {
      const id = stack.pop()!
      if (id === target) return true
      if (seen.has(id)) continue
      seen.add(id)
      stack.push(...(out.get(id) ?? []))
    }
    return false
  }
  for (const e of edges) {
    if (reaches(e.to, e.from)) continue
    out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  }
  const kids = new Map<string, string[]>()
  for (const [id, list] of out) kids.set(id, list.sort((x, y) => compareText(titleOf(byId.get(x)!), titleOf(byId.get(y)!))))

  const parents = new Map<string, string[]>()
  for (const b of boards) for (const c of kids.get(b.id) ?? []) parents.set(c, [...(parents.get(c) ?? []), b.id])
  // En haut : les tableaux rangés nulle part (sans boucle, chaque tableau descend de l'un d'eux)
  const roots = boards.filter((b) => !parents.has(b.id)).map((b) => b.id)

  // Rangé à plusieurs endroits : le contenu ne se déroule qu'à la place la plus haute
  // (sinon une arborescence en losange ou en boucle grossirait sans fin)
  const primaryKey = new Map<string, string>()
  let level = roots.map((id) => ({ id, key: id }))
  for (const r of level) primaryKey.set(r.id, r.key)
  while (level.length) {
    const next: { id: string; key: string }[] = []
    for (const { id, key } of level)
      for (const c of kids.get(id) ?? []) {
        if (primaryKey.has(c)) continue
        const k = `${key}/${c}`
        primaryKey.set(c, k)
        next.push({ id: c, key: k })
      }
    level = next
  }

  const rows: TreeRow[] = []
  const walk = (id: string, path: string[]) => {
    const key = [...path, id].join('/')
    const primary = primaryKey.get(id) === key
    const row: TreeRow = { id, path, key, primary, kids: primary ? (kids.get(id) ?? []) : [] }
    rows.push(row)
    for (const c of row.kids) walk(c, [...path, id])
  }
  for (const r of roots) walk(r, [])

  return {
    rows,
    byKey: new Map(rows.map((r) => [r.key, r])),
    parents,
    kids,
    primaryKey,
    nested: rows.some((r) => r.kids.length > 0),
  }
}

/** Tous les tableaux rangés sous `id`, à n'importe quelle profondeur */
export function treeDescendants(tree: BoardTree, id: string): Set<string> {
  const out = new Set<string>()
  const stack = [...(tree.kids.get(id) ?? [])]
  while (stack.length) {
    const k = stack.pop()!
    if (out.has(k)) continue
    out.add(k)
    stack.push(...(tree.kids.get(k) ?? []))
  }
  return out
}
