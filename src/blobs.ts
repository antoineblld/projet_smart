import { useEffect, useState } from 'react'
import { blobGet, blobPut } from './db'

// Cache mémoire des fichiers et de leurs URL locales (blob:) pour les aperçus.
const blobCache = new Map<string, Blob>()
const urlCache = new Map<string, string>()
const pending = new Map<string, Promise<Blob | null>>()

// Quand un fichier manque sur cet appareil, on peut le récupérer en ligne (compte connecté)
let remoteFetcher: ((id: string) => Promise<Blob | null>) | null = null

export function setRemoteBlobFetcher(fn: typeof remoteFetcher) {
  remoteFetcher = fn
}

export function rememberBlob(id: string, blob: Blob) {
  blobCache.set(id, blob)
}

export function getBlob(id: string): Promise<Blob | null> {
  const cached = blobCache.get(id)
  if (cached) return Promise.resolve(cached)
  let p = pending.get(id)
  if (!p) {
    p = blobGet(id)
      .then(async (b) => {
        if (!b && remoteFetcher) {
          const remote = await remoteFetcher(id)
          if (remote) {
            b = remote
            blobPut(id, remote).catch(() => {})
          }
        }
        if (b) blobCache.set(id, b)
        return b ?? null
      })
      .catch(() => null)
      .finally(() => pending.delete(id))
    pending.set(id, p)
  }
  return p
}

export function getBlobUrlSync(id: string): string | null {
  const url = urlCache.get(id)
  if (url) return url
  const blob = blobCache.get(id)
  if (!blob) return null
  const created = URL.createObjectURL(blob)
  urlCache.set(id, created)
  return created
}

export async function getBlobUrl(id: string): Promise<string | null> {
  const sync = getBlobUrlSync(id)
  if (sync) return sync
  const blob = await getBlob(id)
  if (!blob) return null
  return getBlobUrlSync(id)
}

export function useBlobUrl(id: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => (id ? getBlobUrlSync(id) : null))
  useEffect(() => {
    if (!id) return
    let alive = true
    const sync = getBlobUrlSync(id)
    if (sync) {
      setUrl(sync)
      return
    }
    getBlobUrl(id).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [id])
  return url
}
