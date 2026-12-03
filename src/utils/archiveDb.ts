import type { LifeEntry, Transaction } from '../types'

const DB_NAME = 'looseleaf_archive_db'
const DB_VERSION = 1
const STORE_NAME = 'archive_meta'
const SNAPSHOT_KEY = 'entries_snapshot_v1'
const TX_SNAPSHOT_KEY = 'transactions_snapshot_v1'

export interface ArchiveSnapshot {
  entries: LifeEntry[]
  cursor: string | null
  savedAt: number
  mediaUrlsRefreshedAt?: number
}

export interface TransactionsSnapshot {
  transactions: Transaction[]
  cursor: string | null
  savedAt: number
}

let cachedFactory: IDBFactory | null = null
let cachedDbPromise: Promise<IDBDatabase | null> | null = null

function getIndexedDB(): IDBFactory | null {
  try {
    if (typeof indexedDB !== 'undefined') return indexedDB
  } catch {
    // 隐私模式 / 受限环境
  }
  return null
}

export async function resetArchiveDbConnection(): Promise<void> {
  const prev = cachedDbPromise
  cachedDbPromise = null
  cachedFactory = null
  if (prev) {
    try {
      const db = await prev
      db?.close()
    } catch {
      // ignore
    }
  }
}

function openArchiveDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDB()
  if (!idb) {
    cachedDbPromise = null
    cachedFactory = null
    return Promise.resolve(null)
  }

  if (cachedDbPromise && cachedFactory === idb) {
    return cachedDbPromise
  }

  cachedFactory = idb
  const p = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = idb.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          if (cachedDbPromise === p) {
            cachedDbPromise = null
            cachedFactory = null
          }
          try {
            db.close()
          } catch {}
        }
        db.onclose = () => {
          if (cachedDbPromise === p) {
            cachedDbPromise = null
            cachedFactory = null
          }
        }
        resolve(db)
      }
      req.onerror = () => {
        if (cachedDbPromise === p) {
          cachedDbPromise = null
          cachedFactory = null
        }
        resolve(null)
      }
      req.onblocked = () => {
        if (cachedDbPromise === p) {
          cachedDbPromise = null
          cachedFactory = null
        }
        resolve(null)
      }
    } catch {
      if (cachedDbPromise === p) {
        cachedDbPromise = null
        cachedFactory = null
      }
      resolve(null)
    }
  })

  cachedDbPromise = p
  return p
}

function mergeByIdAndTombstone<T extends { id?: number; deleted_at?: string | null }>(
  existing: T[],
  incoming: T[],
  sortFn?: (list: T[]) => T[],
): T[] {
  const map = new Map<number, T>()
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

export function mergeArchiveEntries(
  existing: LifeEntry[],
  incoming: LifeEntry[],
  sortFn?: (list: LifeEntry[]) => LifeEntry[],
): LifeEntry[] {
  return mergeByIdAndTombstone(existing, incoming, sortFn)
}

export function mergeArchiveTransactions(
  existing: Transaction[],
  incoming: Transaction[],
  sortFn?: (list: Transaction[]) => Transaction[],
): Transaction[] {
  return mergeByIdAndTombstone(existing, incoming, sortFn)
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
            mediaUrlsRefreshedAt:
              typeof val.mediaUrlsRefreshedAt === 'number'
                ? val.mediaUrlsRefreshedAt
                : typeof val.savedAt === 'number'
                  ? val.savedAt
                  : undefined,
          })
        } else {
          resolve(null)
        }
      }
      req.onerror = () => resolve(null)
    } catch {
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
        mediaUrlsRefreshedAt: snapshot.mediaUrlsRefreshedAt ?? snapshot.savedAt ?? Date.now(),
      }
      store.put(plain, SNAPSHOT_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function readTransactionsSnapshot(): Promise<TransactionsSnapshot | null> {
  const db = await openArchiveDb()
  if (!db) return null

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(TX_SNAPSHOT_KEY)
      req.onsuccess = () => {
        const val = req.result as Partial<TransactionsSnapshot> | undefined
        if (val && Array.isArray(val.transactions)) {
          resolve({
            transactions: val.transactions,
            cursor: typeof val.cursor === 'string' && val.cursor ? val.cursor : null,
            savedAt: typeof val.savedAt === 'number' ? val.savedAt : Date.now(),
          })
        } else {
          resolve(null)
        }
      }
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function writeTransactionsSnapshot(snapshot: TransactionsSnapshot): Promise<void> {
  const db = await openArchiveDb()
  if (!db) return

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const plain: TransactionsSnapshot = {
        transactions: JSON.parse(JSON.stringify(snapshot.transactions)),
        cursor: snapshot.cursor || null,
        savedAt: snapshot.savedAt || Date.now(),
      }
      store.put(plain, TX_SNAPSHOT_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function clearArchiveDb(): Promise<void> {
  const db = await openArchiveDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      store.delete(SNAPSHOT_KEY)
      store.delete(TX_SNAPSHOT_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}
