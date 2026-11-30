import type { SVGProps } from 'react'
import type { FolderColor } from '../types'
import { extOf } from '../utils'

// [haut du fond, bas du fond, haut de l'avant, bas de l'avant]
const FOLDER_COLORS: Record<FolderColor, [string, string, string, string]> = {
  blue: ['#67AEF0', '#4A93DE', '#A9D7FD', '#7EBDF6'],
  gray: ['#AEB3BB', '#8F959E', '#D9DCE1', '#BFC4CB'],
  green: ['#5FC47E', '#3FA45F', '#A3E6B5', '#74CF8E'],
  yellow: ['#F5CD47', '#E3B21F', '#FFE896', '#FBD45C'],
  orange: ['#F7A54A', '#EC8A2C', '#FFD3A0', '#FBB466'],
  red: ['#F27B7B', '#DE5656', '#FFB8B8', '#F78E8E'],
  purple: ['#B48CF0', '#9769E0', '#DAC6FF', '#BC9BF7'],
}

/** Dégradés partagés, rendus une seule fois. */
export function SvgDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        {(Object.keys(FOLDER_COLORS) as FolderColor[]).map((c) => {
          const [b1, b2, f1, f2] = FOLDER_COLORS[c]
          return (
            <g key={c}>
              <linearGradient id={`folder-back-${c}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={b1} />
                <stop offset="1" stopColor={b2} />
              </linearGradient>
              <linearGradient id={`folder-front-${c}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={f1} />
                <stop offset="1" stopColor={f2} />
              </linearGradient>
            </g>
          )
        })}
      </defs>
    </svg>
  )
}

const FOLDER_BACK =
  'M8 3h20.4c1.9 0 3.2.6 4.4 1.9L36.2 8.6H80c3.3 0 6 2.7 6 6V58c0 3.3-2.7 6-6 6H8c-3.3 0-6-2.7-6-6V9c0-3.3 2.7-6 6-6z'

export function MacFolder({ size = 88, color = 'blue' }: { size?: number; color?: FolderColor }) {
  return (
    <svg className="mac-folder" width={size} height={(size * 70) / 88} viewBox="0 0 88 70" aria-hidden>
      <path d={FOLDER_BACK} fill={`url(#folder-back-${color})`} />
      <rect x="2" y="15" width="84" height="53" rx="5.5" fill={`url(#folder-front-${color})`} />
      <rect x="3" y="15.4" width="82" height="1.2" rx=".6" fill="#fff" opacity=".6" />
    </svg>
  )
}

const BADGES: [string[], string][] = [
  [['pdf'], '#E5484D'],
  [['doc', 'docx', 'pages', 'rtf', 'odt'], '#2F6FEB'],
  [['xls', 'xlsx', 'csv', 'numbers', 'ods', 'tsv'], '#1F9D55'],
  [['ppt', 'pptx', 'key', 'odp'], '#F76808'],
  [['zip', 'rar', '7z', 'tar', 'gz', 'dmg', 'iso'], '#8E8E93'],
  [['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'aif', 'aiff'], '#D6409F'],
  [['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v'], '#8E4EC6'],
  [['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'svg', 'tif', 'tiff', 'bmp', 'psd'], '#F59E0B'],
  [['txt', 'md', 'markdown', 'log'], '#6E6E73'],
  [['js', 'ts', 'tsx', 'jsx', 'py', 'html', 'css', 'json', 'xml', 'yml', 'yaml', 'sh', 'swift', 'java', 'c', 'cpp', 'rs', 'go', 'rb', 'php', 'sql'], '#0E7490'],
]

export function badgeColor(ext: string) {
  for (const [list, color] of BADGES) if (list.includes(ext)) return color
  return '#8E8E93'
}

export function FileDoc({ name, size = 60 }: { name: string; size?: number }) {
  const ext = extOf(name)
  const label = (ext || 'fichier').slice(0, 4).toUpperCase()
  return (
    <svg className="file-doc" width={size} height={(size * 76) / 60} viewBox="0 0 60 76" aria-hidden>
      <path
        d="M7 1.5h32l17.5 17.5v49.5a5.5 5.5 0 0 1-5.5 5.5H7a5.5 5.5 0 0 1-5.5-5.5V7A5.5 5.5 0 0 1 7 1.5z"
        fill="var(--doc-page)"
        stroke="var(--doc-border)"
      />
      <path d="M39 1.5V14a5 5 0 0 0 5 5h12.5" fill="var(--doc-fold)" stroke="var(--doc-border)" strokeLinejoin="round" />
      <g stroke="var(--doc-lines)" strokeWidth="2.4" strokeLinecap="round">
        <path d="M10 27h38M10 33.5h38M10 40h26" />
      </g>
      <rect x="8" y="50" width="42" height="15" rx="4" fill={badgeColor(ext)} />
      <text
        x="29"
        y="60.6"
        textAnchor="middle"
        fontSize={label.length > 3 ? 8.4 : 9.2}
        fontWeight="700"
        fill="#fff"
        letterSpacing=".4"
        fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif"
      >
        {label}
      </text>
    </svg>
  )
}

/** Petites icônes de liste (rangées des dossiers, recherche). */
export function MiniFolder({ color = 'blue' }: { color?: FolderColor }) {
  return (
    <svg width="18" height="15" viewBox="0 0 88 70" aria-hidden>
      <path d={FOLDER_BACK} fill={`url(#folder-back-${color})`} />
      <rect x="2" y="17" width="84" height="51" rx="7" fill={`url(#folder-front-${color})`} />
    </svg>
  )
}

export function MiniDoc({ name }: { name: string }) {
  return (
    <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden>
      <path d="M2 .5h6.8L13.5 5.2V16a1.5 1.5 0 0 1-1.5 1.5H2A1.5 1.5 0 0 1 .5 16V2A1.5 1.5 0 0 1 2 .5z" fill="var(--doc-page)" stroke="var(--doc-border)" />
      <rect x="2.5" y="11" width="9" height="4" rx="1" fill={badgeColor(extOf(name))} />
    </svg>
  )
}

export function MiniNote() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <rect x=".75" y=".75" width="14.5" height="14.5" rx="3" fill="var(--note-bg)" stroke="var(--note-border)" />
      <path d="M4 5.5h8M4 8h8M4 10.5h5" stroke="var(--muted)" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

// ---------- Icônes d'interface (trait) ----------

type P = SVGProps<SVGSVGElement>
const base = (p: P): P => ({
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  ...p,
})

export const IconChevron = (p: P) => <svg {...base(p)}><path d="M6 3.5 10.5 8 6 12.5" /></svg>
export const IconPlus = (p: P) => <svg {...base(p)}><path d="M8 3v10M3 8h10" /></svg>
export const IconMinus = (p: P) => <svg {...base(p)}><path d="M3 8h10" /></svg>
export const IconClose = (p: P) => <svg {...base(p)}><path d="m4 4 8 8M12 4l-8 8" /></svg>
export const IconLeft = (p: P) => <svg {...base(p)}><path d="M10 3.5 5.5 8 10 12.5" /></svg>
export const IconRight = (p: P) => <svg {...base(p)}><path d="M6 3.5 10.5 8 6 12.5" /></svg>
export const IconCheck = (p: P) => <svg {...base(p)}><path d="m3.5 8.5 3 3 6-7" /></svg>
export const IconDownload = (p: P) => <svg {...base(p)}><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></svg>
export const IconUpload = (p: P) => <svg {...base(p)}><path d="M8 10.5v-8M4.5 6 8 2.5 11.5 6M3 13.5h10" /></svg>
export const IconMore = (p: P) => (
  <svg {...base(p)}>
    <circle cx="3.5" cy="8" r=".6" fill="currentColor" />
    <circle cx="8" cy="8" r=".6" fill="currentColor" />
    <circle cx="12.5" cy="8" r=".6" fill="currentColor" />
  </svg>
)
export const IconSearch = (p: P) => (
  <svg {...base(p)}>
    <circle cx="7" cy="7" r="4.25" />
    <path d="m10.2 10.2 3.3 3.3" />
  </svg>
)
export const IconSidebar = (p: P) => (
  <svg {...base(p)}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.25" />
    <path d="M6 2.75v10.5" />
  </svg>
)
export const IconFolderPlus = (p: P) => (
  <svg {...base(p)}>
    <path d="M1.75 4.25c0-.8.65-1.5 1.5-1.5h2.9l1.4 1.5h5.2c.8 0 1.5.7 1.5 1.5v6.5c0 .8-.7 1.5-1.5 1.5H3.25c-.85 0-1.5-.7-1.5-1.5z" />
    <path d="M8 7v4M6 9h4" />
  </svg>
)
export const IconNote = (p: P) => (
  <svg {...base(p)}>
    <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5" />
    <path d="M5 6h6M5 8.5h6M5 11h3.5" />
  </svg>
)
export const IconKanban = (p: P) => (
  <svg {...base(p)}>
    <rect x="1.75" y="2.25" width="3.5" height="11.5" rx="1.2" />
    <rect x="6.25" y="2.25" width="3.5" height="7.5" rx="1.2" />
    <rect x="10.75" y="2.25" width="3.5" height="9.5" rx="1.2" />
  </svg>
)
export const IconChecklist = (p: P) => (
  <svg {...base(p)}>
    <path d="m2 4.2 1.4 1.4L6 3M2 10.2l1.4 1.4L6 9M8.5 4.5h5.5M8.5 10.5h5.5" />
  </svg>
)
export const IconFrame = (p: P) => (
  <svg {...base(p)}>
    <rect x="2" y="3.5" width="12" height="10" rx="2" strokeDasharray="2.2 2" />
    <path d="M2.5 1.75h4" />
  </svg>
)
export const IconText = (p: P) => <svg {...base(p)}><path d="M3 4V2.75h10V4M8 2.75v10.5M6 13.25h4" /></svg>
export const IconGlobe = (p: P) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="6" />
    <path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14M8 2C6.2 3.7 5.4 5.7 5.4 8s.8 4.3 2.6 6" />
  </svg>
)
export const IconTag = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.25 2.25h5.2l6.3 6.3-5.2 5.2-6.3-6.3z" />
    <circle cx="5.2" cy="5.2" r="1" />
  </svg>
)
export const IconFit = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.5 6V3.5a1 1 0 0 1 1-1H6M10 2.5h2.5a1 1 0 0 1 1 1V6M13.5 10v2.5a1 1 0 0 1-1 1H10M6 13.5H3.5a1 1 0 0 1-1-1V10" />
  </svg>
)
export const IconCopy = (p: P) => (
  <svg {...base(p)}>
    <rect x="5" y="5" width="8.5" height="8.5" rx="1.8" />
    <path d="M10.5 3.2V3a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.2" />
  </svg>
)
export const IconTrash = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.2c.1.7.6 1.3 1.4 1.3h3.8c.8 0 1.3-.6 1.4-1.3L12 4" />
  </svg>
)
export const IconCalendar = (p: P) => (
  <svg {...base(p)}>
    <rect x="2" y="3" width="12" height="11" rx="2" />
    <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
  </svg>
)
export const IconLines = (p: P) => <svg {...base(p)}><path d="M3 5h10M3 8h10M3 11h6" /></svg>
export const IconShare = (p: P) => (
  <svg {...base(p)}>
    <path d="M8 10V2.5M5 5.2 8 2.3l3 2.9" />
    <path d="M5.5 7.5H4a1.5 1.5 0 0 0-1.5 1.5v4A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V9A1.5 1.5 0 0 0 12 7.5h-1.5" />
  </svg>
)
export const IconUser = (p: P) => (
  <svg {...base(p)}>
    <circle cx="8" cy="5.5" r="2.75" />
    <path d="M2.75 14c.6-2.6 2.7-4.25 5.25-4.25S12.65 11.4 13.25 14" />
  </svg>
)
export const IconUsers = (p: P) => (
  <svg {...base(p)}>
    <circle cx="6" cy="6" r="2.4" />
    <path d="M1.75 13.5c.5-2.2 2.2-3.6 4.25-3.6s3.75 1.4 4.25 3.6" />
    <path d="M10.5 3.9a2.3 2.3 0 0 1 0 4.3M12.2 10.2c1 .6 1.7 1.7 2 3.1" />
  </svg>
)
export const IconSelect = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.5 5V3.5a1 1 0 0 1 1-1H5M8 2.5h1.5M2.5 8v1.5M2.5 12.5v.0" strokeDasharray="0" />
    <path d="M7.5 7.5 13.5 9.6l-2.7 1.2-1.2 2.7z" />
  </svg>
)
export const IconComment = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7l-3 2.5V11a1.5 1.5 0 0 1-1.5-1.5z" />
  </svg>
)
export const IconGear = (p: P) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="2.2" />
    <path d="M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7 3.6 3.6" />
  </svg>
)
export const IconBell = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 11.5V7.2a4 4 0 0 1 8 0v4.3l1.2 1.3H2.8z" />
    <path d="M6.6 14.2a1.5 1.5 0 0 0 2.8 0" />
  </svg>
)
export const IconExpand = (p: P) => (
  <svg {...base(p)}>
    <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
  </svg>
)

/** Tuile d'un tableau : une petite surface à points, avec son icône (raccourci vers un tableau). */
export function BoardTile({ icon, missing }: { icon: string; missing?: boolean }) {
  return (
    <span className={missing ? 'board-tile missing' : 'board-tile'} aria-hidden>
      <span className="board-tile-back b2" />
      <span className="board-tile-back b1" />
      <span className="board-tile-face">
        <span className="board-tile-emoji">{missing ? '?' : icon}</span>
      </span>
    </span>
  )
}

/** Petite icône de tableau (listes, recherche) */
export function MiniBoard({ icon }: { icon?: string }) {
  return (
    <span className="mini-board" aria-hidden>
      {icon ?? '📋'}
    </span>
  )
}

/** Document (page façon Notion) */
export const IconPage = (p: P) => (
  <svg {...base(p)}>
    <path d="M4.25 2h5.1l3.15 3.15v8.1c0 .7-.55 1.25-1.25 1.25h-7c-.7 0-1.25-.55-1.25-1.25V3.25C3 2.55 3.55 2 4.25 2z" />
    <path d="M9.25 2v2.6c0 .5.4.9.9.9h2.35" />
    <path d="M5.5 8.4h5M5.5 10.9h3.4" />
  </svg>
)

/** « Ranger dans… » : une flèche qui entre dans un tableau */
export const IconMoveInto = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.5 2.5v4.25c0 1.1.9 2 2 2H10.5" />
    <path d="M8.5 6.75 10.5 8.75 8.5 10.75" />
    <path d="M6.5 5.25V4.5c0-1.1.9-2 2-2H12c1.1 0 2 .9 2 2V12c0 1.1-.9 2-2 2H8.5c-1.1 0-2-.9-2-2v-.75" />
  </svg>
)

/** « Premier niveau » : tableaux posés les uns sur les autres, rangés nulle part */
export const IconLayers = (p: P) => (
  <svg {...base(p)}>
    <path d="M8 2.5 14 5.5 8 8.5 2 5.5z" />
    <path d="M2 8.25 8 11.25 14 8.25" />
    <path d="M2 10.75 8 13.75 14 10.75" />
  </svg>
)

export const IconBoard = (p: P) => (
  <svg {...base(p)}>
    <rect x="2" y="2.5" width="12" height="11" rx="2.5" />
    <circle cx="5.5" cy="6" r=".5" fill="currentColor" />
    <circle cx="8" cy="6" r=".5" fill="currentColor" />
    <circle cx="10.5" cy="6" r=".5" fill="currentColor" />
    <circle cx="5.5" cy="8.5" r=".5" fill="currentColor" />
    <circle cx="8" cy="8.5" r=".5" fill="currentColor" />
    <circle cx="10.5" cy="8.5" r=".5" fill="currentColor" />
  </svg>
)
