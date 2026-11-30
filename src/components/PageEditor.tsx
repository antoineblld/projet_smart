// Éditeur des documents façon Notion (chargé seulement quand on ouvre un document).
// Blocs : texte, titres, listes, tâches, liste dépliante, citation, encadré, code, séparateur.
// « / » ouvre le menu des blocs ; la poignée ⋮⋮ à gauche d'un bloc le déplace (glisser) ou ouvre ses actions.

import { Extension, Node as TipNode, mergeAttributes, type Editor } from '@tiptap/core'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { flushBoard } from '../boards'
import { DEFAULT_PAGE_ICON, PAGE_ICONS, downloadPage, pageToMarkdown } from '../pages'
import { begin, confirmDialog, deleteNodes, end, openMenu, patch, showToast, updateNodes, useBoard } from '../store'
import type { PageBlock, PageNode } from '../types'
import { normalize, normalizeUrl, timeAgo } from '../utils'
import { IconClose, IconMore, IconPlus } from './Icons'
import { cls } from './common'

// ---------- Blocs en plus de ceux de base ----------

/** Encadré : un bloc coloré avec un emoji, comme les « callouts » de Notion */
const Callout = TipNode.create({
  name: 'callout',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  addAttributes() {
    return {
      emoji: {
        default: '💡',
        parseHTML: (el) => el.getAttribute('data-emoji') || '💡',
        renderHTML: (attrs) => ({ 'data-emoji': attrs.emoji }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-callout]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-callout': '', class: 'pg-callout' }), ['div', { class: 'pg-callout-body' }, 0]]
  },
})

/** Position du bloc (de premier niveau) qui contient le curseur */
function currentBlockPos(editor: Editor): number | null {
  const sel = editor.state.selection
  if (sel instanceof NodeSelection && sel.$from.depth === 0) return sel.from
  return sel.$from.depth >= 1 ? sel.$from.before(1) : null
}

function moveBlockAt(editor: Editor, pos: number, dir: -1 | 1) {
  const { state, view } = editor
  const index = state.doc.resolve(pos).index(0)
  const node = state.doc.child(index)
  const target = index + dir
  if (target < 0 || target >= state.doc.childCount) return true
  const other = state.doc.child(target)
  const sel = state.selection
  const tr = state.tr.delete(pos, pos + node.nodeSize)
  const at = dir < 0 ? pos - other.nodeSize : pos + other.nodeSize
  tr.insert(at, node)
  if (sel instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, at))
  else if (sel.from >= pos && sel.to <= pos + node.nodeSize) tr.setSelection(TextSelection.create(tr.doc, at + sel.from - pos, at + sel.to - pos))
  view.dispatch(tr.scrollIntoView())
  return true
}

function duplicateBlockAt(editor: Editor, pos: number | null) {
  if (pos === null) return false
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return false
  const at = pos + node.nodeSize
  const tr = editor.state.tr.insert(at, node)
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)))
  editor.view.dispatch(tr.scrollIntoView())
  editor.commands.focus()
  return true
}

function deleteBlockAt(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return
  const tr = editor.state.tr.delete(pos, pos + node.nodeSize)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))))
  editor.view.dispatch(tr)
  editor.commands.focus()
}

/** ⌘⇧↑ / ⌘⇧↓ : déplacer le bloc ; ⌘D : le dupliquer (comme dans Notion) */
const BlockKeys = Extension.create({
  name: 'blockKeys',
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-ArrowUp': () => {
        const pos = currentBlockPos(this.editor)
        return pos === null ? false : moveBlockAt(this.editor, pos, -1)
      },
      'Mod-Shift-ArrowDown': () => {
        const pos = currentBlockPos(this.editor)
        return pos === null ? false : moveBlockAt(this.editor, pos, 1)
      },
      'Mod-d': () => duplicateBlockAt(this.editor, currentBlockPos(this.editor)),
    }
  },
})

const CHEVRON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>'

const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https' },
    codeBlock: { HTMLAttributes: { class: 'pg-code', spellcheck: 'false' } },
    dropcursor: { class: 'pg-dropcursor', color: false, width: 3 },
  }),
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node, checked) => `${checked ? 'Décocher' : 'Cocher'} « ${node.textContent || 'tâche'} »` },
  }),
  Highlight,
  Details.configure({
    persist: true,
    HTMLAttributes: { class: 'pg-details' },
    renderToggleButton: ({ element, isOpen }) => {
      element.className = 'pg-details-toggle'
      element.innerHTML = CHEVRON
      element.setAttribute('aria-label', isOpen ? 'Replier' : 'Déplier')
    },
  }),
  DetailsSummary,
  DetailsContent,
  Callout,
  BlockKeys,
  Placeholder.configure({
    includeChildren: true,
    placeholder: ({ node }) => {
      if (node.type.name === 'heading') return `Titre ${node.attrs.level}`
      if (node.type.name === 'detailsSummary') return 'Titre de la liste dépliante'
      return 'Écrivez, ou tapez « / » pour choisir un bloc…'
    },
  }),
]

// ---------- Menu des blocs (« / ») ----------

interface BlockCmd {
  id: string
  label: string
  hint?: string
  icon: string
  keywords: string
  /** applique le bloc à la sélection (la ligne courante, ou tout un bloc pour « Transformer en ») */
  run: (e: Editor) => void
  /** insère quelque chose plutôt que transformer (pas proposé dans « Transformer en ») */
  insert?: boolean
}

/** Une liste dépliante toute neuve est ouverte : on écrit dedans tout de suite (comme dans Notion) */
const openDetails = ({ tr }: { tr: import('@tiptap/pm/state').Transaction }) => {
  const $from = tr.selection.$from
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d)
    if (n.type.name === 'details') {
      tr.setNodeMarkup($from.before(d), undefined, { ...n.attrs, open: true })
      return true
    }
  }
  return true
}

const today = () => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())

const BLOCKS: BlockCmd[] = [
  { id: 'p', label: 'Texte', icon: 'Aa', keywords: 'texte paragraphe normal text', run: (e) => e.chain().focus().clearNodes().setParagraph().run() },
  { id: 'h1', label: 'Titre 1', hint: '#', icon: 'H1', keywords: 'titre grand heading h1', run: (e) => e.chain().focus().clearNodes().setHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Titre 2', hint: '##', icon: 'H2', keywords: 'titre moyen sous heading h2', run: (e) => e.chain().focus().clearNodes().setHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Titre 3', hint: '###', icon: 'H3', keywords: 'titre petit heading h3', run: (e) => e.chain().focus().clearNodes().setHeading({ level: 3 }).run() },
  { id: 'ul', label: 'Liste à puces', hint: '-', icon: '•', keywords: 'liste puces bullet', run: (e) => e.chain().focus().clearNodes().toggleBulletList().run() },
  { id: 'ol', label: 'Liste numérotée', hint: '1.', icon: '1.', keywords: 'liste numerotee numeros numbered', run: (e) => e.chain().focus().clearNodes().toggleOrderedList().run() },
  { id: 'todo', label: 'Liste de tâches', hint: '[]', icon: '☑', keywords: 'taches todo cases cocher checkbox a faire', run: (e) => e.chain().focus().clearNodes().toggleTaskList().run() },
  { id: 'toggle', label: 'Liste dépliante', icon: '▸', keywords: 'depliante toggle repliable details cacher', run: (e) => e.chain().focus().clearNodes().setDetails().command(openDetails).run() },
  { id: 'quote', label: 'Citation', hint: '>', icon: '❝', keywords: 'citation quote', run: (e) => e.chain().focus().clearNodes().toggleBlockquote().run() },
  { id: 'callout', label: 'Encadré', icon: '💡', keywords: 'encadre callout info astuce remarque', run: (e) => e.chain().focus().clearNodes().wrapIn('callout').run() },
  { id: 'code', label: 'Code', hint: '```', icon: '</>', keywords: 'code programme', run: (e) => e.chain().focus().clearNodes().setCodeBlock().run() },
  { id: 'hr', label: 'Séparateur', hint: '---', icon: '—', keywords: 'separateur ligne trait divider', insert: true, run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: 'date', label: 'Date du jour', icon: '📅', keywords: 'date aujourd hui jour', insert: true, run: (e) => e.chain().focus().insertContent(today()).run() },
]

function filterBlocks(query: string, list: BlockCmd[]) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  return list.filter((b) => {
    const hay = normalize(`${b.label} ${b.keywords}`)
    return words.every((w) => hay.includes(w))
  })
}

/** « / » tapé en début de ligne ou après une espace : le menu des blocs s'ouvre */
function slashAt(editor: Editor): { from: number; query: string } | null {
  const { selection } = editor.state
  if (!selection.empty || !editor.isFocused) return null
  const $from = selection.$from
  if (!$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') return null
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 40), $from.parentOffset, undefined, '￼')
  const m = before.match(/(?:^|\s)\/([\p{L}\p{N}]*(?: [\p{L}\p{N}]*)?)$/u)
  if (!m) return null
  return { from: $from.pos - m[1].length - 1, query: m[1] }
}

function BlockPicker({
  x,
  y,
  title,
  items,
  index,
  onHover,
  onPick,
}: {
  x: number
  y: number
  title: string
  items: BlockCmd[]
  index: number
  onHover: (i: number) => void
  onPick: (b: BlockCmd) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const below = y + 6
    const top = below + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height - 30) : below
    setPos({ left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), top })
  }, [x, y, items.length])
  useEffect(() => {
    ref.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return createPortal(
    <div
      ref={ref}
      className="pg-picker ui-layer"
      style={{ left: pos?.left ?? x, top: pos?.top ?? y + 6, visibility: pos ? 'visible' : 'hidden' }}
      onMouseDown={(e) => e.preventDefault()}
      role="listbox"
    >
      <div className="pg-picker-head">{title}</div>
      {items.length ? (
        items.map((b, i) => (
          <button key={b.id} className={cls('pg-picker-row', { active: i === index })} onMouseEnter={() => onHover(i)} onClick={() => onPick(b)} role="option" aria-selected={i === index}>
            <span className="pg-picker-icon">{b.icon}</span>
            <span className="pg-picker-label">{b.label}</span>
            {b.hint && <kbd>{b.hint}</kbd>}
          </button>
        ))
      ) : (
        <div className="pg-picker-empty">Aucun bloc ne correspond</div>
      )}
    </div>,
    document.body,
  )
}

// ---------- Barre de mise en forme (sur une sélection) ----------

function FormatBar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const { from, to } = editor.state.selection
  const a = editor.view.coordsAtPos(from)
  const b = editor.view.coordsAtPos(to)
  const cx = a.top === b.top ? (a.left + b.right) / 2 : a.left + 120
  const top = Math.min(a.top, b.top) - 48
  const below = top < 64
  const btn = (key: string, label: string, title: string, active: boolean, run: () => void) => (
    <button key={key} className={cls('pg-fmt-btn', key, { active })} title={title} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {label}
    </button>
  )
  return createPortal(
    <div className="pg-format ui-layer" style={{ left: Math.max(8, Math.min(cx - 130, window.innerWidth - 268)), top: below ? b.bottom + 10 : top }}>
      {btn('b', 'B', 'Gras (⌘ B)', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
      {btn('i', 'I', 'Italique (⌘ I)', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
      {btn('u', 'U', 'Souligné (⌘ U)', editor.isActive('underline'), () => editor.chain().focus().toggleUnderline().run())}
      {btn('s', 'S', 'Barré (⌘ ⇧ S)', editor.isActive('strike'), () => editor.chain().focus().toggleStrike().run())}
      {btn('code', '</>', 'Code (⌘ E)', editor.isActive('code'), () => editor.chain().focus().toggleCode().run())}
      {btn('mark', 'A', 'Surligner (⌘ ⇧ H)', editor.isActive('highlight'), () => editor.chain().focus().toggleHighlight().run())}
      <span className="pg-fmt-sep" />
      {btn('link', 'Lien', 'Lien (⌘ K)', editor.isActive('link'), onLink)}
    </div>,
    document.body,
  )
}

function LinkInput({ x, y, initial, onDone }: { x: number; y: number; initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial)
  return createPortal(
    <div className="pg-format pg-link ui-layer" style={{ left: Math.max(8, Math.min(x, window.innerWidth - 328)), top: y }}>
      <input
        autoFocus
        value={v}
        placeholder="Coller ou taper une adresse web"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') onDone(v)
          if (e.key === 'Escape') onDone(null)
        }}
        onBlur={() => onDone(null)}
      />
      {initial && (
        <button className="pg-fmt-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => onDone('')}>
          Retirer
        </button>
      )}
    </div>,
    document.body,
  )
}

// ---------- Fenêtre du document ----------

export default function PageEditor() {
  const open = useBoard((s) => s.pageOpen)
  const exists = useBoard((s) => (open ? s.data.nodes[open.id]?.kind === 'page' : false))
  useEffect(() => {
    if (open && !exists) {
      useBoard.setState({ pageOpen: null })
      showToast('Ce document a été supprimé')
    }
  }, [open, exists])
  if (!open || !exists) return null
  return <PageSheet key={open.id} id={open.id} focusTitle={!!open.focusTitle} />
}

const isTouch = () => window.matchMedia('(pointer: coarse)').matches

/** Hauteur de la première ligne d'un bloc (pour aligner sa poignée) */
function firstLineCenter(el: HTMLElement) {
  let t: HTMLElement = el
  while (t.firstElementChild && !/^(P|H1|H2|H3|PRE|SUMMARY|HR)$/.test(t.tagName)) t = t.firstElementChild as HTMLElement
  const cs = getComputedStyle(t)
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 24
  return t.getBoundingClientRect().top - el.getBoundingClientRect().top + Math.min(lh, t.getBoundingClientRect().height || lh) / 2
}

type Picker = { mode: 'turn'; pos: number; x: number; y: number }

function PageSheet({ id, focusTitle }: { id: string; focusTitle: boolean }) {
  const node = useBoard((s) => s.data.nodes[id]) as PageNode
  const boardTitle = useBoard((s) => s.data.title)
  const boardIcon = useBoard((s) => s.boards.find((b) => b.id === s.boardId)?.icon ?? '📋')
  const [title, setTitle] = useState(node.name)
  const [closing, setClosing] = useState(false)
  const [iconsOpen, setIconsOpen] = useState(false)
  const [, setTick] = useState(0)
  const [index, setIndex] = useState(0)
  const [turn, setTurn] = useState<Picker | null>(null)
  const [link, setLink] = useState<{ from: number; to: number; x: number; y: number; href: string } | null>(null)
  const [handle, setHandle] = useState<{ pos: number; top: number } | null>(null)
  const [mouseSelecting, setMouseSelecting] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const dismissed = useRef<number | null>(null)
  const keyRef = useRef<(e: KeyboardEvent) => boolean>(() => false)
  const saver = useRef<{ timer?: number; doc?: PageBlock; name?: string; lastLocal: number; lastDoc?: PageBlock; lastName?: string }>({
    lastLocal: 0,
  })

  // ----- Enregistrement : regroupé toutes les 300 ms, une seule étape « Annuler » sur le tableau -----
  const flush = () => {
    const sv = saver.current
    window.clearTimeout(sv.timer)
    sv.timer = undefined
    if (sv.doc === undefined && sv.name === undefined) return
    const { doc, name } = sv
    sv.doc = undefined
    sv.name = undefined
    patch((d) =>
      updateNodes(d, [id], (n) =>
        n.kind !== 'page' ? n : { ...n, ...(doc ? { doc } : {}), ...(name !== undefined ? { name } : {}), editedAt: Date.now() },
      ),
    )
    const saved = useBoard.getState().data.nodes[id]
    if (saved?.kind === 'page') {
      sv.lastDoc = saved.doc
      sv.lastName = saved.name
    }
  }
  const schedule = () => {
    const sv = saver.current
    sv.lastLocal = Date.now()
    window.clearTimeout(sv.timer)
    sv.timer = window.setTimeout(flush, 300)
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  useEffect(() => {
    begin()
    const onHide = () => {
      flushRef.current()
      flushBoard()
    }
    window.addEventListener('pagehide', onHide)
    const onVis = () => document.visibilityState === 'hidden' && onHide()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVis)
      flushRef.current()
      end()
    }
  }, [])

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: node.doc,
    autofocus: !focusTitle && !isTouch() ? 'end' : false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: 'pg-editor', spellcheck: 'true' },
      handleKeyDown: (_view, event) => keyRef.current(event),
      handleClick: (view, pos, event) => {
        // ⌘ + clic sur un lien : l'ouvrir
        if (!(event.metaKey || event.ctrlKey)) return false
        const href = view.state.doc.resolve(pos).marks().find((m) => m.type.name === 'link')?.attrs.href
        if (href) window.open(String(href), '_blank', 'noopener,noreferrer')
        return !!href
      },
    },
    onUpdate: ({ editor: e }) => {
      saver.current.doc = e.getJSON() as PageBlock
      schedule()
    },
  })

  // Redessine les menus à chaque changement (curseur, texte, focus)
  useEffect(() => {
    if (!editor) return
    const tick = () => setTick((t) => t + 1)
    editor.on('transaction', tick)
    editor.on('focus', tick)
    editor.on('blur', tick)
    return () => {
      editor.off('transaction', tick)
      editor.off('focus', tick)
      editor.off('blur', tick)
    }
  }, [editor])

  // Modifié par quelqu'un d'autre (ou ailleurs) pendant qu'on lit : on reprend sa version, sauf si on est en train d'écrire
  const storeDoc = node.doc
  useEffect(() => {
    if (!editor) return
    const sv = saver.current
    if (storeDoc === sv.lastDoc || sv.timer || Date.now() - sv.lastLocal < 1500) return
    if (JSON.stringify(editor.getJSON()) === JSON.stringify(storeDoc)) return
    try {
      const doc = editor.schema.nodeFromJSON(storeDoc)
      const { from, to } = editor.state.selection
      const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content)
      const max = tr.doc.content.size
      tr.setSelection(TextSelection.create(tr.doc, Math.min(from, max), Math.min(to, max)))
      editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
      sv.lastDoc = storeDoc
    } catch (err) {
      console.error(err)
    }
  }, [storeDoc, editor])
  useEffect(() => {
    if (node.name !== saver.current.lastName && document.activeElement !== titleRef.current) setTitle(node.name)
  }, [node.name])

  // Titre : grandit avec le texte ; nouveau document : curseur dans le titre
  useLayoutEffect(() => {
    const fit = () => {
      const t = titleRef.current
      if (!t) return
      t.style.height = '0px'
      t.style.height = `${t.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [title])
  useEffect(() => {
    if (focusTitle) titleRef.current?.focus()
  }, [focusTitle])

  // Sélection à la souris : la barre de mise en forme attend le relâchement
  useEffect(() => {
    if (!mouseSelecting) return
    const up = () => setMouseSelecting(false)
    window.addEventListener('pointerup', up, { once: true })
    return () => window.removeEventListener('pointerup', up)
  }, [mouseSelecting])

  /** Place le curseur dans le texte tout de suite (sans attendre l'image suivante) */
  const focusText = (where: 'start' | 'end') => {
    if (!editor) return
    editor.commands.focus(where)
    editor.view.focus()
  }

  const close = () => {
    if (closing) return
    flush()
    setClosing(true)
    window.setTimeout(() => useBoard.setState({ pageOpen: null }), 200)
  }

  // ----- Menu « / » -----
  const slashRaw = editor ? slashAt(editor) : null
  if (!slashRaw) dismissed.current = null
  const slash = slashRaw && dismissed.current !== slashRaw.from ? slashRaw : null
  const slashItems = slash ? filterBlocks(slash.query, BLOCKS) : []
  // pas de résultat et une espace tapée après : on laisse écrire
  const slashOpen = !!slash && (slashItems.length > 0 || !slash.query.endsWith(' '))
  const turnItems = turn ? BLOCKS.filter((b) => !b.insert) : []
  const pickerItems = slashOpen ? slashItems : turnItems
  const safeIndex = Math.min(index, Math.max(0, pickerItems.length - 1))
  const lastQuery = useRef('')
  if (slash && slash.query !== lastQuery.current) {
    lastQuery.current = slash.query
    if (index !== 0) setIndex(0)
  }

  const applySlash = (b: BlockCmd) => {
    if (!editor || !slash) return
    editor.chain().focus().deleteRange({ from: slash.from, to: editor.state.selection.from }).run()
    b.run(editor)
  }
  const applyTurn = (b: BlockCmd) => {
    if (!editor || !turn) return
    const n = editor.state.doc.nodeAt(turn.pos)
    setTurn(null)
    if (!n) return
    // tout le texte du bloc (du premier au dernier paragraphe, même dans une liste) est sélectionné, puis transformé
    let from = -1
    let to = -1
    if (n.isTextblock) {
      from = turn.pos + 1
      to = from + n.content.size
    } else
      n.descendants((child, p) => {
        if (!child.isTextblock) return true
        const start = turn.pos + 1 + p + 1
        if (from < 0) from = start
        to = start + child.content.size
        return false
      })
    if (from < 0) return
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)))
    b.run(editor)
    // curseur à la fin du bloc transformé (pas de texte resté sélectionné)
    editor.commands.setTextSelection(editor.state.selection.to)
    editor.view.focus()
  }

  const openLink = () => {
    if (!editor) return
    const { from, to } = editor.state.selection
    if (from === to && !editor.isActive('link')) return
    editor.commands.extendMarkRange('link')
    const sel = editor.state.selection
    const a = editor.view.coordsAtPos(sel.from)
    setLink({ from: sel.from, to: sel.to, x: a.left, y: a.bottom + 10, href: String(editor.getAttributes('link').href ?? '') })
  }
  const doneLink = (v: string | null) => {
    const l = link
    setLink(null)
    if (!editor || !l || v === null) return editor?.commands.focus()
    const chain = editor.chain().focus().setTextSelection({ from: l.from, to: l.to }).extendMarkRange('link')
    if (!v.trim()) return chain.unsetLink().run()
    const href = normalizeUrl(v)
    if (!href) return showToast('Adresse web invalide')
    chain.setLink({ href }).setTextSelection(l.to).run()
  }

  keyRef.current = (e: KeyboardEvent) => {
    if (slashOpen && slash) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const n = slashItems.length || 1
        setIndex((safeIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
        return true
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && slashItems[safeIndex]) {
        applySlash(slashItems[safeIndex])
        return true
      }
      if (e.key === 'Escape') {
        dismissed.current = slash.from
        setTick((t) => t + 1)
        return true
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      openLink()
      return true
    }
    return false
  }

  // Échap ferme le document (d'abord le choix d'icône ; pas quand un menu ou une fenêtre est ouvert par-dessus)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const s = useBoard.getState()
      if (s.menu || s.dialog || s.commentsFor) return
      if (iconsOpen) return setIconsOpen(false)
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // « Transformer en… » : navigation au clavier
  useEffect(() => {
    if (!turn) return
    const onKey = (e: KeyboardEvent) => {
      const n = turnItems.length
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setIndex((i) => (Math.min(i, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        applyTurn(turnItems[Math.min(index, n - 1)])
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setTurn(null)
        editor?.commands.focus()
      }
    }
    const onDown = (e: PointerEvent) => !(e.target as HTMLElement).closest('.pg-picker') && setTurn(null)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  })

  // ----- Poignée à gauche des blocs -----
  const blockAtY = (clientY: number) => {
    if (!editor) return null
    let found: { pos: number; dom: HTMLElement } | null = null
    editor.state.doc.forEach((_child, offset) => {
      if (found) return
      const dom = editor.view.nodeDOM(offset)
      if (!(dom instanceof HTMLElement)) return
      const r = dom.getBoundingClientRect()
      if (clientY >= r.top - 4 && clientY <= r.bottom + 4) found = { pos: offset, dom }
    })
    return found as { pos: number; dom: HTMLElement } | null
  }
  const placeHandle = (b: { pos: number; dom: HTMLElement } | null) => {
    const body = bodyRef.current
    if (!b || !body) return setHandle(null)
    const top = b.dom.getBoundingClientRect().top - body.getBoundingClientRect().top + firstLineCenter(b.dom) - 12
    setHandle((h) => (h && h.pos === b.pos && Math.abs(h.top - top) < 1 ? h : { pos: b.pos, top }))
  }
  // Au doigt (pas de survol) : la poignée suit le bloc où est le curseur
  const touch = isTouch()
  const cursorBlock = editor && touch && editor.isFocused ? currentBlockPos(editor) : null
  useLayoutEffect(() => {
    if (!touch || !editor) return
    if (cursorBlock === null) return setHandle(null)
    const dom = editor.view.nodeDOM(cursorBlock)
    if (dom instanceof HTMLElement) placeHandle({ pos: cursorBlock, dom })
  })

  const addBelow = (pos: number) => {
    if (!editor) return
    const n = editor.state.doc.nodeAt(pos)
    if (!n) return
    if (n.type.name === 'paragraph' && n.content.size === 0) {
      editor.chain().focus().setTextSelection(pos + 1).insertContent('/').run()
      return
    }
    const at = pos + n.nodeSize
    editor.chain().focus().insertContentAt(at, { type: 'paragraph' }).setTextSelection(at + 1).insertContent('/').run()
  }

  const blockMenu = (e: React.MouseEvent, pos: number) => {
    if (!editor) return
    const n = editor.state.doc.nodeAt(pos)
    if (!n) return
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
    const x = e.clientX
    const y = e.clientY
    openMenu(x + 6, y, [
      ...(n.type.name !== 'horizontalRule'
        ? [{ label: 'Transformer en…', action: () => (setIndex(0), setTurn({ mode: 'turn', pos, x: x + 6, y })) }]
        : []),
      { label: 'Monter', shortcut: '⌘⇧↑', action: () => (moveBlockAt(editor, pos, -1), editor.view.focus()) },
      { label: 'Descendre', shortcut: '⌘⇧↓', action: () => (moveBlockAt(editor, pos, 1), editor.view.focus()) },
      { label: 'Dupliquer', shortcut: '⌘D', action: () => duplicateBlockAt(editor, pos) },
      'sep',
      { label: 'Supprimer', shortcut: '⌫', danger: true, action: () => deleteBlockAt(editor, pos) },
    ])
  }

  const onGripDragStart = (e: React.DragEvent, pos: number) => {
    if (!editor) return
    const view = editor.view
    const sel = NodeSelection.create(view.state.doc, pos)
    view.dispatch(view.state.tr.setSelection(sel))
    const slice = sel.content()
    const { dom, text } = view.serializeForClipboard(slice)
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/html', dom.innerHTML)
    e.dataTransfer.setData('text/plain', text)
    e.dataTransfer.effectAllowed = 'copyMove'
    const blockDom = view.nodeDOM(pos)
    if (blockDom instanceof HTMLElement) e.dataTransfer.setDragImage(blockDom, 0, 0)
    // ProseMirror s'occupe du dépôt (et efface le bloc à son ancienne place)
    view.dragging = { slice, move: true, node: sel } as unknown as typeof view.dragging
  }

  // ----- Menu « ⋯ » du document -----
  const moreMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    openMenu(r.right - 220, r.bottom + 6, [
      { label: 'Télécharger (Markdown)', action: () => (flush(), downloadPage(useBoard.getState().data.nodes[id] as PageNode)) },
      {
        label: 'Copier le texte',
        action: () => {
          flush()
          navigator.clipboard
            ?.writeText(pageToMarkdown(useBoard.getState().data.nodes[id] as PageNode))
            .then(() => showToast('Texte copié'))
            .catch(() => showToast('Copie impossible'))
        },
      },
      { label: node.comments?.length ? `Commentaires (${node.comments.length})…` : 'Commenter…', action: () => useBoard.setState({ commentsFor: id }) },
      'sep',
      {
        label: 'Supprimer le document',
        danger: true,
        action: () =>
          confirmDialog(`Supprimer « ${title.trim() || 'Sans titre'} » ?`, 'Le document et tout son contenu seront supprimés.', 'Supprimer', () => {
            flush()
            useBoard.setState({ pageOpen: null })
            deleteNodes([id])
          }),
      },
    ])
  }

  const icon = node.icon ?? DEFAULT_PAGE_ICON
  const sel = editor?.state.selection
  const showFormat =
    !!editor &&
    !!sel &&
    !sel.empty &&
    !(sel instanceof NodeSelection) &&
    editor.isFocused &&
    !mouseSelecting &&
    !slashOpen &&
    !link &&
    !editor.isActive('codeBlock')
  const slashCoords = slashOpen && editor && slash ? editor.view.coordsAtPos(slash.from) : null

  return (
    <div className={cls('pg-backdrop ui-layer', { closing })} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className={cls('pg-sheet', { closing })}
        role="dialog"
        aria-label={title || 'Document'}
        onKeyDown={(e) => {
          // ⌘K sert aux liens ici (et non à la recherche du tableau)
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') e.stopPropagation()
        }}
      >
        <div className="pg-top">
          <div className="pg-crumbs">
            <span className="pg-crumb-icon">{boardIcon}</span>
            <span className="pg-crumb">{boardTitle || 'Sans titre'}</span>
            <span className="pg-crumb-sep">/</span>
            <span className="pg-crumb-icon">{icon}</span>
            <span className="pg-crumb strong">{title.trim() || 'Sans titre'}</span>
          </div>
          <span className="pg-edited">Modifié {timeAgo(node.editedAt ?? node.createdAt)}</span>
          <button className="icon-btn" onClick={moreMenu} title="Plus d’options" aria-label="Plus d’options">
            <IconMore />
          </button>
          <button className="icon-btn" onClick={close} title="Fermer (Échap)" aria-label="Fermer">
            <IconClose />
          </button>
        </div>

        <div className="pg-scroll" onScroll={() => !touch && setHandle(null)}>
          <div className="pg-column">
            <div className="pg-icon-wrap">
              <button className="pg-icon" onClick={() => setIconsOpen((v) => !v)} title="Changer l’icône">
                {icon}
              </button>
              {iconsOpen && (
                <>
                  <div className="pg-icons-scrim" onPointerDown={() => setIconsOpen(false)} />
                  <div className="pg-icons" role="listbox" aria-label="Icône du document">
                    {PAGE_ICONS.map((i) => (
                      <button
                        key={i}
                        className={cls('pg-icons-item', { active: i === icon })}
                        onClick={() => {
                          setIconsOpen(false)
                          patch((d) => updateNodes(d, [id], (n) => ({ ...n, icon: i }) as PageNode))
                        }}
                      >
                        {i}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <textarea
              ref={titleRef}
              className="pg-title"
              rows={1}
              value={title}
              placeholder="Sans titre"
              onChange={(e) => {
                const v = e.target.value.replace(/\n/g, ' ')
                setTitle(v)
                saver.current.name = v
                schedule()
              }}
              onKeyDown={(e) => {
                const t = e.currentTarget
                if (e.key === 'Enter' || (e.key === 'ArrowDown' && t.selectionStart === t.value.length)) {
                  e.preventDefault()
                  focusText('start')
                }
              }}
            />
            <div
              ref={bodyRef}
              className={cls('pg-body', { touch })}
              onMouseMove={(e) => !touch && placeHandle(blockAtY(e.clientY))}
              onMouseLeave={() => !touch && setHandle(null)}
              onPointerDown={(e) => e.pointerType === 'mouse' && (e.target as HTMLElement).closest('.ProseMirror') && setMouseSelecting(true)}
            >
              <EditorContent editor={editor} />
              {handle && (
                <div className="pg-handle" style={{ top: handle.top }}>
                  <button className="pg-handle-btn" title="Ajouter un bloc dessous" aria-label="Ajouter un bloc" onMouseDown={(e) => e.preventDefault()} onClick={() => addBelow(handle.pos)}>
                    <IconPlus width={14} height={14} />
                  </button>
                  <button
                    className="pg-handle-btn grip"
                    title={touch ? 'Actions du bloc' : 'Glisser pour déplacer · Cliquer pour les actions'}
                    aria-label="Actions du bloc"
                    draggable={!touch}
                    onMouseDown={(e) => e.stopPropagation()}
                    onDragStart={(e) => onGripDragStart(e, handle.pos)}
                    onClick={(e) => blockMenu(e, handle.pos)}
                  >
                    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden>
                      <circle cx="2.5" cy="2.5" r="1.3" />
                      <circle cx="7.5" cy="2.5" r="1.3" />
                      <circle cx="2.5" cy="7" r="1.3" />
                      <circle cx="7.5" cy="7" r="1.3" />
                      <circle cx="2.5" cy="11.5" r="1.3" />
                      <circle cx="7.5" cy="11.5" r="1.3" />
                    </svg>
                  </button>
                </div>
              )}
            </div>
            {/* Cliquer sous le texte : on continue d'écrire à la fin */}
            <div className="pg-tail" onClick={() => focusText('end')} />
          </div>
        </div>
      </div>

      {slashCoords && (
        <BlockPicker
          x={slashCoords.left}
          y={slashCoords.bottom}
          title="Blocs"
          items={slashItems}
          index={safeIndex}
          onHover={setIndex}
          onPick={applySlash}
        />
      )}
      {turn && <BlockPicker x={turn.x} y={turn.y} title="Transformer en" items={turnItems} index={safeIndex} onHover={setIndex} onPick={applyTurn} />}
      {showFormat && editor && <FormatBar editor={editor} onLink={openLink} />}
      {link && <LinkInput x={link.x} y={link.y} initial={link.href} onDone={doneLink} />}
    </div>
  )
}
