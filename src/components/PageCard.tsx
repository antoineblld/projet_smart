import { Fragment, useRef } from 'react'
import { DEFAULT_PAGE_ICON, pageText } from '../pages'
import type { PageBlock, PageNode } from '../types'
import { PAGE_W, timeAgo } from '../utils'
import { TagDots, useMeasure } from './common'

// Carte d'un document sur le tableau : son titre et le début de son contenu (sans charger l'éditeur)

function Inline({ nodes }: { nodes?: PageBlock[] }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        if (n.type === 'hardBreak') return <br key={i} />
        if (n.type !== 'text') return null
        let el: React.ReactNode = n.text
        for (const m of n.marks ?? []) {
          if (m.type === 'bold') el = <b>{el}</b>
          else if (m.type === 'italic') el = <i>{el}</i>
          else if (m.type === 'strike') el = <s>{el}</s>
          else if (m.type === 'underline') el = <u>{el}</u>
          else if (m.type === 'code') el = <code>{el}</code>
          else if (m.type === 'highlight') el = <mark>{el}</mark>
          else if (m.type === 'link') el = <span className="pv-link">{el}</span>
        }
        return <Fragment key={i}>{el}</Fragment>
      })}
    </>
  )
}

const first = (item: PageBlock) => item.content?.[0]?.content

function Items({ list, depth }: { list: PageBlock; depth: number }) {
  const items = list.content ?? []
  const nested = (item: PageBlock) =>
    depth < 2 && item.content?.slice(1).map((c, i) => (c.type.endsWith('List') ? <Items key={i} list={c} depth={depth + 1} /> : null))
  if (list.type === 'taskList')
    return (
      <ul className="pv-tasks">
        {items.map((item, i) => (
          <li key={i} className={item.attrs?.checked ? 'done' : undefined}>
            <span className="pv-box" aria-hidden />
            <span>
              <Inline nodes={first(item)} />
              {nested(item)}
            </span>
          </li>
        ))}
      </ul>
    )
  const Tag = list.type === 'orderedList' ? 'ol' : 'ul'
  return (
    <Tag start={list.type === 'orderedList' ? Number(list.attrs?.start ?? 1) : undefined}>
      {items.map((item, i) => (
        <li key={i}>
          <Inline nodes={first(item)} />
          {nested(item)}
        </li>
      ))}
    </Tag>
  )
}

function Blocks({ blocks }: { blocks: PageBlock[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'paragraph':
            return <p key={i}>{b.content?.length ? <Inline nodes={b.content} /> : ' '}</p>
          case 'heading':
            return (
              <p key={i} className={`pv-h${Number(b.attrs?.level ?? 1)}`}>
                <Inline nodes={b.content} />
              </p>
            )
          case 'bulletList':
          case 'orderedList':
          case 'taskList':
            return <Items key={i} list={b} depth={0} />
          case 'blockquote':
            return (
              <blockquote key={i}>
                <Blocks blocks={b.content ?? []} />
              </blockquote>
            )
          case 'callout':
            return (
              <div key={i} className="pv-callout">
                <span>{String(b.attrs?.emoji ?? '💡')}</span>
                <div>
                  <Blocks blocks={b.content ?? []} />
                </div>
              </div>
            )
          case 'codeBlock':
            return (
              <pre key={i}>
                <Inline nodes={b.content} />
              </pre>
            )
          case 'horizontalRule':
            return <hr key={i} />
          case 'details':
            return (
              <p key={i} className="pv-toggle">
                <span aria-hidden>▸</span> <Inline nodes={b.content?.[0]?.content} />
              </p>
            )
          default:
            return null
        }
      })}
    </>
  )
}

export function PageBody({ node }: { node: PageNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure(node.id, ref)
  const blocks = node.doc?.content ?? []
  const empty = !pageText(node.doc).trim() && !blocks.some((b) => b.type === 'horizontalRule')
  return (
    <div ref={ref} className="body page-card" style={{ width: node.w ?? PAGE_W }}>
      <div className="page-card-head">
        <span className="page-card-icon">{node.icon ?? DEFAULT_PAGE_ICON}</span>
        <span className={node.name ? 'page-card-title' : 'page-card-title untitled'}>{node.name || 'Sans titre'}</span>
      </div>
      {empty ? (
        <div className="page-card-empty">Document vide : cliquez pour écrire</div>
      ) : (
        <div className="page-card-preview">
          <Blocks blocks={blocks.slice(0, 14)} />
        </div>
      )}
      <div className="page-card-foot">
        <TagDots tags={node.tags} />
        Document · {timeAgo(node.editedAt ?? node.createdAt)}
      </div>
    </div>
  )
}
