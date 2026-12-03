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

test('api: fetchEntriesSync omits since for public visitor and passes since/include_deleted when requested', async () => {
  installMockStorage()
  const originalFetch = globalThis.fetch
  const calls: string[] = []

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    return new Response(
      JSON.stringify({
        code: 0,
        data: {
          entries: [
            {
              id: 101,
              type: 'life',
              title: 'First',
              content: 'Body',
              occurred_at: '2026-12-01T10:00:00+08:00',
              updated_at: '2026-12-02T10:00:00Z',
              is_private: false,
              attachments: [],
            },
          ],
          total: 1,
        },
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Sync-Cursor': '2026-12-02T10:00:00Z',
        },
      },
    )
  }) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')

    const fullRes = await api.fetchEntriesSync()
    assert.equal(fullRes.items.length, 1)
    assert.equal(fullRes.cursor, '2026-12-02T10:00:00Z')
    assert.equal(calls[0].includes('since='), false)
    assert.equal(calls[0].includes('include_deleted='), false)

    const deltaRes = await api.fetchEntriesSync({ since: '2026-12-01T00:00:00Z' })
    assert.equal(deltaRes.items.length, 1)
    assert.equal(calls[1].includes('since='), true)
    assert.equal(calls[1].includes('include_deleted=true'), true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('api: signFilesBatch chunks >200 keys and returns fresh URLs', async () => {
  installMockStorage()
  const originalFetch = globalThis.fetch
  const batchSizes: number[] = []

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as { keys: string[] }
    batchSizes.push(body.keys.length)
    return new Response(
      JSON.stringify({
        code: 0,
        data: {
          items: body.keys.map((k) => ({
            object_key: k,
            url: `https://cdn.example/${k}?sig=new`,
            thumbnail_url: `https://cdn.example/thumb/${k}?sig=new`,
          })),
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')
    const keys = Array.from({ length: 205 }, (_, i) => `photos/2026/${i}.jpg`)
    keys.push('photos/2026/0.jpg') // duplicate filtered out
    const signed = await api.signFilesBatch(keys)
    assert.deepEqual(batchSizes, [200, 5])
    assert.equal(signed.length, 205)
    assert.equal(signed[0].url, 'https://cdn.example/photos/2026/0.jpg?sig=new')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('api: fetchTransactionsSync paginates across 500-item pages', async () => {
  installMockStorage()
  const originalFetch = globalThis.fetch
  const urls: string[] = []
  let callNum = 0

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    callNum += 1
    urls.push(String(input))
    const count = callNum === 1 ? 500 : 2
    const rows = Array.from({ length: count }, (_, idx) => ({
      id: (callNum - 1) * 500 + idx + 1,
      amount: 1000,
      type: 'expense',
      category: '餐饮',
      title: `Tx ${idx}`,
      occurred_at: '2026-12-01T12:00:00+08:00',
      updated_at: '2026-12-02T01:00:00Z',
    }))
    return new Response(JSON.stringify({ code: 0, data: rows }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Sync-Cursor': '2026-12-02T01:00:00Z',
      },
    })
  }) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')
    const res = await api.fetchTransactionsSync({ since: '2026-12-01T00:00:00Z' })
    assert.equal(urls.length, 2)
    assert.equal(urls[0].includes('limit=500'), true)
    assert.equal(urls[1].includes('offset=500'), true)
    assert.equal(res.items.length, 502)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('api: visitor HTTP 401 does NOT wipe cache while admin HTTP 401 clears credentials and cache', async () => {
  const store = installMockStorage()
  store.set('looseleaf_curator_profile', '{"name":"Starry"}')

  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')
    // 访客无 looseleaf_admin_session 时，401 不应清缓存
    await assert.rejects(() => api.fetchInstallmentPlans(), /Unauthorized/)
    assert.equal(store.has('looseleaf_curator_profile'), true)

    // 主理人会话存在时，401 应清除会话标记与敏感缓存
    store.set('looseleaf_admin_session', '1')
    store.set('looseleaf_cached_entries_v2', '[{"id":1}]')
    await assert.rejects(() => api.fetchInstallmentPlans(), /Unauthorized/)
    assert.equal(store.has('looseleaf_admin_session'), false)
    assert.equal(store.has('looseleaf_cached_entries_v2'), false)
    assert.equal(store.has('looseleaf_curator_profile'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('api: caller AbortSignal propagates AbortError instead of timeout message', async () => {
  installMockStorage()
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.signal?.aborted) {
      const err = new Error('The operation was aborted')
      err.name = 'AbortError'
      throw err
    }
    throw new Error('unexpected')
  }) as typeof fetch

  try {
    const api = await import('../src/utils/api.ts')
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      () => api.fetchEntriesSync({ signal: controller.signal }),
      (err: any) => err?.name === 'AbortError',
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
