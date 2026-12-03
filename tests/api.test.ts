import assert from 'node:assert/strict'
import test from 'node:test'

function installMockStorage(): Map<string, string> {
  const store = new Map<string, string>()
  const mockStorage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  })
  return store
}

test('api: ETag sends If-None-Match on subsequent fetch and handles 304 Not Modified', async () => {
  installMockStorage()
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; headers: HeadersInit | undefined }> = []
  let callNum = 0

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    callNum += 1
    calls.push({ url: String(input), headers: init?.headers })
    if (callNum === 1) {
      return new Response(
        JSON.stringify({
          code: 0,
          data: {
            entries: [{ id: 101, type: 'life', title: 'First', content: 'Body', occurred_at: '2026-12-01T10:00:00+08:00', is_private: false, attachments: [] }],
          },
        }),
        {
          status: 200,
          headers: { ETag: '"v-etag-1"', 'Content-Type': 'application/json' },
        },
      )
    }
    return new Response(null, { status: 304 })
  }) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')
    api.resetEntriesETag()

    const first = await api.fetchEntries({ page: 1 })
    assert.equal(first?.length, 1)
    assert.equal(first?.[0].id, 101)

    const second = await api.fetchEntries({ page: 1 })
    assert.equal(second, null)
    const sentHeaders = calls[1].headers as Record<string, string>
    assert.equal(sentHeaders['If-None-Match'], '"v-etag-1"')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('api: HTTP 401 clears local admin session marker and API cache keys', async () => {
  const store = installMockStorage()
  store.set('looseleaf_admin_session', '1')
  store.set('looseleaf_cached_entries_v2', '[{"id":1}]')
  store.set('looseleaf_curator_profile', '{"name":"Starry"}')

  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')
    await assert.rejects(() => api.fetchInstallmentPlans(), /Unauthorized/)
    assert.equal(store.has('looseleaf_admin_session'), false)
    assert.equal(store.has('looseleaf_cached_entries_v2'), false)
    assert.equal(store.has('looseleaf_curator_profile'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})
