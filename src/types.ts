export type NodeKind = 'folder' | 'file' | 'note' | 'bookmark' | 'kanban' | 'checklist' | 'frame' | 'text' | 'calendar' | 'boardlink' | 'page'

interface BaseNode {
  id: string
  kind: NodeKind
  name: string
  /** null = posé sur le tableau, sinon id du dossier qui le contient */
  parentId: string | null
  /** position (coin haut-gauche du corps) quand l'élément est sur le tableau */
  x: number
  y: number
  z: number
  createdAt: number
  /** ids d'étiquettes */
  tags?: string[]
  comments?: Comment[]
}

export interface Comment {
  id: string
  text: string
  author: string
  /** id du compte, ou 'local' hors connexion */
  authorId: string
  at: number
}

export type FolderColor = 'blue' | 'gray' | 'green' | 'yellow' | 'orange' | 'red' | 'purple'

export interface FolderNode extends BaseNode {
  kind: 'folder'
  color?: FolderColor
}

export interface FileNode extends BaseNode {
  kind: 'file'
  mime: string
  size: number
  blobId: string
  /** taille d'affichage pour les images (miniature) */
  w?: number
  h?: number
  /** document (PDF, Excel, Word…) affiché ouvert sur le tableau, et sa taille */
  embed?: boolean
  dw?: number
  dh?: number
}

export type NoteColor = 'default' | 'yellow' | 'green' | 'blue' | 'pink' | 'purple'

export interface NoteNode extends BaseNode {
  kind: 'note'
  text: string
  color?: NoteColor
  /** largeur choisie (redimensionnement) */
  w?: number
}

export interface BookmarkNode extends BaseNode {
  kind: 'bookmark'
  url: string
  w?: number
}

export interface KanbanCard {
  id: string
  title: string
  notes: string
  labels: string[]
  due?: string
  done?: boolean
  /** éléments du tableau joints à la tâche (dossiers, fichiers…) */
  refs?: string[]
  color?: string
}

export interface KanbanColumn {
  id: string
  title: string
  cards: KanbanCard[]
  color?: string
}

export interface KanbanNode extends BaseNode {
  kind: 'kanban'
  columns: KanbanColumn[]
  /** largeur des colonnes (redimensionnement) */
  colW?: number
}

export interface ChecklistItem {
  id: string
  text: string
  done: boolean
  refs?: string[]
}

export interface ChecklistNode extends BaseNode {
  kind: 'checklist'
  items: ChecklistItem[]
  w?: number
}

export type FrameColor = 'gray' | 'blue' | 'green' | 'yellow' | 'red' | 'purple'

export interface FrameNode extends BaseNode {
  kind: 'frame'
  w: number
  h: number
  color?: FrameColor
}

export type TextSize = 'h1' | 'h2' | 'body'

export interface TextNode extends BaseNode {
  kind: 'text'
  text: string
  size: TextSize
  w?: number
}

export interface CalendarEvent {
  id: string
  title: string
  /** AAAA-MM-JJ */
  date: string
  /** HH:MM */
  time?: string
  /** id d'étiquette (couleur) */
  label?: string
}

export interface CalendarNode extends BaseNode {
  kind: 'calendar'
  events: CalendarEvent[]
  w?: number
}

/** Raccourci vers un autre tableau : l'ouvrir d'un double-clic */
export interface BoardLinkNode extends BaseNode {
  kind: 'boardlink'
  boardId: string
}

/** Morceau du contenu d'un document (format de l'éditeur : titres, listes, cases à cocher…) */
export interface PageBlock {
  type: string
  attrs?: Record<string, unknown>
  content?: PageBlock[]
  text?: string
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

/** Document façon Notion : un titre (`name`), une icône et des blocs de texte */
export interface PageNode extends BaseNode {
  kind: 'page'
  doc: PageBlock
  icon?: string
  /** largeur de la carte sur le tableau */
  w?: number
  /** dernière modification du contenu */
  editedAt?: number
}

export type BoardNode = FolderNode | FileNode | NoteNode | BookmarkNode | KanbanNode | ChecklistNode | FrameNode | TextNode | CalendarNode | BoardLinkNode | PageNode

export interface Link {
  id: string
  from: string
  to: string
  label: string
}

export interface BoardData {
  title: string
  nodes: Record<string, BoardNode>
  links: Record<string, Link>
}

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Size {
  w: number
  h: number
}

export interface Label {
  id: string
  name: string
  color: string
}

export interface BoardMeta {
  id: string
  title: string
  icon: string
  createdAt: number
  updatedAt: number
  count: number
  /** enregistré en ligne (compte connecté) */
  cloud?: boolean
  /** id du propriétaire (tableaux partagés) */
  owner?: string
  /** un lien de partage existe */
  shared?: boolean
  /** tableaux posés dans celui-ci (tuiles « Tableau ») → date de la première tuile : l'arborescence du menu */
  links?: Record<string, number>
}
