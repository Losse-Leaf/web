import { shallowRef, ref } from 'vue'
import type { LifeEntry, ArchiveCategory } from '../types'
import { fetchEntriesSync, getAdminToken, signFilesBatch, type BatchSignItem } from '../utils/api'
import { mergeArchiveEntries, readArchiveSnapshot, writeArchiveSnapshot } from '../utils/archiveDb'
import { parseOccurredDate } from '../utils/format'

const LEGACY_ENTRIES_CACHE_KEY = 'looseleaf_cached_entries_v2'
const SYNC_LOOKBACK_MS = 120_000
export const MEDIA_RESIGN_INTERVAL_MS = 20 * 60 * 1000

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
let mediaUrlsRefreshedAt = 0
let hasRemoteOrMutated = false
let dbHydrated = false
let dbHydratePromise: Promise<void> | null = null

export function collectEntryAttachmentKeys(list: LifeEntry[]): string[] {
  const keys = new Set<string>()
  for (const entry of list) {
    if (!Array.isArray(entry.attachments)) continue
    for (const att of entry.attachments) {
      const k = att?.object_key?.trim()
      if (k) keys.add(k)
    }
  }
  return Array.from(keys)
}

export function applySignedMediaUrls(list: LifeEntry[], signedItems: BatchSignItem[]): LifeEntry[] {
  if (signedItems.length === 0) return list
  const byKey = new Map<string, BatchSignItem>()
  for (const item of signedItems) {
    if (item?.object_key) {
      byKey.set(item.object_key.trim(), item)
    }
  }
  if (byKey.size === 0) return list

  let changed = false
  const nextList = list.map((entry) => {
    if (!Array.isArray(entry.attachments) || entry.attachments.length === 0) return entry
    let entryChanged = false
    const nextAtts = entry.attachments.map((att) => {
      const matched = att?.object_key ? byKey.get(att.object_key.trim()) : undefined
      if (!matched) return att
      const nextUrl = matched.url || att.url
      const nextThumb = matched.thumbnail_url || att.thumbnail_url
      if (nextUrl === att.url && nextThumb === att.thumbnail_url) return att
      entryChanged = true
      return {
        ...att,
        url: nextUrl,
        ...(nextThumb ? { thumbnail_url: nextThumb } : {}),
      }
    })
    if (!entryChanged) return entry
    changed = true
    return { ...entry, attachments: nextAtts }
  })
  return changed ? nextList : list
}

async function ensureDbHydrated(): Promise<void> {
  if (dbHydrated) return
  if (dbHydratePromise) return dbHydratePromise

  dbHydratePromise = (async () => {
    try {
      const snap = await readArchiveSnapshot()
      if (snap && Array.isArray(snap.entries)) {
        // 仅在尚未被远端结果或用户交互填充过的情况下用 IndexedDB 快照水合
        if (!hasRemoteOrMutated && snap.entries.length > 0) {
          entries.value = snap.entries
          archiveCursor = snap.cursor
          mediaUrlsRefreshedAt = snap.mediaUrlsRefreshedAt ?? snap.savedAt ?? 0
        }
        try {
          localStorage.removeItem(LEGACY_ENTRIES_CACHE_KEY)
        } catch {}
      } else {
        const legacy = readLegacyEntries()
        if (legacy.length > 0 && !hasRemoteOrMutated) {
          entries.value = legacy
          await writeArchiveSnapshot({
            entries: legacy,
            cursor: null,
            savedAt: Date.now(),
            mediaUrlsRefreshedAt: 0,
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
      mediaUrlsRefreshedAt,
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
    mediaUrlsRefreshedAt,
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
let mediaResignInFlight: Promise<void> | null = null

export async function refreshExpiredMediaUrls(force = false): Promise<void> {
  if (entries.value.length === 0) return
  if (
    !force &&
    mediaUrlsRefreshedAt > 0 &&
    Date.now() - mediaUrlsRefreshedAt < MEDIA_RESIGN_INTERVAL_MS
  ) {
    return
  }
  if (mediaResignInFlight) return mediaResignInFlight

  const run = (async () => {
    try {
      const keys = collectEntryAttachmentKeys(entries.value)
      if (keys.length === 0) {
        mediaUrlsRefreshedAt = Date.now()
        return
      }
      const signed = await signFilesBatch(keys)
      mediaUrlsRefreshedAt = Date.now()
      const updated = applySignedMediaUrls(entries.value, signed)
      if (updated !== entries.value) {
        entries.value = updated
      }
      saveEntriesNow(entries.value)
    } catch {
      // 网络离线时静默保留现有缓存
    }
  })().finally(() => {
    if (mediaResignInFlight === run) {
      mediaResignInFlight = null
    }
  })
  mediaResignInFlight = run
  return run
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && entries.value.length > 0) {
      void refreshExpiredMediaUrls(false)
    }
  })
}

export function useArchive() {
  const loadRemoteEntries = async () => {
    await ensureDbHydrated()
    const seq = ++entriesFullSeq
    entriesAbortFull?.abort()
    const controller = new AbortController()
    entriesAbortFull = controller

    try {
      // P0 修复：后端仅对已认证主理人/设备开放 since / include_deleted 增量游标，
      // 公开访客带 since 会触发 401。非管理员统一走公开全量分页拉取。
      const isAdmin = Boolean(getAdminToken())
      let since: string | undefined
      if (isAdmin && archiveCursor && entries.value.length > 0) {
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

      hasRemoteOrMutated = true
      if (since) {
        if (res.items.length > 0) {
          entries.value = mergeIncrementalEntries(entries.value, res.items)
        }
        if (res.cursor) {
          archiveCursor = res.cursor
        }
        saveEntriesNow(entries.value)
        void refreshExpiredMediaUrls(false)
      } else {
        entries.value = sortEntriesDesc(res.items.filter((it) => !it.deleted_at))
        mediaUrlsRefreshedAt = Date.now()
        if (res.cursor) {
          archiveCursor = res.cursor
        }
        saveEntriesNow(entries.value)
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return
      console.warn('Backend entries unreachable, serving local cache:', err)
      void refreshExpiredMediaUrls(false)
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
    hasRemoteOrMutated = true
    entries.value = insertEntryByTime(
      entries.value.filter((e) => e.id !== newEntry.id),
      newEntry,
    )
    throttledSaveEntries(entries.value)
  }

  const updateEntry = (updated: LifeEntry) => {
    cancelPendingFetch()
    hasRemoteOrMutated = true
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
    hasRemoteOrMutated = true
    entries.value = entries.value.filter((e) => e.id !== id)
    throttledSaveEntries(entries.value)
  }

  const clearArchiveCacheMemory = () => {
    cancelPendingFetch()
    archiveCursor = null
    mediaUrlsRefreshedAt = 0
    hasRemoteOrMutated = false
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
    refreshExpiredMediaUrls,
    addEntry,
    updateEntry,
    removeEntry,
    clearArchiveCacheMemory,
  }
}
