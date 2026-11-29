// Version en ligne (Supabase) : comptes, tableaux enregistrés en ligne et partagés,
// modifications et curseurs en direct (Realtime), fichiers (Storage).
// Tout reste aussi enregistré sur l'appareil, pour s'ouvrir vite et marcher hors connexion.

import { createClient, type RealtimeChannel, type SupabaseClient, type User } from '@supabase/supabase-js'
import { setRemoteBlobFetcher } from './blobs'
import {
  INDEX_KEY,
  boardHooks,
  boardKey,
  flushBoard,
  loadBoardRecord,
  newBoardId,
  removeBoardsLocally,
  switchBoard,
  type BoardRecord,
  type IndexRecord,
} from './boards'
import { SUPABASE_KEY, SUPABASE_URL } from './config'
import { ANON_DB, blobGet, blobPut, deleteDatabase, kvDelete, kvGet, kvSet, useDatabase } from './db'
import { showToast, useBoard, type Account } from './store'
import type { BoardData, BoardMeta, BoardNode, Label, Link } from './types'
import { colorFor, uid } from './utils'

const get = useBoard.getState
const set = useBoard.setState

export const cloudEnabled = !!(SUPABASE_URL && SUPABASE_KEY)

let sb: SupabaseClient | null = null
function client(): SupabaseClient | null {
  if (!cloudEnabled) return null
  sb ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'tableau-auth' },
  })
  return sb
}

const userDb = (id: string) => `tableau-blanc-${id}`
const clientId = uid() + uid() // cet onglet
const JOIN_KEY = 'tableau:join'
const IMPORT_KEY = 'tableau:import'

function toAccount(u: User): Account {
  const email = u.email ?? ''
  const base = email.split('@')[0] || 'Moi'
  const chosen = (u.user_metadata as { name?: string } | undefined)?.name?.trim()
  return { id: u.id, email, name: chosen || base.charAt(0).toUpperCase() + base.slice(1), color: colorFor(u.id) }
}

function frenchError(msg: string) {
  if (/invalid login credentials/i.test(msg)) return 'E-mail ou mot de passe incorrect.'
  if (/already registered|already been registered/i.test(msg)) return 'Un compte existe déjà avec cet e-mail.'
  if (/at least 6|password should be/i.test(msg)) return 'Le mot de passe doit contenir au moins 6 caractères.'
  if (/email not confirmed/i.test(msg)) return 'Adresse e-mail pas encore confirmée.'
  if (/invalid.*email|email.*invalid/i.test(msg)) return 'Adresse e-mail invalide.'
  if (/rate limit|too many/i.test(msg)) return 'Trop de tentatives : réessayez dans quelques minutes.'
  if (/fetch|network/i.test(msg)) return 'Pas de connexion internet.'
  return msg
}

// ---------- Connexion ----------

/** Au démarrage : s'il y a une session, on travaille dans la base locale du compte. */
export async function initCloud() {
  const c = client()
  if (!c) return
  const m = location.hash.match(/rejoindre=([\w-]+)/)
  if (m) {
    sessionStorage.setItem(JOIN_KEY, m[1])
    history.replaceState(null, '', location.pathname + location.search)
  }
  const { data } = await c.auth.getSession()
  const user = data.session?.user
  if (!user) {
    if (sessionStorage.getItem(JOIN_KEY))
      set({ authOpen: 'login', authMessage: 'Connectez-vous (ou créez un compte) pour rejoindre le tableau partagé.' })
    return
  }
  useDatabase(userDb(user.id))
  set({ account: toAccount(user), sync: 'syncing' })
  await importAnonymousBoards().catch((e) => console.error(e))
  await bootstrapIndex().catch((e) => console.error(e))
}

export async function signIn(email: string, password: string, mode: 'login' | 'signup', name = ''): Promise<string | null> {
  const c = client()
  if (!c) return 'La version en ligne n’est pas configurée.'
  const res =
    mode === 'login'
      ? await c.auth.signInWithPassword({ email, password })
      : await c.auth.signUp({ email, password, options: { data: { name: name.trim() } } })
  if (res.error) return frenchError(res.error.message)
  if (!res.data.session) return 'Compte créé : confirmez votre adresse avec le lien reçu par e-mail, puis connectez-vous.'
  await afterLogin()
  return null
}

async function afterLogin() {
  await flushBoard()
  const s = get()
  const withContent = s.boards.filter((b) => (b.id === s.boardId ? Object.keys(s.data.nodes).length > 0 : b.count > 0))
  const reload = () => window.setTimeout(() => location.reload(), 150)
  if (!withContent.length) return reload()
  set({
    authOpen: false,
    dialog: {
      title: 'Ajouter vos tableaux à votre compte ?',
      message:
        withContent.length === 1
          ? 'Un tableau est enregistré sur cet appareil. Voulez-vous le retrouver dans votre compte, sur tous vos appareils ?'
          : `${withContent.length} tableaux sont enregistrés sur cet appareil. Voulez-vous les retrouver dans votre compte, sur tous vos appareils ?`,
      confirmLabel: 'Ajouter',
      cancelLabel: 'Non merci',
      onConfirm: () => {
        sessionStorage.setItem(IMPORT_KEY, '1')
        reload()
      },
      onCancel: reload,
    },
  })
}

export async function signOut() {
  const c = client()
  const acc = get().account
  if (!c || !acc) return
  set({ sync: 'syncing' })
  await flushBoard()
  await flushAll()
  await c.auth.signOut()
  await deleteDatabase(userDb(acc.id))
  location.reload()
}

/** Copie les tableaux de l'appareil (hors connexion) dans le compte, si demandé. */
async function importAnonymousBoards() {
  if (sessionStorage.getItem(IMPORT_KEY) !== '1') return
  sessionStorage.removeItem(IMPORT_KEY)
  const anon = await kvGet<IndexRecord>(INDEX_KEY, ANON_DB)
  if (!anon?.boards?.length) return
  const mine = (await kvGet<IndexRecord>(INDEX_KEY)) ?? { boards: [], currentId: '' }
  const have = new Set(mine.boards.map((b) => b.id))
  for (const meta of anon.boards) {
    if (have.has(meta.id)) continue
    const rec = await kvGet<BoardRecord>(boardKey(meta.id), ANON_DB)
    if (!rec || (!Object.keys(rec.data.nodes).length && !rec.data.title)) continue
    await kvSet(boardKey(meta.id), rec)
    for (const n of Object.values(rec.data.nodes)) {
      if (n.kind !== 'file') continue
      const b = await blobGet(n.blobId, ANON_DB)
      if (b) await blobPut(n.blobId, b)
    }
    mine.boards.push({ ...meta, cloud: false, owner: undefined, shared: false })
  }
  if (!mine.currentId && mine.boards[0]) mine.currentId = mine.boards[0].id
  await kvSet(INDEX_KEY, mine)
}

interface Row {
  id: string
  title: string
  icon: string
  owner: string
  share_code: string | null
  created_at: string
  updated_at: string
}

const rowToMeta = (r: Row): BoardMeta => ({
  id: r.id,
  title: r.title,
  icon: r.icon,
  createdAt: Date.parse(r.created_at),
  updatedAt: Date.parse(r.updated_at),
  count: 0,
  cloud: true,
  owner: r.owner,
  shared: !!r.share_code,
})

async function fetchRows(): Promise<Row[]> {
  const { data, error } = await client()!
    .from('boards')
    .select('id,title,icon,owner,share_code,created_at,updated_at')
    .order('updated_at', { ascending: false })
  if (error) throw error
  return data as Row[]
}

/** Nouvel appareil : la liste des tableaux vient d'abord du compte. */
async function bootstrapIndex() {
  const existing = await kvGet<IndexRecord>(INDEX_KEY)
  if (existing?.boards?.length) return
  const rows = await fetchRows()
  if (!rows.length) return
  const boards = rows.map(rowToMeta)
  await kvSet(INDEX_KEY, { boards, currentId: boards[0].id })
}

// ---------- Modifications : différences, envoi, réception ----------

interface Patch {
  nodes: Record<string, BoardNode>
  deleted: string[]
  links: Record<string, Link>
  deletedLinks: string[]
  title?: string
}

const emptyPatch = (): Patch => ({ nodes: {}, deleted: [], links: {}, deletedLinks: [] })

function diff(a: BoardData, b: BoardData): Patch | null {
  const p = emptyPatch()
  let changed = false
  for (const id in b.nodes) if (a.nodes[id] !== b.nodes[id]) ((p.nodes[id] = b.nodes[id]), (changed = true))
  for (const id in a.nodes) if (!(id in b.nodes)) (p.deleted.push(id), (changed = true))
  for (const id in b.links) if (a.links[id] !== b.links[id]) ((p.links[id] = b.links[id]), (changed = true))
  for (const id in a.links) if (!(id in b.links)) (p.deletedLinks.push(id), (changed = true))
  if (a.title !== b.title) ((p.title = b.title), (changed = true))
  return changed ? p : null
}

function merge(a: Patch | undefined, b: Patch): Patch {
  if (!a) return { nodes: { ...b.nodes }, deleted: [...b.deleted], links: { ...b.links }, deletedLinks: [...b.deletedLinks], title: b.title }
  const nodes = { ...a.nodes }
  const deleted = new Set(a.deleted)
  for (const id of b.deleted) (deleted.add(id), delete nodes[id])
  for (const id in b.nodes) ((nodes[id] = b.nodes[id]), deleted.delete(id))
  const links = { ...a.links }
  const deletedLinks = new Set(a.deletedLinks)
  for (const id of b.deletedLinks) (deletedLinks.add(id), delete links[id])
  for (const id in b.links) ((links[id] = b.links[id]), deletedLinks.delete(id))
  return { nodes, deleted: [...deleted], links, deletedLinks: [...deletedLinks], title: b.title ?? a.title }
}

let channel: RealtimeChannel | null = null
let channelBoard = ''
let lastData: BoardData | null = null
let lastBoard = ''
let applyingRemote = false
let outChain: Promise<unknown> = Promise.resolve()

function watchLocalChanges() {
  lastData = get().data
  lastBoard = get().boardId
  useBoard.subscribe((s) => {
    if (s.boardId !== lastBoard) {
      // Le tableau quitté n'a plus d'« Annuler » : ses fichiers supprimés peuvent partir
      const left = lastBoard
      window.setTimeout(() => cleanFilesOf(left).catch(() => {}), 1500)
      lastBoard = s.boardId
      lastData = s.data
      return
    }
    if (s.data === lastData) return
    const prev = lastData
    lastData = s.data
    if (applyingRemote || !prev) return
    const p = diff(prev, s.data)
    if (!p) return
    const boardId = s.boardId
    if (p.deleted.some((id) => prev.nodes[id]?.kind === 'file')) cleanFilesSoon(boardId)
    // Les nouveaux fichiers sont envoyés avant d'annoncer la modification aux autres
    const files = Object.values(p.nodes).filter((n): n is Extract<BoardNode, { kind: 'file' }> => n.kind === 'file')
    outChain = outChain
      .then(() => Promise.all(files.map((n) => ensureUploaded(boardId, n.blobId))))
      .catch(() => {})
      .then(() => {
        queueBroadcast(boardId, p)
        queueDb(boardId, p)
      })
  })
}

// Diffusion en direct (au plus toutes les 50 ms)
let outPatch: Patch | null = null
let outBoard = ''
let outTimer: number | undefined

function queueBroadcast(boardId: string, p: Patch) {
  if (outBoard !== boardId) outPatch = null
  outBoard = boardId
  outPatch = merge(outPatch ?? undefined, p)
  if (outTimer === undefined) outTimer = window.setTimeout(sendBroadcast, 50)
}

function sendBroadcast() {
  outTimer = undefined
  const p = outPatch
  outPatch = null
  if (!p || !channel || channelBoard !== outBoard) return
  channel.send({ type: 'broadcast', event: 'patch', payload: { ...p, board: outBoard } }).catch(() => {})
}

function applyRemotePatch(p: Patch & { board: string }) {
  const s = get()
  if (p.board !== s.boardId) return
  const nodes = { ...s.data.nodes }
  const links = { ...s.data.links }
  const moving: Record<string, true> = {}
  for (const id of p.deleted ?? []) delete nodes[id]
  for (const id in p.nodes ?? {}) {
    const old = nodes[id]
    if (old && (old.x !== p.nodes[id].x || old.y !== p.nodes[id].y)) moving[id] = true
    nodes[id] = p.nodes[id]
  }
  for (const id of p.deletedLinks ?? []) delete links[id]
  Object.assign(links, p.links ?? {})
  applyingRemote = true
  set({
    data: { title: p.title ?? s.data.title, nodes, links },
    remoteMoving: Object.keys(moving).length ? { ...s.remoteMoving, ...moving } : s.remoteMoving,
  })
  applyingRemote = false
  clearMovingSoon()
}

let movingTimer: number | undefined
function clearMovingSoon() {
  window.clearTimeout(movingTimer)
  movingTimer = window.setTimeout(() => set({ remoteMoving: {} }), 500)
}

// Enregistrement en ligne : modifications regroupées, envoyées après une courte pause
const pendingDb = new Map<string, Patch>()
let dbTimer: number | undefined
let firstPendingAt = 0
let retryTimer: number | undefined

function savePending() {
  kvSet('cloud-pending', Object.fromEntries(pendingDb)).catch(() => {})
}

function queueDb(boardId: string, p: Patch) {
  pendingDb.set(boardId, merge(pendingDb.get(boardId), p))
  savePending()
  if (!firstPendingAt) firstPendingAt = Date.now()
  window.clearTimeout(dbTimer)
  dbTimer = window.setTimeout(() => flushAll(), Date.now() - firstPendingAt > 3000 ? 0 : 700)
}

let flushing: Promise<void> | null = null

export async function flushAll(): Promise<void> {
  const c = client()
  if (!c || !get().account) return
  while (flushing) await flushing
  if (!pendingDb.size) return
  flushing = (async () => {
    firstPendingAt = 0
    const keep = new Map<string, Patch>()
    let failed = false
    for (const [boardId, p] of [...pendingDb]) {
      pendingDb.delete(boardId)
      const meta = get().boards.find((b) => b.id === boardId)
      if (!meta) continue
      if (!meta.cloud || failed) {
        keep.set(boardId, p)
        continue
      }
      set({ sync: 'syncing' })
      const { error } = await c.rpc('patch_board', {
        p_id: boardId,
        p_nodes: p.nodes,
        p_deleted: p.deleted,
        p_links: p.links,
        p_deleted_links: p.deletedLinks,
        p_title: p.title ?? null,
      })
      if (error) {
        console.error(error)
        failed = true
        keep.set(boardId, p)
      }
    }
    for (const [id, p] of keep) pendingDb.set(id, merge(p, pendingDb.get(id) ?? emptyPatch()))
    savePending()
    if (failed) {
      set({ sync: navigator.onLine ? 'error' : 'offline' })
      window.clearTimeout(retryTimer)
      retryTimer = window.setTimeout(() => flushAll(), 8000)
    } else set({ sync: 'ok' })
  })()
  await flushing
  flushing = null
}

// ---------- Fichiers ----------

let uploaded: Set<string> | null = null
let tooBigWarned = false

async function uploadedSet() {
  uploaded ??= new Set((await kvGet<string[]>('cloud-uploaded')) ?? [])
  return uploaded
}

async function ensureUploaded(boardId: string, blobId: string) {
  const c = client()
  if (!c) return
  const done = await uploadedSet()
  const key = `${boardId}/${blobId}`
  if (done.has(key)) return
  const blob = await blobGet(blobId)
  if (!blob) return
  const { error } = await c.storage.from('files').upload(key, blob, { upsert: true, contentType: blob.type || 'application/octet-stream' })
  if (error) {
    if (/size|large|413/i.test(error.message) && !tooBigWarned) {
      tooBigWarned = true
      showToast('Fichier trop volumineux pour être mis en ligne (50 Mo maximum)')
    }
    return
  }
  done.add(key)
  kvSet('cloud-uploaded', [...done]).catch(() => {})
  refreshStorageSoon()
}

async function downloadBlob(blobId: string): Promise<Blob | null> {
  const c = client()
  const boardId = get().boardId
  if (!c || !get().account) return null
  const { data, error } = await c.storage.from('files').download(`${boardId}/${blobId}`)
  if (error || !data) return null
  ;(await uploadedSet()).add(`${boardId}/${blobId}`)
  return data
}

// ---------- Fichiers qui ne servent plus : on libère la place en ligne ----------

/** Un fichier en ligne sans élément depuis ce temps est oublié (envoyé par un autre, jamais posé…) */
const ORPHAN_AGE = 10 * 60_000

function blobsOf(d: BoardData | null | undefined, into: Set<string>) {
  for (const n of Object.values(d?.nodes ?? {})) if (n.kind === 'file') into.add(n.blobId)
}

/**
 * Supprime en ligne les fichiers d'un tableau qu'aucun élément n'utilise plus.
 * On garde ceux qu'« Annuler » pourrait faire revenir, sauf s'ils sont aussi sur cet appareil
 * (ils seraient alors renvoyés en ligne). Un fichier tout juste envoyé par quelqu'un d'autre
 * (son élément n'est peut-être pas encore arrivé) attend 10 minutes.
 */
async function cleanFilesOf(boardId: string): Promise<void> {
  const c = client()
  const meta = get().boards.find((b) => b.id === boardId)
  if (!c || !get().account || !meta?.cloud) return
  const { data: files, error } = await c.storage.from('files').list(boardId, { limit: 1000 })
  if (error || !files?.length) return
  const { data: row, error: rowError } = await c.from('boards').select('data').eq('id', boardId).maybeSingle()
  if (rowError || !row) return
  const s = get()
  const open = s.boardId === boardId
  // modifications pas encore enregistrées en ligne d'un tableau fermé : on attend
  if (!open && pendingDb.has(boardId)) return
  const used = new Set<string>()
  blobsOf(row.data as BoardData, used)
  blobsOf(s.otherBoards[boardId]?.data, used)
  if (open) {
    blobsOf(s.data, used)
    s.future.forEach((d) => blobsOf(d, used))
    const undoable = new Set<string>()
    s.past.forEach((d) => blobsOf(d, undoable))
    for (const id of undoable) if (!used.has(id) && !(await blobGet(id))) used.add(id)
  }
  const done = await uploadedSet()
  const now = Date.now()
  const orphans = files.filter((f) => {
    if (!f.id || used.has(f.name)) return false
    const age = now - Date.parse(f.created_at ?? f.updated_at ?? '')
    return done.has(`${boardId}/${f.name}`) || age > ORPHAN_AGE
  })
  if (!orphans.length) return
  const { error: removeError } = await c.storage.from('files').remove(orphans.map((f) => `${boardId}/${f.name}`))
  if (removeError) return console.error(removeError)
  // Si « Annuler » fait revenir l'un d'eux, il sera renvoyé en ligne
  orphans.forEach((f) => done.delete(`${boardId}/${f.name}`))
  kvSet('cloud-uploaded', [...done]).catch(() => {})
  refreshStorageSoon(300)
}

let cleanTimer: number | undefined
function cleanFilesSoon(boardId: string) {
  window.clearTimeout(cleanTimer)
  // après l'enregistrement en ligne de la suppression
  cleanTimer = window.setTimeout(() => {
    flushAll()
      .then(() => cleanFilesOf(boardId))
      .catch(() => {})
  }, 2500)
}

/** Au démarrage : la place des fichiers supprimés avant (autres appareils, anciennes versions) */
async function cleanAllFiles() {
  for (const b of get().boards.filter((x) => x.cloud).slice(0, 40)) await cleanFilesOf(b.id).catch(() => {})
}

async function uploadFilesOf(boardId: string, data: BoardData) {
  for (const n of Object.values(data.nodes)) if (n.kind === 'file') await ensureUploaded(boardId, n.blobId)
}

// ---------- Tableaux en ligne ----------

async function rekeyBoard(oldId: string, newId: string) {
  const rec = await loadBoardRecord(oldId)
  if (rec) await kvSet(boardKey(newId), rec)
  await kvDelete(boardKey(oldId))
  set((s) => ({ boards: s.boards.map((b) => (b.id === oldId ? { ...b, id: newId } : b)), boardId: s.boardId === oldId ? newId : s.boardId }))
}

async function createRemote(meta: BoardMeta) {
  const c = client()
  const me = get().account?.id
  if (!c || !me) return
  await flushBoard()
  const rec = await loadBoardRecord(meta.id)
  const data = rec?.data ?? { title: meta.title, nodes: {}, links: {} }
  let id = meta.id
  let { error } = await c.from('boards').insert({ id, title: data.title, icon: meta.icon, data })
  if (error?.code === '23505') {
    const { data: mine } = await c.from('boards').select('id').eq('id', id).maybeSingle()
    if (mine) error = null // déjà en ligne (envoi précédent interrompu)
    else {
      id = newBoardId() // identifiant déjà pris par quelqu'un d'autre
      await rekeyBoard(meta.id, id)
      ;({ error } = await c.from('boards').insert({ id, title: data.title, icon: meta.icon, data }))
    }
  }
  if (error) throw error
  set((s) => ({ boards: s.boards.map((b) => (b.id === id ? { ...b, cloud: true, owner: me } : b)) }))
  // les fichiers après la création : l'accès au dossier du tableau en dépend
  await uploadFilesOf(id, data)
  if (get().boardId === id) openBoard(id).catch(() => {})
  flushAll()
}

async function refreshBoards() {
  const rows = await fetchRows()
  const remote = new Map(rows.map((r) => [r.id, r]))
  const s = get()
  const known = new Set(s.boards.map((b) => b.id))
  const boards = s.boards.map((b) => {
    const r = remote.get(b.id)
    if (!r) return b
    return { ...b, title: b.id === s.boardId ? s.data.title : r.title, icon: r.icon, owner: r.owner, shared: !!r.share_code, cloud: true }
  })
  for (const r of rows) if (!known.has(r.id)) boards.push(rowToMeta(r))
  set({ boards })
  // supprimés ailleurs, ou accès retiré
  const removed = s.boards.filter((b) => b.cloud && !remote.has(b.id)).map((b) => b.id)
  if (removed.length) await removeBoardsLocally(removed)
  // créés sur cet appareil et pas encore en ligne
  for (const b of get().boards.filter((x) => !x.cloud)) await createRemote(b).catch((e) => console.error(e))
}

function normalizeData(d: Partial<BoardData> | null, title: string): BoardData {
  return { title: d?.title ?? title, nodes: d?.nodes ?? {}, links: d?.links ?? {} }
}

/** Ouvre un tableau : version la plus récente + abonnement au temps réel. */
async function openBoard(id: string) {
  const c = client()
  if (!c) return
  if (channel) {
    const old = channel
    channel = null
    channelBoard = ''
    await c.removeChannel(old)
  }
  set({ peers: [], cursors: {} })
  await syncWatchChannels()
  const meta = get().boards.find((b) => b.id === id)
  if (!meta?.cloud) return
  await flushAll()
  const { data: row, error } = await c.from('boards').select('data,title').eq('id', id).maybeSingle()
  if (error) throw error
  if (!row || get().boardId !== id) return
  if (!pendingDb.has(id)) {
    applyingRemote = true
    set({ data: normalizeData(row.data, row.title), past: [], future: [] })
    applyingRemote = false
  }
  subscribe(id)
}

function subscribe(id: string) {
  const c = client()!
  const acc = get().account!
  const ch = c.channel(`board:${id}`, {
    config: { private: true, broadcast: { self: false }, presence: { key: clientId } },
  })
  ch.on('broadcast', { event: 'patch' }, ({ payload }) => applyRemotePatch(payload as Patch & { board: string }))
  ch.on('broadcast', { event: 'cursor' }, ({ payload }) => onCursor(payload as CursorMsg))
  ch.on('presence', { event: 'sync' }, () => {
    const keys = new Set(Object.keys(ch.presenceState()))
    set((s) => ({ cursors: Object.fromEntries(Object.entries(s.cursors).filter(([k]) => keys.has(k))) }))
    recomputeOnline()
  })
  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') ch.track({ id: acc.id, name: acc.name, color: acc.color }).catch(() => {})
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('Temps réel indisponible :', status)
  })
  channel = ch
  channelBoard = id
}

// ---------- Qui est en ligne (sur tous les tableaux partagés) ----------

/** Tableaux partagés autres que celui ouvert : on écoute qui y est et ce qui s'y passe. */
const watchChannels = new Map<string, RealtimeChannel>()
const MAX_WATCHED = 20

function presenceOf(ch: RealtimeChannel, boardId: string) {
  const state = ch.presenceState<{ id: string; name: string; color: string }>()
  return Object.entries(state)
    .filter(([key]) => key !== clientId)
    .map(([key, metas]) => ({ key, boardId, id: metas[0].id, name: metas[0].name, color: metas[0].color }))
}

function recomputeOnline() {
  const me = get().account?.id
  const all = [...(channel ? presenceOf(channel, channelBoard) : []), ...[...watchChannels].flatMap(([b, ch]) => presenceOf(ch, b))]
  const seen = new Set<string>()
  const online = all.filter((p) => p.id !== me && !seen.has(p.id) && seen.add(p.id))
  set({ online, peers: online.filter((p) => p.boardId === channelBoard) })
}

async function syncWatchChannels() {
  const c = client()
  const me = get().account?.id
  if (!c || !me) return
  const current = get().boardId
  const wanted = new Set(
    get()
      .boards.filter((b) => b.cloud && b.id !== current && (b.shared || (b.owner && b.owner !== me)))
      .slice(0, MAX_WATCHED)
      .map((b) => b.id),
  )
  for (const [id, ch] of [...watchChannels]) {
    if (wanted.has(id)) continue
    watchChannels.delete(id)
    await c.removeChannel(ch)
  }
  for (const id of wanted) {
    if (watchChannels.has(id)) continue
    const ch = c.channel(`board:${id}`, { config: { private: true, broadcast: { self: false }, presence: { key: clientId } } })
    ch.on('presence', { event: 'sync' }, recomputeOnline)
    ch.on('broadcast', { event: 'patch' }, ({ payload }) => applyPatchElsewhere(id, payload as Patch))
    ch.subscribe()
    watchChannels.set(id, ch)
  }
  recomputeOnline()
}

/** Modification faite sur un autre tableau partagé : on garde sa copie à jour (pour les commentaires non lus). */
function applyPatchElsewhere(boardId: string, p: Patch) {
  const other = get().otherBoards[boardId]
  if (!other) return
  const nodes = { ...other.data.nodes }
  for (const id of p.deleted ?? []) delete nodes[id]
  Object.assign(nodes, p.nodes ?? {})
  const links = { ...other.data.links }
  for (const id of p.deletedLinks ?? []) delete links[id]
  Object.assign(links, p.links ?? {})
  const title = p.title ?? other.data.title
  set((s) => ({ otherBoards: { ...s.otherBoards, [boardId]: { title, data: { title, nodes, links } } } }))
}

/** Contenu de tous ses tableaux (pour la cloche des commentaires). */
async function refreshOtherBoards() {
  const c = client()
  if (!c || !get().account) return
  const { data, error } = await c.from('boards').select('id,title,data')
  if (error || !data) return
  const map: Record<string, { title: string; data: BoardData }> = {}
  for (const r of data as { id: string; title: string; data: BoardData }[]) map[r.id] = { title: r.title, data: normalizeData(r.data, r.title) }
  set({ otherBoards: map })
}

// ---------- Curseurs des autres ----------

interface CursorMsg {
  key: string
  x: number | null
  y: number | null
  name: string
  color: string
}

function onCursor(m: CursorMsg) {
  set((s) => {
    const cursors = { ...s.cursors }
    if (m.x === null || m.y === null) delete cursors[m.key]
    else cursors[m.key] = { x: m.x, y: m.y, name: m.name, color: m.color, t: Date.now() }
    return { cursors }
  })
}

let cursorTimer: number | undefined
let cursorPos: { x: number | null; y: number | null } | null = null

export function sendCursor(x: number | null, y: number | null) {
  if (!channel) return
  cursorPos = { x, y }
  if (cursorTimer !== undefined) return
  cursorTimer = window.setTimeout(() => {
    cursorTimer = undefined
    const acc = get().account
    if (!channel || !acc || !cursorPos) return
    channel
      .send({ type: 'broadcast', event: 'cursor', payload: { key: clientId, ...cursorPos, name: acc.name, color: acc.color } })
      .catch(() => {})
  }, 60)
}

// ---------- Étiquettes ----------

let applyingLabels = false
let labelsTimer: number | undefined

async function syncLabels() {
  const c = client()!
  const { data: row, error } = await c.from('settings').select('labels,updated_at').maybeSingle()
  if (error) throw error
  const localTs = (await kvGet<number>('labels-ts')) ?? 0
  const remoteTs = row ? Date.parse(row.updated_at) : 0
  if (row && remoteTs > localTs) {
    applyingLabels = true
    set({ labels: row.labels as Label[] })
    applyingLabels = false
    await kvSet('labels-ts', remoteTs)
  } else if (!row || localTs > remoteTs) await pushLabels()
}

async function pushLabels() {
  const c = client()
  const acc = get().account
  if (!c || !acc) return
  const ts = Date.now()
  await kvSet('labels-ts', ts)
  const { error } = await c.from('settings').upsert({ user_id: acc.id, labels: get().labels, updated_at: new Date(ts).toISOString() })
  if (error) console.error(error)
}

// ---------- Partage ----------

function randomCode() {
  const a = new Uint8Array(18)
  crypto.getRandomValues(a)
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Adresse publique : un lien créé dans l'app du Mac (localhost) doit marcher chez les autres */
const PUBLIC_URL = 'https://antoineblld.github.io/projet_smart/'
const onThisMacOnly = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)

export const shareUrl = (code: string) => `${onThisMacOnly ? PUBLIC_URL : location.origin + location.pathname}#rejoindre=${code}`

/** Code d'un lien de partage collé (le lien entier, ou le code seul) */
export function shareCodeOf(text: string): string | null {
  const t = text.trim()
  const m = t.match(/rejoindre=([\w-]+)/)
  if (m) return m[1]
  return /^[\w-]{16,}$/.test(t) ? t : null
}

/** Rejoindre avec un lien collé dans l'app (installée, elle n'a pas de barre d'adresse) */
export async function joinWithLink(text: string) {
  const code = shareCodeOf(text)
  if (!code) return showToast('Ce n’est pas un lien de partage de Tableau')
  sessionStorage.setItem(JOIN_KEY, code)
  // Pas connecté : on se connecte d'abord, le tableau est rejoint juste après
  if (!get().account) {
    set({ authOpen: 'login', authMessage: 'Connectez-vous (ou créez un compte) pour rejoindre le tableau partagé.' })
    return
  }
  await handleJoin()
}

export async function getShareCode(boardId: string): Promise<string | null> {
  const { data } = await client()!.from('boards').select('share_code').eq('id', boardId).maybeSingle()
  return (data?.share_code as string | null) ?? null
}

export async function setSharing(boardId: string, on: boolean): Promise<string | null> {
  const code = on ? randomCode() : null
  const { error } = await client()!.from('boards').update({ share_code: code }).eq('id', boardId)
  if (error) {
    showToast('Impossible de modifier le partage')
    return null
  }
  set((s) => ({ boards: s.boards.map((b) => (b.id === boardId ? { ...b, shared: on } : b)) }))
  syncWatchChannels()
  return code
}

async function handleJoin(): Promise<boolean> {
  const code = sessionStorage.getItem(JOIN_KEY)
  if (!code) return false
  sessionStorage.removeItem(JOIN_KEY)
  const { data: id, error } = await client()!.rpc('join_board', { p_code: code })
  if (error || !id) {
    showToast('Lien de partage invalide ou désactivé')
    return false
  }
  await refreshBoards()
  await switchBoard(id as string)
  showToast(`Vous avez rejoint « ${get().data.title || 'Sans titre'} »`)
  return true
}

// ---------- Démarrage de la synchronisation ----------

function installHooks() {
  boardHooks.created = (meta) => {
    createRemote(meta).catch((e) => {
      console.error(e)
      set({ sync: navigator.onLine ? 'error' : 'offline' })
    })
  }
  boardHooks.metaChanged = (meta, changes) => {
    if (!meta.cloud) return
    if (changes.title !== undefined) queueDb(meta.id, { ...emptyPatch(), title: changes.title })
    if (changes.icon !== undefined)
      client()!
        .from('boards')
        .update({ icon: changes.icon })
        .eq('id', meta.id)
        .then(({ error }) => error && console.error(error))
  }
  boardHooks.deleted = async (metas) => {
    const c = client()!
    const me = get().account!.id
    for (const m of metas) {
      pendingDb.delete(m.id)
      if (!m.cloud) continue
      if (m.owner && m.owner !== me) {
        await c.from('board_members').delete().eq('board_id', m.id).eq('user_id', me)
        continue
      }
      // d'abord les fichiers (ensuite l'accès disparaît avec le tableau)
      const { data: files } = await c.storage.from('files').list(m.id, { limit: 1000 })
      if (files?.length) await c.storage.from('files').remove(files.map((f) => `${m.id}/${f.name}`))
      const { error } = await c.from('boards').delete().eq('id', m.id)
      if (error) {
        console.error(error)
        showToast('Suppression en ligne impossible')
      }
    }
    savePending()
  }
  boardHooks.edited = (id, change) => {
    // Tableau pas encore en ligne (tout juste créé) : la modification part dès qu'il y est
    const p: Patch = { nodes: change.nodes, deleted: change.deleted, links: change.links, deletedLinks: change.deletedLinks }
    queueDb(id, p)
    // Ceux qui ont ce tableau ouvert le voient tout de suite
    watchChannels.get(id)?.send({ type: 'broadcast', event: 'patch', payload: { ...p, board: id } }).catch(() => {})
  }
  boardHooks.opened = (id) => {
    openBoard(id).catch((e) => {
      console.error(e)
      set({ sync: navigator.onLine ? 'error' : 'offline' })
    })
  }
}

let started = false
let hiddenAt = 0

export async function startSync() {
  const c = client()
  if (!c || !get().account || started) return
  started = true
  setRemoteBlobFetcher(downloadBlob)
  installHooks()
  watchLocalChanges()
  useBoard.subscribe((s, prev) => {
    if (s.labels !== prev.labels && !applyingLabels) {
      window.clearTimeout(labelsTimer)
      labelsTimer = window.setTimeout(pushLabels, 800)
    }
  })
  const saved = await kvGet<Record<string, Patch>>('cloud-pending')
  if (saved) for (const [id, p] of Object.entries(saved)) pendingDb.set(id, p)

  c.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') location.reload()
    else if (session) c.realtime.setAuth(session.access_token)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      flushAll()
    } else if (Date.now() - hiddenAt > 30_000) {
      refreshBoards()
        .then(() => openBoard(get().boardId))
        .then(() => refreshOtherBoards())
        .catch(() => {})
    }
  })
  window.addEventListener('online', () => {
    flushAll()
    openBoard(get().boardId).catch(() => {})
  })
  window.addEventListener('offline', () => set({ sync: 'offline' }))

  try {
    const { data } = await c.auth.getSession()
    if (data.session) await c.realtime.setAuth(data.session.access_token)
    await flushAll()
    await syncLabels()
    await refreshBoards()
    const joined = await handleJoin()
    if (!joined) await openBoard(get().boardId)
    refreshOtherBoards()
      .then(() => refreshStorage())
      .then(() => window.setTimeout(() => cleanAllFiles().catch(() => {}), 5000))
    set({ sync: pendingDb.size ? 'syncing' : 'ok' })
  } catch (e) {
    console.error(e)
    set({ sync: navigator.onLine ? 'error' : 'offline' })
  }
}

/** Change le nom affiché (aux autres, sur les commentaires, les curseurs…). */
export async function updateName(name: string): Promise<string | null> {
  const c = client()
  const acc = get().account
  const clean = name.trim().slice(0, 40)
  if (!c || !acc || !clean) return null
  const { error } = await c.auth.updateUser({ data: { name: clean } })
  if (error) return frenchError(error.message)
  set({ account: { ...acc, name: clean } })
  channel?.track({ id: acc.id, name: clean, color: acc.color }).catch(() => {})
  return null
}

// ---------- Jauge de stockage ----------

let storageTimer: number | undefined

/** Espace utilisé : fichiers en ligne (projet et mes tableaux) et stockage de l'app sur l'appareil. */
export async function refreshStorage() {
  const device = navigator.storage?.estimate
    ? await navigator.storage
        .estimate()
        .then((e) => ({ usage: e.usage ?? 0, quota: e.quota ?? 0 }))
        .catch(() => undefined)
    : undefined
  const c = client()
  const acc = get().account
  if (!c || !acc) return set({ storage: { device } })
  const { data, error } = await c.rpc('storage_usage')
  if (!error && data) {
    const u = data as { total: number; mine: number }
    return set({ storage: { total: Number(u.total), mine: Number(u.mine), device } })
  }
  // Fonction pas encore installée dans la base : estimation à partir des fichiers de mes tableaux
  const st = get()
  const owned = new Set(st.boards.filter((b) => !b.owner || b.owner === acc.id).map((b) => b.id))
  const seen = new Set<string>()
  let mine = 0
  const scan = (d: BoardData) => {
    for (const n of Object.values(d.nodes))
      if (n.kind === 'file' && !seen.has(n.blobId)) {
        seen.add(n.blobId)
        mine += n.size
      }
  }
  if (owned.has(st.boardId)) scan(st.data)
  for (const [id, b] of Object.entries(st.otherBoards)) if (id !== st.boardId && owned.has(id)) scan(b.data)
  set({ storage: { mine, estimated: true, device } })
}

export function refreshStorageSoon(delay = 1500) {
  window.clearTimeout(storageTimer)
  storageTimer = window.setTimeout(() => refreshStorage().catch(() => {}), delay)
}
