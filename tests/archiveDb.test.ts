import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clearArchiveDb,
  mergeArchiveEntries,
  mergeArchiveTransactions,
  readArchiveSnapshot,
  readTransactionsSnapshot,
  writeArchiveSnapshot,
  writeTransactionsSnapshot,
} from '../src/utils/archiveDb.ts'
import type { LifeEntry, Transaction } from '../src/types/index.ts'

function makeEntry(id: number, overrides?: Partial<LifeEntry>): LifeEntry {
  return {
    id,
    type: 'life',
    title: `Entry ${id}`,
    content: `Content ${id}`,
    occurred_at: `2026-12-0${Math.min(9, id)}T12:00:00+08:00`,
    is_private: false,
    attachments: [],
    ...overrides,
  }
}

function createMockIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>()
  let deleted = false

  const idb: IDBFactory = {
    open(name: string) {
      deleted = false
      const stores = databases.get(name) ?? new Map<string, Map<string, unknown>>()
      databases.set(name, stores)

      const fakeDb = {
        objectStoreNames: {
          contains: (storeName: string) => stores.has(storeName),
        },
        createObjectStore(storeName: string) {
          if (!stores.has(storeName)) stores.set(storeName, new Map())
        },
        transaction(storeName: string) {
          const backing = stores.get(storeName) ?? new Map<string, unknown>()
          stores.set(storeName, backing)
          const tx: any = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore() {
              return {
                get(key: string) {
                  const getReq: any = { result: backing.get(key), onsuccess: null, onerror: null }
                  queueMicrotask(() => {
                    getReq.onsuccess?.()
                    tx.oncomplete?.()
                  })
                  return getReq
                },
                put(val: unknown, key: string) {
                  backing.set(key, val)
                  queueMicrotask(() => {
                    tx.oncomplete?.()
                  })
                },
                delete(key: string) {
                  backing.delete(key)
                  const delReq: any = { onsuccess: null, onerror: null }
                  queueMicrotask(() => {
                    delReq.onsuccess?.()
                    tx.oncomplete?.()
                  })
                  return delReq
                },
                clear() {
                  backing.clear()
                  queueMicrotask(() => {
                    tx.oncomplete?.()
                  })
                },
              }
            },
          }
          return tx
        },
        close() {},
      }

      const req: any = {
        result: fakeDb,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      }
      queueMicrotask(() => {
        req.onupgradeneeded?.()
        req.onsuccess?.()
      })
      return req
    },
    deleteDatabase(name: string) {
      databases.delete(name)
      deleted = true
      const req: any = { onsuccess: null, onerror: null, onblocked: null }
      queueMicrotask(() => req.onsuccess?.())
      return req
    },
  } as unknown as IDBFactory

  return { idb, wasDeleted: () => deleted }
}

test('archiveDb: degrades cleanly when indexedDB is unavailable', async () => {
  const prev = (globalThis as any).indexedDB
  Object.defineProperty(globalThis, 'indexedDB', {
    value: undefined,
    configurable: true,
    writable: true,
  })
  try {
    assert.equal(await readArchiveSnapshot(), null)
    await writeArchiveSnapshot({ entries: [makeEntry(1)], cursor: 'c1', savedAt: 1000 })
    await clearArchiveDb()
  } finally {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: prev,
      configurable: true,
      writable: true,
    })
  }
})

test('archiveDb: persists snapshot, merges tombstones, and clears cleanly', async () => {
  const prev = (globalThis as any).indexedDB
  const { idb } = createMockIndexedDB()
  Object.defineProperty(globalThis, 'indexedDB', {
    value: idb,
    configurable: true,
    writable: true,
  })

  try {
    const initial = [makeEntry(1), makeEntry(2)]
    await writeArchiveSnapshot({
      entries: initial,
      cursor: '2026-12-02T12:00:00+08:00',
      savedAt: 123456,
      mediaUrlsRefreshedAt: 120000,
    })

    const snap = await readArchiveSnapshot()
    assert.equal(snap?.entries.length, 2)
    assert.equal(snap?.cursor, '2026-12-02T12:00:00+08:00')
    assert.equal(snap?.mediaUrlsRefreshedAt, 120000)

    const merged = mergeArchiveEntries(snap!.entries, [
      makeEntry(2, { deleted_at: '2026-12-03T01:00:00Z' }),
      makeEntry(1, { title: 'Entry 1 Updated' }),
      makeEntry(3),
    ])
    assert.deepEqual(
      merged.map((e) => [e.id, e.title]),
      [
        [1, 'Entry 1 Updated'],
        [3, 'Entry 3'],
      ],
    )

    const initialTxs: Transaction[] = [
      { id: 10, amount: 3500, type: 'expense', category: '餐饮', title: 'Lunch', occurred_at: '2026-12-01T12:00:00+08:00' },
      { id: 11, amount: 5000, type: 'expense', category: '交通', title: 'Taxi', occurred_at: '2026-12-02T12:00:00+08:00' },
    ]
    await writeTransactionsSnapshot({
      transactions: initialTxs,
      cursor: '2026-12-02T13:00:00Z',
      savedAt: 200000,
    })
    const txSnap = await readTransactionsSnapshot()
    assert.equal(txSnap?.transactions.length, 2)
    assert.equal(txSnap?.cursor, '2026-12-02T13:00:00Z')

    const mergedTxs = mergeArchiveTransactions(txSnap!.transactions, [
      { ...initialTxs[0], title: 'Dinner' },
      { ...initialTxs[1], deleted_at: '2026-12-03T00:00:00Z' },
    ])
    assert.deepEqual(
      mergedTxs.map((t) => [t.id, t.title]),
      [[10, 'Dinner']],
    )

    await clearArchiveDb()
    assert.equal(await readArchiveSnapshot(), null)
    assert.equal(await readTransactionsSnapshot(), null)
  } finally {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: prev,
      configurable: true,
      writable: true,
    })
  }
})
