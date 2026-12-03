import { shallowRef, ref } from 'vue'
import type { LifeEntry, ArchiveCategory } from '../types'
import { fetchEntriesSync, resetEntriesETag } from '../utils/api'
import { mergeArchiveEntries, readArchiveSnapshot, writeArchiveSnapshot } from '../utils/archiveDb'
import { parseOccurredDate } from '../utils/format'

const LEGACY_ENTRIES_CACHE_KEY = 'looseleaf_cached_entries_v2'
const SYNC_LOOKBACK_MS = 120_000

function readLegacyEntries(): LifeEntry[] {
  try {
    const raw = localStorage.getItem(LEGACY_ENTRIES_CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const list = Array.isArray(parsed) ? parsed : parsed?.data
      if (Array.isArray(list)) {
        return list
      }
    }
  } catch {}
  return []
}

const entries = shallowRef<LifeEntry[]>(readLegacyEntries())
const currentCategory = ref<ArchiveCategory>('all')
let archiveCursor: string | null = null
let dbHydrated = false
let dbHydratePromise: Promise<void> | null = null

async function ensureDbHydrated(): Promise<void> {
  if (dbHydrated) return
  if (dbHydratePromise) return dbHydratePromise

  dbHydratePromise = (async () => {
    try {
      const snap = await readArchiveSnapshot()
      if (snap && Array.isArray(snap.entries)) {
        // 仅在尚未被远端结果或用户交互填充过的情况下用 IndexedDB 快照水合
        if (entries.value.length === 0 || snap.entries.length > 0) {
          entries.value = snap.entries
        }
        archiveCursor = snap.cursor
        try {
          localStorage.removeItem(LEGACY_ENTRIES_CACHE_KEY)
        } catch {}
      } else {
        const legacy = readLegacyEntries()
        if (legacy.length > 0) {
          entries.value = legacy
          await writeArchiveSnapshot({
            entries: legacy,
            cursor: null,
            savedAt: Date.now(),
          })
          try {
            localStorage.removeItem(LEGACY_ENTRIES_CACHE_KEY)
          } catch {}
        }
      }
    } catch {
      // ignore IndexedDB failure
    } finally {
      dbHydrated = true
      dbHydratePromise = null
    }
  })()

  return dbHydratePromise
}

if (typeof window !== 'undefined') {
  void ensureDbHydrated()
}

let saveTimer: number | null = null
function throttledSaveEntries(list: LifeEntry[]) {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    void writeArchiveSnapshot({
      entries: list,
      cursor: archiveCursor,
      savedAt: Date.now(),
    })
  }, 400)
}

function saveEntriesNow(list: LifeEntry[]) {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  void writeArchiveSnapshot({
    entries: list,
    cursor: archiveCursor,
    savedAt: Date.now(),
  })
}

function sortEntriesDesc(list: LifeEntry[]): LifeEntry[] {
  const stamped = list.map((item) => ({
    item,
    ts: parseOccurredDate(item.occurred_at).timestamp,
  }))
  stamped.sort((a, b) => {
    if (b.ts !== a.ts) return b.ts - a.ts
    return (b.item.id || 0) - (a.item.id || 0)
  })
  return stamped.map((s) => s.item)
}

function mergeIncrementalEntries(existing: LifeEntry[], incoming: LifeEntry[]): LifeEntry[] {
  return mergeArchiveEntries(existing, incoming, sortEntriesDesc)
}

// 纯前端全文搜索单一实现 (消除 RC-23 重复逻辑)
export function filterEntriesBySearch(entriesList: LifeEntry[], query: string): LifeEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  return entriesList.filter((e) => {
    const inTitle = (e.title || '').toLowerCase().includes(q)
    const inContent = (e.content || '').toLowerCase().includes(q)
    const inLocation = (e.location || '').toLowerCase().includes(q)
    return inTitle || inContent || inLocation
  })
}

let entriesFullSeq = 0
let entriesAbortFull: AbortController | null = null

export function useArchive() {
  const loadRemoteEntries = async () => {
    await ensureDbHydrated()
    const seq = ++entriesFullSeq
    entriesAbortFull?.abort()
    const controller = new AbortController()
    entriesAbortFull = controller

    try {
      let since: string | undefined
      if (archiveCursor && entries.value.length > 0) {
        const ms = Date.parse(archiveCursor)
        if (Number.isFinite(ms)) {
          since = new Date(Math.max(0, ms - SYNC_LOOKBACK_MS)).toISOString()
        }
      }

      const res = await fetchEntriesSync({
        since,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== entriesFullSeq) return

      if (since) {
        if (res.items.length > 0) {
          entries.value = mergeIncrementalEntries(entries.value, res.items)
        }
      } else {
        entries.value = sortEntriesDesc(res.items.filter((it) => !it.deleted_at))
      }

      if (res.cursor) {
        archiveCursor = res.cursor
      }
      saveEntriesNow(entries.value)
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return
      console.warn('Backend entries unreachable, serving local cache:', err)
    }
  }

  const cancelPendingFetch = () => {
    entriesFullSeq += 1
    entriesAbortFull?.abort()
    entriesAbortFull = null
  }

  const insertEntryByTime = (list: LifeEntry[], entry: LifeEntry): LifeEntry[] => {
    const ts = parseOccurredDate(entry.occurred_at).timestamp
    let insertAt = list.length
    for (let i = 0; i < list.length; i++) {
      if (ts >= parseOccurredDate(list[i].occurred_at).timestamp) {
        insertAt = i
        break
      }
    }
    const next = [...list]
    next.splice(insertAt, 0, entry)
    return next
  }

  const addEntry = (newEntry: LifeEntry) => {
    cancelPendingFetch()
    resetEntriesETag()
    entries.value = insertEntryByTime(
      entries.value.filter((e) => e.id !== newEntry.id),
      newEntry,
    )
    throttledSaveEntries(entries.value)
  }

  const updateEntry = (updated: LifeEntry) => {
    cancelPendingFetch()
    resetEntriesETag()
    const idx = entries.value.findIndex((e) => e.id === updated.id)
    if (idx === -1) {
      return
    }
    entries.value = insertEntryByTime(
      entries.value.filter((e) => e.id !== updated.id),
      updated,
    )
    throttledSaveEntries(entries.value)
  }

  const removeEntry = (id: number) => {
    cancelPendingFetch()
    resetEntriesETag()
    entries.value = entries.value.filter((e) => e.id !== id)
    throttledSaveEntries(entries.value)
  }

  const clearArchiveCacheMemory = () => {
    cancelPendingFetch()
    resetEntriesETag()
    archiveCursor = null
    dbHydrated = false
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    entries.value = []
  }

  return {
    entries,
    currentCategory,
    loadRemoteEntries,
    addEntry,
    updateEntry,
    removeEntry,
    clearArchiveCacheMemory,
  }
}
