import type { LifeEntry } from '../types'

const DB_NAME = 'looseleaf_archive_db'
const DB_VERSION = 1
const STORE_NAME = 'archive_meta'
const SNAPSHOT_KEY = 'entries_snapshot_v1'

export interface ArchiveSnapshot {
  entries: LifeEntry[]
  cursor: string | null
  savedAt: number
}

function getIndexedDB(): IDBFactory | null {
  try {
    if (typeof indexedDB !== 'undefined') return indexedDB
  } catch {
    // 隐私模式 / 受限环境
  }
  return null
}

function openArchiveDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDB()
  if (!idb) return Promise.resolve(null)

  return new Promise((resolve) => {
    try {
      const req = idb.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export function mergeArchiveEntries(
  existing: LifeEntry[],
  incoming: LifeEntry[],
  sortFn?: (list: LifeEntry[]) => LifeEntry[],
): LifeEntry[] {
  const map = new Map<number, LifeEntry>()
  for (const item of existing) {
    if (item && item.id) {
      map.set(item.id, item)
    }
  }
  for (const item of incoming) {
    if (!item || !item.id) continue
    if (item.deleted_at) {
      map.delete(item.id)
    } else {
      map.set(item.id, item)
    }
  }
  const merged = Array.from(map.values())
  return sortFn ? sortFn(merged) : merged
}

export async function readArchiveSnapshot(): Promise<ArchiveSnapshot | null> {
  const db = await openArchiveDb()
  if (!db) return null

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(SNAPSHOT_KEY)
      req.onsuccess = () => {
        const val = req.result as Partial<ArchiveSnapshot> | undefined
        if (val && Array.isArray(val.entries)) {
          resolve({
            entries: val.entries,
            cursor: typeof val.cursor === 'string' && val.cursor ? val.cursor : null,
            savedAt: typeof val.savedAt === 'number' ? val.savedAt : Date.now(),
          })
        } else {
          resolve(null)
        }
      }
      req.onerror = () => resolve(null)
      tx.oncomplete = () => db.close()
      tx.onabort = () => db.close()
    } catch {
      try {
        db.close()
      } catch {}
      resolve(null)
    }
  })
}

export async function writeArchiveSnapshot(snapshot: ArchiveSnapshot): Promise<void> {
  const db = await openArchiveDb()
  if (!db) return

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      // Structured Clone 安全：剥离响应式代理
      const plain: ArchiveSnapshot = {
        entries: JSON.parse(JSON.stringify(snapshot.entries)),
        cursor: snapshot.cursor || null,
        savedAt: snapshot.savedAt || Date.now(),
      }
      store.put(plain, SNAPSHOT_KEY)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        resolve()
      }
    } catch {
      try {
        db.close()
      } catch {}
      resolve()
    }
  })
}

export async function clearArchiveDb(): Promise<void> {
  const db = await openArchiveDb()
  if (!db) return

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(SNAPSHOT_KEY)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        resolve()
      }
    } catch {
      try {
        db.close()
      } catch {}
      resolve()
    }
  })
}
