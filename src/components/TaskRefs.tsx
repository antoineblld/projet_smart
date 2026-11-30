import { openPage } from '../pages'
import { openUrl } from '../interactions'
import { detachFromTask } from '../kanban'
import { useBoard } from '../store'
import { displayName } from '../utils'
import { RowIcon } from './FolderPanel'
import { IconClose } from './Icons'
import { focusNode } from './SearchPalette'
import { stop } from './common'

/** Dossiers et fichiers joints à une tâche : un clic les ouvre ou les montre sur le tableau. */
export function TaskRefs({ widgetId, taskId, refs }: { widgetId: string; taskId: string; refs?: string[] }) {
  const nodes = useBoard((s) => s.data.nodes)
  const list = (refs ?? []).map((id) => nodes[id]).filter(Boolean)
  if (!list.length) return null
  return (
    <div className="task-refs" onPointerDown={stop} onDoubleClick={stop}>
      {list.map((n) => (
        <span
          key={n.id}
          className="task-ref"
          role="button"
          title={`Ouvrir « ${displayName(n)} »`}
          onClick={(e) => {
            e.stopPropagation()
            if (n.kind === 'file' || n.kind === 'note') useBoard.setState({ previewId: n.id })
            else if (n.kind === 'page') openPage(n.id)
            else if (n.kind === 'bookmark') openUrl(n.url)
            else focusNode(n.id)
          }}
        >
          <span className="task-ref-icon">
            <RowIcon node={n} />
          </span>
          <span className="task-ref-name">{displayName(n)}</span>
          <button
            className="task-ref-del"
            aria-label="Retirer de la tâche"
            onClick={(e) => {
              e.stopPropagation()
              detachFromTask(widgetId, taskId, n.id)
            }}
          >
            <IconClose width={9} height={9} />
          </button>
        </span>
      ))}
    </div>
  )
}
