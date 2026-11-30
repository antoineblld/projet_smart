import { useEffect } from 'react'
import { Canvas } from './components/Canvas'
import { ContextMenu, DragGhost, TitleBar, Toast, Toolbar, TopRight, ZoomControls, fitToContent, zoomBy } from './components/Chrome'
import { BoardPicker, NestPicker } from './components/BoardPicker'
import { PageEditorHost } from './components/PageHost'
import { AuthDialog, ShareDialog } from './components/CloudUI'
import { CardEditor, CommentsDialog, Dialog, EventEditor, LabelManager, TagPicker } from './components/Dialogs'
import { SvgDefs } from './components/Icons'
import { PreviewModal } from './components/PreviewModal'
import { SearchPalette } from './components/SearchPalette'
import { SettingsDialog } from './components/Settings'
import { InstallBanner, InstallHelp } from './components/Install'
import { Sidebar } from './components/Sidebar'
import { goBackBoard } from './boards'
import { filesToItems, importItems } from './importer'
import { openItem, startEditing } from './interactions'
import {
  createBookmark,
  createNote,
  deleteLink,
  deleteNodes,
  redo,
  select,
  setSidebar,
  undo,
  useBoard,
  viewportCenterWorld,
} from './store'
import { isTypingTarget, normalizeUrl } from './utils'

function modalOpen() {
  const s = useBoard.getState()
  return !!(s.previewId || s.dialog || s.searchOpen || s.cardEditor || s.tagPicker || s.labelManager || s.authOpen || s.shareOpen || s.eventEditor || s.commentsFor || s.settingsOpen || s.boardPicker || s.nestPicker || s.pageOpen)
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useBoard.getState()
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      // Toujours disponibles
      if (mod && e.key === ',') {
        e.preventDefault()
        useBoard.setState({ settingsOpen: !s.settingsOpen })
        return
      }
      if (mod && key === 'k') {
        e.preventDefault()
        useBoard.setState({ searchOpen: !s.searchOpen })
        return
      }
      if (mod && (e.key === '\\' || (key === 'b' && !isTypingTarget(e.target)))) {
        e.preventDefault()
        setSidebar(!s.sidebarOpen)
        return
      }
      if (isTypingTarget(e.target) || modalOpen()) return

      // ⌘ ↑ (comme le Finder) ou ⌘ [ : revenir au tableau d'où l'on vient
      if (mod && (e.key === 'ArrowUp' || e.key === '[') && s.boardTrail.length) {
        e.preventDefault()
        goBackBoard()
        return
      }
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && key === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && key === 'a') {
        e.preventDefault()
        select(Object.keys(s.data.nodes).filter((id) => s.data.nodes[id].parentId === null))
      } else if (mod && (key === '=' || key === '+')) {
        e.preventDefault()
        zoomBy(1.2)
      } else if (mod && key === '-') {
        e.preventDefault()
        zoomBy(1 / 1.2)
      } else if (mod && key === '0') {
        e.preventDefault()
        zoomBy(1 / s.viewport.zoom)
      } else if (e.shiftKey && e.code === 'Digit1') {
        e.preventDefault()
        fitToContent()
      } else if (key === 'backspace' || key === 'delete') {
        e.preventDefault()
        if (s.selectedLink) deleteLink(s.selectedLink)
        else if (s.selection.length) deleteNodes(s.selection)
      } else if (key === ' ') {
        e.preventDefault()
        if (s.selection.length === 1) openItem(s.selection[0])
      } else if (key === 'enter') {
        if (s.selection.length === 1) {
          e.preventDefault()
          startEditing(s.selection[0])
        } else if (s.selectedLink) {
          e.preventDefault()
          useBoard.setState({ editingLinkId: s.selectedLink })
        }
      } else if (key === 'escape') {
        useBoard.setState({ selection: [], selectedLink: null, linkDraft: null, tagFilter: null, selectMode: false })
      }
    }

    // Coller : image (capture d'écran…), adresse web (lien) ou texte (note)
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target) || modalOpen()) return
      const c = viewportCenterWorld()
      const files = Array.from(e.clipboardData?.files ?? [])
      if (files.length) {
        e.preventDefault()
        importItems(filesToItems(files), { parentId: null, at: { x: c.x - 48, y: c.y - 40 } })
        return
      }
      const text = e.clipboardData?.getData('text/plain')?.trim()
      if (!text) return
      e.preventDefault()
      const url = /^https?:\/\/\S+$/i.test(text) ? normalizeUrl(text) : null
      if (url) createBookmark({ x: c.x - 130, y: c.y - 30 }, url)
      else createNote({ x: c.x - 110, y: c.y - 40 }, text)
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
}

export default function App() {
  const title = useBoard((s) => s.data.title)
  useShortcuts()
  useEffect(() => {
    document.title = title ? `${title} — Tableau` : 'Tableau'
  }, [title])

  return (
    <>
      <SvgDefs />
      <Canvas />
      <Sidebar />
      <TitleBar />
      <TopRight />
      <Toolbar />
      <ZoomControls />
      <Toast />
      <DragGhost />
      <PreviewModal />
      <CardEditor />
      <EventEditor />
      <CommentsDialog />
      <SettingsDialog />
      <InstallBanner />
      <InstallHelp />
      <ShareDialog />
      <AuthDialog />
      <TagPicker />
      <LabelManager />
      <SearchPalette />
      <BoardPicker />
      <NestPicker />
      <PageEditorHost />
      <Dialog />
      <ContextMenu />
    </>
  )
}
