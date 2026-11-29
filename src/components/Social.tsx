import { useEffect, useMemo, useRef } from 'react'
import { switchBoard } from '../boards'
import { markRead, useBoard } from '../store'
import type { BoardData, Comment } from '../types'
import { colorFor, displayName, timeAgo } from '../utils'
import { IconBell, IconUsers } from './Icons'
import { focusNode } from './SearchPalette'
import { cls } from './common'

const MONTH = 30 * 86_400_000

export interface Notif {
  boardId: string
  boardTitle: string
  nodeId: string
  nodeName: string
  comment: Comment
}

/** Commentaires des autres, pas encore lus, sur tous ses tableaux. */
export function useNotifications(): Notif[] {
  const data = useBoard((s) => s.data)
  const boardId = useBoard((s) => s.boardId)
  const others = useBoard((s) => s.otherBoards)
  const boards = useBoard((s) => s.boards)
  const readAt = useBoard((s) => s.readAt)
  const me = useBoard((s) => s.account?.id)
  return useMemo(() => {
    if (!me) return []
    const since = Date.now() - MONTH
    const list: Notif[] = []
    const scan = (bid: string, title: string, d: BoardData) => {
      for (const n of Object.values(d.nodes))
        for (const c of n.comments ?? [])
          if (c.authorId !== me && c.at > since && c.at > (readAt[n.id] ?? 0))
            list.push({ boardId: bid, boardTitle: title || 'Sans titre', nodeId: n.id, nodeName: displayName(n), comment: c })
    }
    scan(boardId, data.title, data)
    for (const [bid, b] of Object.entries(others)) if (bid !== boardId && boards.some((x) => x.id === bid)) scan(bid, b.title, b.data)
    return list.sort((a, b) => b.comment.at - a.comment.at)
  }, [data, boardId, others, boards, readAt, me])
}

/** Ferme la fenêtre si on clique ailleurs. */
function useOutside(open: boolean, ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) useBoard.setState({ popover: null })
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && useBoard.setState({ popover: null })
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [open, ref])
}

async function goTo(boardId: string, nodeId?: string, openComments = false) {
  useBoard.setState({ popover: null })
  if (useBoard.getState().boardId !== boardId) await switchBoard(boardId)
  if (!nodeId) return
  // laisse le tableau se charger avant de centrer la vue
  window.setTimeout(() => {
    focusNode(nodeId)
    if (openComments) useBoard.setState({ commentsFor: nodeId })
  }, 350)
}

function Avatar({ name, color, size = 26 }: { name: string; color: string; size?: number }) {
  return (
    <span className="avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.44 }}>
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

// ---------- Personnes en ligne ----------

export function OnlineButton() {
  const online = useBoard((s) => s.online)
  const open = useBoard((s) => s.popover === 'online')
  const boardId = useBoard((s) => s.boardId)
  const boards = useBoard((s) => s.boards)
  const currentTitle = useBoard((s) => s.data.title)
  const ref = useRef<HTMLDivElement>(null)
  useOutside(open, ref)
  const titleOf = (id?: string) => (id === boardId ? currentTitle : boards.find((b) => b.id === id)?.title) || 'Sans titre'

  return (
    <div className="pop-anchor" ref={ref}>
      <button
        className={cls('online-btn', { active: open })}
        onClick={() => useBoard.setState({ popover: open ? null : 'online' })}
        title="Personnes connectées"
        aria-expanded={open}
      >
        {online.length ? (
          <span className="online-stack">
            {online.slice(0, 3).map((p) => (
              <Avatar key={p.key} name={p.name} color={p.color} size={24} />
            ))}
          </span>
        ) : (
          <IconUsers />
        )}
        <span className="online-dot" />
        <span className="online-count">{online.length}</span>
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="En ligne">
          <div className="pop-head">En ligne maintenant</div>
          {!online.length && (
            <p className="pop-empty">Personne d’autre pour l’instant. Partagez un tableau pour travailler à plusieurs, en direct.</p>
          )}
          {online.map((p) => (
            <div key={p.key} className="pop-row">
              <Avatar name={p.name} color={p.color} size={30} />
              <span className="pop-text">
                <b>{p.name}</b>
                <small>{p.boardId === boardId ? 'sur ce tableau' : `sur « ${titleOf(p.boardId)} »`}</small>
              </span>
              {p.boardId && p.boardId !== boardId && (
                <button className="btn sm" onClick={() => goTo(p.boardId!)}>
                  Rejoindre
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- Cloche : commentaires non lus ----------

export function NotificationBell() {
  const notifs = useNotifications()
  const open = useBoard((s) => s.popover === 'notifs')
  const ref = useRef<HTMLDivElement>(null)
  useOutside(open, ref)
  const count = notifs.length

  return (
    <div className="pop-anchor" ref={ref}>
      <button
        className={cls('bell-btn', { active: open, ring: count > 0 })}
        onClick={() => useBoard.setState({ popover: open ? null : 'notifs' })}
        title={count ? `${count} commentaire(s) non lu(s)` : 'Commentaires'}
        aria-expanded={open}
      >
        <IconBell />
        {count > 0 && <span className="bell-badge">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className="popover notifs" role="dialog" aria-label="Commentaires non lus">
          <div className="pop-head">
            Commentaires non lus
            {count > 0 && (
              <button className="link-btn" onClick={() => new Set(notifs.map((n) => n.nodeId)).forEach((id) => markRead(id))}>
                Tout marquer comme lu
              </button>
            )}
          </div>
          {!count && <p className="pop-empty">Vous êtes à jour : aucun nouveau commentaire.</p>}
          <div className="pop-list">
            {notifs.map((n) => (
              <button key={n.comment.id} className="notif" onClick={() => goTo(n.boardId, n.nodeId, true)}>
                <Avatar name={n.comment.author} color={colorFor(n.comment.authorId)} size={30} />
                <span className="pop-text">
                  <span className="notif-title">
                    <b>{n.comment.author}</b> sur « {n.nodeName} »
                  </span>
                  <span className="notif-body">{n.comment.text}</span>
                  <small>
                    {n.boardTitle} · {timeAgo(n.comment.at)}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
