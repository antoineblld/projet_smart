// Petit wrapper IndexedDB : l'état des tableaux (kv) et le contenu des fichiers (blobs).
// Chaque compte connecté a sa propre base locale ; « tableau-blanc » sert hors connexion.

export const ANON_DB = 'tableau-blanc'
const DB_VERSION = 1

let current = ANON_DB
const opened = new Map<string, Promise<IDBDatabase>>()

function openDB(name = current): Promise<IDBDatabase> {
  let p = opened.get(name)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    opened.set(name, p)
  }
  return p
}

/** Choisit la base locale utilisée (avant le chargement de l'app). */
export function useDatabase(name: string) {
  current = name
}

export async function deleteDatabase(name: string) {
  const p = opened.get(name)
  if (p) {
    opened.delete(name)
    ;(await p).close()
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, name = current): Promise<T> {
  return openDB(name).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode)
        const req = fn(tx.objectStore(store))
        tx.oncomplete = () => resolve(req.result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

export const kvGet = <T>(key: string, db?: string) => run<T | undefined>('kv', 'readonly', (s) => s.get(key), db)
export const kvSet = (key: string, value: unknown, db?: string) => run('kv', 'readwrite', (s) => s.put(value, key), db)
export const kvDelete = (key: string, db?: string) => run('kv', 'readwrite', (s) => s.delete(key), db)

export const blobPut = (id: string, blob: Blob, db?: string) => run('blobs', 'readwrite', (s) => s.put(blob, id), db)
export const blobGet = (id: string, db?: string) => run<Blob | undefined>('blobs', 'readonly', (s) => s.get(id), db)
export const blobDelete = (id: string, db?: string) => run('blobs', 'readwrite', (s) => s.delete(id), db)
export const blobKeys = (db?: string) => run<IDBValidKey[]>('blobs', 'readonly', (s) => s.getAllKeys(), db)
