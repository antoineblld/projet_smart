// Documents façon Notion : outils qui n'ont pas besoin de l'éditeur (chargé seulement à l'ouverture).

import { useBoard } from './store'
import type { PageBlock, PageNode } from './types'

export const emptyPageDoc = (): PageBlock => ({ type: 'doc', content: [{ type: 'paragraph' }] })

/** Icônes proposées pour un document */
export const PAGE_ICONS = [
  '📄', '📝', '📌', '📚', '💡', '🎯', '🚀', '✅', '📅', '🧠', '💼', '🏠',
  '✈️', '🎨', '🧪', '⭐️', '❤️', '🔥', '📈', '🗂️', '🧾', '📖', '🎓', '🛠️',
  '💬', '🍽️', '🏋️', '🎵', '🌱', '🌍', '💰', '🧳', '🎉', '🔒', '📎', '🧩',
]

export const DEFAULT_PAGE_ICON = '📄'

/** Ouvre un document (`focusTitle` : le curseur va dans le titre, pour un nouveau document) */
export function openPage(id: string, focusTitle = false) {
  useBoard.setState({ pageOpen: { id, focusTitle }, menu: null })
}

const inlineText = (nodes?: PageBlock[]): string =>
  (nodes ?? []).map((n) => (n.type === 'text' ? (n.text ?? '') : n.type === 'hardBreak' ? '\n' : inlineText(n.content))).join('')

/** Texte brut d'un document (recherche, aperçus) : un bloc par ligne */
export function pageText(doc: PageBlock | undefined): string {
  const out: string[] = []
  const walk = (b: PageBlock) => {
    if (b.content?.some((c) => c.type === 'text' || c.type === 'hardBreak')) out.push(inlineText(b.content))
    else b.content?.forEach(walk)
  }
  if (doc) walk(doc)
  return out.join('\n')
}

// ---------- Markdown (télécharger un document) ----------

function inlineMd(nodes?: PageBlock[]): string {
  return (nodes ?? [])
    .map((n) => {
      if (n.type === 'hardBreak') return '  \n'
      if (n.type !== 'text') return inlineMd(n.content)
      let t = n.text ?? ''
      const marks = new Set(n.marks?.map((m) => m.type))
      if (marks.has('code')) t = '`' + t + '`'
      if (marks.has('bold')) t = `**${t}**`
      if (marks.has('italic')) t = `*${t}*`
      if (marks.has('strike')) t = `~~${t}~~`
      if (marks.has('highlight')) t = `==${t}==`
      const link = n.marks?.find((m) => m.type === 'link')
      if (link) t = `[${t}](${String(link.attrs?.href ?? '')})`
      return t
    })
    .join('')
}

/** `top` : blocs du document lui-même, séparés par une ligne vide */
function blocksMd(list: PageBlock[] | undefined, indent = '', top = false): string[] {
  const lines: string[] = []
  for (const b of list ?? []) {
    switch (b.type) {
      case 'paragraph':
        lines.push(indent + inlineMd(b.content))
        break
      case 'heading':
        lines.push(indent + '#'.repeat(Number(b.attrs?.level ?? 1)) + ' ' + inlineMd(b.content))
        break
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        b.content?.forEach((item, i) => {
          const marker =
            b.type === 'orderedList' ? `${Number(b.attrs?.start ?? 1) + i}.` : b.type === 'taskList' ? (item.attrs?.checked ? '- [x]' : '- [ ]') : '-'
          const [first, ...rest] = item.content ?? []
          lines.push(`${indent}${marker} ${first ? inlineMd(first.content) : ''}`)
          lines.push(...blocksMd(rest, indent + '  ').filter((l) => l.trim()))
        })
        break
      case 'blockquote':
        lines.push(...blocksMd(b.content).map((l) => `${indent}> ${l}`))
        break
      case 'callout':
        lines.push(...blocksMd(b.content).map((l, i) => `${indent}> ${i === 0 ? `${String(b.attrs?.emoji ?? '💡')} ` : ''}${l}`))
        break
      case 'codeBlock':
        lines.push(indent + '```' + String(b.attrs?.language ?? ''), ...inlineText(b.content).split('\n').map((l) => indent + l), indent + '```')
        break
      case 'horizontalRule':
        lines.push(indent + '---')
        break
      case 'details': {
        const [summary, content] = b.content ?? []
        lines.push(`${indent}<details><summary>${inlineMd(summary?.content)}</summary>`, '', ...blocksMd(content?.content, indent), '', `${indent}</details>`)
        break
      }
      default:
        lines.push(...blocksMd(b.content, indent))
    }
    if (top) lines.push('')
  }
  return lines
}

export function pageToMarkdown(n: PageNode): string {
  const title = n.name.trim() || 'Sans titre'
  return [`# ${n.icon ? `${n.icon} ` : ''}${title}`, '', ...blocksMd(n.doc?.content, '', true)].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function downloadPage(n: PageNode) {
  const url = URL.createObjectURL(new Blob([pageToMarkdown(n)], { type: 'text/markdown' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${(n.name.trim() || 'Document').replace(/[\\/:*?"<>|]+/g, '-')}.md`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}
