// Petit wrapper IndexedDB : l'état du tableau (kv) et le contenu des fichiers (blobs).

const DB_NAME = 'tableau-blanc'
const DB_VERSION = 1

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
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

export const kvGet = <T>(key: string) => run<T | undefined>('kv', 'readonly', (s) => s.get(key))
export const kvSet = (key: string, value: unknown) => run('kv', 'readwrite', (s) => s.put(value, key))

export const blobPut = (id: string, blob: Blob) => run('blobs', 'readwrite', (s) => s.put(blob, id))
export const blobGet = (id: string) => run<Blob | undefined>('blobs', 'readonly', (s) => s.get(id))
export const blobDelete = (id: string) => run('blobs', 'readwrite', (s) => s.delete(id))
export const blobKeys = () => run<IDBValidKey[]>('blobs', 'readonly', (s) => s.getAllKeys())
export const kvDelete = (key: string) => run('kv', 'readwrite', (s) => s.delete(key))
