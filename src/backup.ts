// Sauvegarde : exporte un ou plusieurs tableaux (avec leurs fichiers) dans un seul fichier, et les réimporte.

import { getBlob, rememberBlob } from './blobs'
import { addBoards, flushBoard, loadBoardRecord, mergeLabels, type BoardRecord } from './boards'
import { blobPut } from './db'
import { showToast, useBoard } from './store'
import type { BoardMeta, Label } from './types'

interface BackupFile {
  format: 'tableau-backup'
  version: 1
  exportedAt: string
  labels: Label[]
  boards: { meta: Omit<BoardMeta, 'id'>; record: BoardRecord }[]
  blobs: Record<string, { type: string; data: string }>
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
}

function base64ToBlob(data: string, type: string) {
  const bin = atob(data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'tableau'

export async function exportBoards(ids: string[]) {
  flushBoard()
  const s = useBoard.getState()
  if (!ids.length) return
  showToast('Préparation de la sauvegarde…')
  const out: BackupFile = { format: 'tableau-backup', version: 1, exportedAt: new Date().toISOString(), labels: s.labels, boards: [], blobs: {} }
  for (const id of ids) {
    const meta = s.boards.find((b) => b.id === id)
    const record = await loadBoardRecord(id)
    if (!meta || !record) continue
    const { id: _omit, ...rest } = meta
    void _omit
    out.boards.push({ meta: { ...rest, title: record.data.title }, record })
    for (const n of Object.values(record.data.nodes)) {
      if (n.kind !== 'file' || out.blobs[n.blobId]) continue
      const blob = await getBlob(n.blobId)
      if (blob) out.blobs[n.blobId] = { type: blob.type, data: await blobToBase64(blob) }
    }
  }
  const name = ids.length === 1 ? safeName(out.boards[0]?.record.data.title || 'Sans titre') : `${ids.length} tableaux`
  const url = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name}.tableau.json`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  showToast(ids.length === 1 ? 'Tableau exporté' : `${ids.length} tableaux exportés`)
}

export async function importBackup(file: File) {
  try {
    const json = JSON.parse(await file.text()) as BackupFile
    if (json?.format !== 'tableau-backup' || !Array.isArray(json.boards)) throw new Error('format')
    for (const [id, b] of Object.entries(json.blobs ?? {})) {
      const blob = base64ToBlob(b.data, b.type)
      await blobPut(id, blob)
      rememberBlob(id, blob)
    }
    mergeLabels(json.labels ?? [])
    const existing = new Set(useBoard.getState().boards.map((b) => b.title))
    await addBoards(
      json.boards.map(({ meta, record }) => {
        const title = existing.has(record.data.title) ? `${record.data.title || 'Sans titre'} (importé)` : record.data.title
        return { meta: { ...meta, title, updatedAt: Date.now() }, record: { ...record, data: { ...record.data, title } } }
      }),
    )
    showToast(json.boards.length === 1 ? 'Tableau importé' : `${json.boards.length} tableaux importés`)
  } catch (e) {
    console.error(e)
    showToast("Ce fichier n'est pas une sauvegarde de Tableau")
  }
}
