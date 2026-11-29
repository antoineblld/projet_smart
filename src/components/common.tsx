import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useBlobUrl } from '../blobs'
import { renameNode, useBoard } from '../store'
import type { BoardNode, Label } from '../types'

export function cls(...parts: (string | false | null | undefined | Record<string, boolean>)[]) {
  const out: string[] = []
  for (const p of parts) {
    if (!p) continue
    if (typeof p === 'string') out.push(p)
    else for (const k in p) if (p[k]) out.push(k)
  }
  return out.join(' ')
}

export const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

// ---------- Filtre par étiquette ----------

export const FilterContext = createContext<{ tag: string | null; matches: Set<string> }>({ tag: null, matches: new Set() })

export function useDimmed(id: string) {
  const f = useContext(FilterContext)
  return !!f.tag && !f.matches.has(id)
}

export function useFilterTag() {
  return useContext(FilterContext).tag
}

// ---------- Mesure des éléments à taille automatique ----------

export function useMeasure(id: string, ref: RefObject<HTMLElement>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const w = el.offsetWidth
      const h = el.offsetHeight
      const cur = useBoard.getState().sizes[id]
      if (!cur || cur.w !== w || cur.h !== h) useBoard.setState((s) => ({ sizes: { ...s.sizes, [id]: { w, h } } }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [id, ref])
}

// ---------- Étiquettes ----------

export function useLabels(ids?: string[]): Label[] {
  const labels = useBoard((s) => s.labels)
  if (!ids?.length) return []
  return ids.map((t) => labels.find((l) => l.id === t)).filter(Boolean) as Label[]
}

export function TagDots({ tags }: { tags?: string[] }) {
  const list = useLabels(tags)
  if (!list.length) return null
  return (
    <span className="tag-dots">
      {list.slice(0, 6).map((l) => (
        <span key={l.id} className="tag-dot" style={{ background: l.color }} title={l.name} />
      ))}
    </span>
  )
}

export function Chip({ label, onClick, active }: { label: Label; onClick?: () => void; active?: boolean }) {
  return (
    <span
      className={cls('chip', { clickable: !!onClick, active: !!active })}
      style={{ ['--c' as string]: label.color }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      {label.name}
    </span>
  )
}

// ---------- Champs ----------

/** Champ de renommage : sélectionne le nom sans l'extension, comme le Finder. */
export function RenameInput({ node, className, placeholder }: { node: BoardNode; className?: string; placeholder?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(node.name)
  const done = useRef(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    const dot = node.kind === 'file' ? node.name.lastIndexOf('.') : -1
    el.setSelectionRange(0, dot > 0 ? dot : node.name.length)
  }, [node.kind, node.name])

  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save) renameNode(node.id, value)
    useBoard.setState({ editingId: null })
  }

  return (
    <input
      ref={ref}
      className={cls('rename', className)}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)}
      onPointerDown={stop}
      onDoubleClick={stop}
    />
  )
}

/** Petit champ qui valide avec Entrée et annule avec Échap. */
export function InlineInput({
  value,
  onDone,
  className,
  placeholder,
  multiline,
}: {
  value: string
  onDone: (v: string | null) => void
  className?: string
  placeholder?: string
  multiline?: boolean
}) {
  const [v, setV] = useState(value)
  const done = useRef(false)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  useLayoutEffect(() => {
    if (multiline && ref.current) {
      ref.current.style.height = '0px'
      ref.current.style.height = ref.current.scrollHeight + 'px'
    }
  }, [v, multiline])
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    onDone(save ? v : null)
  }
  const props = {
    ref,
    className: cls('inline-input', className),
    value: v,
    placeholder,
    spellCheck: false,
    onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => setV(e.target.value),
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        finish(true)
      }
      if (e.key === 'Escape') finish(false)
    },
    onBlur: () => finish(true),
    onPointerDown: stop,
    onDoubleClick: stop,
  }
  return multiline ? <textarea rows={1} {...props} /> : <input {...props} />
}

export function Thumb({ blobId, w, h, className }: { blobId: string; w: number; h: number; className?: string }) {
  const url = useBlobUrl(blobId)
  return (
    <div className={cls('thumb', className)} style={{ width: w, height: h }}>
      {url && <img src={url} alt="" draggable={false} />}
    </div>
  )
}

/**
 * Déroule / replie son contenu en douceur (hauteur + fondu), à l'ouverture comme à la fermeture.
 * Le contenu reste affiché pendant l'animation de fermeture, puis est retiré.
 */
export function Collapse({ open, children, className }: { open: boolean; children: React.ReactNode; className?: string }) {
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(open)
  useEffect(() => {
    if (open) {
      setMounted(true)
      // deux images plus tard : l'état replié a eu le temps d'être affiché, la transition peut jouer
      let r2 = 0
      const r1 = requestAnimationFrame(() => (r2 = requestAnimationFrame(() => setShown(true))))
      return () => {
        cancelAnimationFrame(r1)
        cancelAnimationFrame(r2)
      }
    }
    setShown(false)
    const t = window.setTimeout(() => setMounted(false), 380)
    return () => window.clearTimeout(t)
  }, [open])
  if (!mounted) return null
  return (
    <div className={cls('collapse', { open: shown }, className)}>
      <div className="collapse-inner">{children}</div>
    </div>
  )
}
