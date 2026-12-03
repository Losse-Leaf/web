import { shallowRef } from 'vue'
import type { Transaction, TransactionSummary, LifeEntry } from '../types'
import { fetchTransactionsSync } from '../utils/api'
import {
  mergeArchiveTransactions,
  readTransactionsSnapshot,
  writeTransactionsSnapshot,
} from '../utils/archiveDb'
import { parseOccurredDate } from '../utils/format'

const LEGACY_TX_CACHE_KEY = 'looseleaf_cached_transactions_v2'
const SYNC_LOOKBACK_MS = 120_000

function readLegacyTransactions(): Transaction[] {
  try {
    const raw = localStorage.getItem(LEGACY_TX_CACHE_KEY)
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

// MOB-OPT-P1: shallowRef 避免递归代理记账流水每条记录的每个字段
const transactions = shallowRef<Transaction[]>(readLegacyTransactions())
let txCursor: string | null = null
let txHasRemoteOrMutated = false
let txDbHydrated = false
let txDbHydratePromise: Promise<void> | null = null

async function ensureTxDbHydrated(): Promise<void> {
  if (txDbHydrated) return
  if (txDbHydratePromise) return txDbHydratePromise

  txDbHydratePromise = (async () => {
    try {
      const snap = await readTransactionsSnapshot()
      if (snap && Array.isArray(snap.transactions)) {
        if (!txHasRemoteOrMutated && snap.transactions.length > 0) {
          transactions.value = snap.transactions
          txCursor = snap.cursor
        }
        try {
          localStorage.removeItem(LEGACY_TX_CACHE_KEY)
        } catch {}
      } else {
        const legacy = readLegacyTransactions()
        if (legacy.length > 0 && !txHasRemoteOrMutated) {
          transactions.value = legacy
          await writeTransactionsSnapshot({
            transactions: legacy,
            cursor: null,
            savedAt: Date.now(),
          })
          try {
            localStorage.removeItem(LEGACY_TX_CACHE_KEY)
          } catch {}
        }
      }
    } catch {
      // ignore IndexedDB failure
    } finally {
      txDbHydrated = true
      txDbHydratePromise = null
    }
  })()

  return txDbHydratePromise
}

if (typeof window !== 'undefined') {
  void ensureTxDbHydrated()
}

// 节流写入 IndexedDB (WEB-P0)
let saveTxTimer: number | null = null
function throttledSaveTransactions(list: Transaction[]) {
  if (saveTxTimer) clearTimeout(saveTxTimer)
  saveTxTimer = window.setTimeout(() => {
    saveTxTimer = null
    void writeTransactionsSnapshot({
      transactions: list,
      cursor: txCursor,
      savedAt: Date.now(),
    })
  }, 400)
}

function saveTransactionsNow(list: Transaction[]) {
  if (saveTxTimer) {
    clearTimeout(saveTxTimer)
    saveTxTimer = null
  }
  void writeTransactionsSnapshot({
    transactions: list,
    cursor: txCursor,
    savedAt: Date.now(),
  })
}

export const txToEntry = (tx: Transaction): LifeEntry => {
  return {
    id: -tx.id, // 使用负数 ID 彻底消除 100000 魔法偏移，数学上天然规避正整数 LifeEntry.id 冲突
    type: 'transaction',
    title: tx.title || tx.category || '记账',
    content: tx.note || '',
    occurred_at: tx.occurred_at,
    amount: tx.amount,
    tx_type: tx.type,
    category: tx.category,
    payment_method: tx.payment_method,
    is_transaction: true,
    transaction_id: tx.id,
  }
}

export function filterTransactionsByBeijingMonth(
  list: Transaction[],
  year: number,
  month: number,
): Transaction[] {
  const targetYear = String(year)
  const targetMonth = String(month).padStart(2, '0')
  return list.filter((tx) => {
    const parsed = parseOccurredDate(tx.occurred_at)
    return parsed.year === targetYear && parsed.month === targetMonth
  })
}

export function computeTransactionSummary(
  list: Transaction[],
  year: number,
  month: number,
): TransactionSummary {
  const monthly = filterTransactionsByBeijingMonth(list, year, month)
  let totalExpense = 0
  let totalIncome = 0
  const categoryBreakdown: Record<string, number> = {}
  for (const tx of monthly) {
    if (tx.type === 'income') {
      totalIncome += tx.amount || 0
    } else {
      totalExpense += tx.amount || 0
      const cat = tx.category || '其他'
      categoryBreakdown[cat] = (categoryBreakdown[cat] || 0) + (tx.amount || 0)
    }
  }
  return {
    year,
    month,
    total_expense: totalExpense,
    total_income: totalIncome,
    balance: totalIncome - totalExpense,
    category_breakdown: categoryBreakdown,
    count: monthly.length,
  }
}

let txFetchSeq = 0
let txAbortController: AbortController | null = null

export function sortTransactionsDesc(list: Transaction[]): Transaction[] {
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

export function useTransactions() {
  const loadRemoteTransactions = async (params?: { year?: number; month?: number; force?: boolean }) => {
    await ensureTxDbHydrated()
    const seq = ++txFetchSeq
    txAbortController?.abort()
    const controller = new AbortController()
    txAbortController = controller

    try {
      const isScopedMonth = Boolean(params?.year || params?.month)
      let since: string | undefined
      if (!isScopedMonth && !params?.force && txCursor && transactions.value.length > 0) {
        const ms = Date.parse(txCursor)
        if (Number.isFinite(ms)) {
          since = new Date(Math.max(0, ms - SYNC_LOOKBACK_MS)).toISOString()
        }
      }

      const res = await fetchTransactionsSync({
        since,
        year: params?.year,
        month: params?.month,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== txFetchSeq) return

      txHasRemoteOrMutated = true
      if (since || isScopedMonth) {
        if (res.items.length > 0) {
          transactions.value = mergeArchiveTransactions(
            transactions.value,
            res.items,
            sortTransactionsDesc,
          )
        }
      } else {
        transactions.value = sortTransactionsDesc(res.items.filter((it) => !it.deleted_at))
      }

      if (!isScopedMonth && res.cursor) {
        txCursor = res.cursor
      }
      saveTransactionsNow(transactions.value)
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return
      console.warn('Backend transactions unreachable, serving local cache:', err)
    }
  }

  const addTransaction = (tx: Transaction) => {
    txFetchSeq += 1
    txAbortController?.abort()
    txHasRemoteOrMutated = true
    transactions.value = sortTransactionsDesc([tx, ...transactions.value.filter((t) => t.id !== tx.id)])
    throttledSaveTransactions(transactions.value)
  }

  const updateTransactionItem = (tx: Transaction) => {
    txFetchSeq += 1
    txAbortController?.abort()
    txHasRemoteOrMutated = true
    const idx = transactions.value.findIndex((t) => t.id === tx.id)
    if (idx !== -1) {
      const next = [...transactions.value]
      next[idx] = tx
      transactions.value = sortTransactionsDesc(next)
    } else {
      transactions.value = sortTransactionsDesc([tx, ...transactions.value])
    }
    throttledSaveTransactions(transactions.value)
  }

  const removeTransaction = (id: number) => {
    txFetchSeq += 1
    txAbortController?.abort()
    txHasRemoteOrMutated = true
    transactions.value = transactions.value.filter((t) => t.id !== id)
    throttledSaveTransactions(transactions.value)
  }

  const clearTransactionsMemory = () => {
    txFetchSeq += 1
    txAbortController?.abort()
    txAbortController = null
    txCursor = null
    txHasRemoteOrMutated = false
    txDbHydrated = false
    if (saveTxTimer) {
      clearTimeout(saveTxTimer)
      saveTxTimer = null
    }
    transactions.value = []
  }

  return {
    transactions,
    loadRemoteTransactions,
    addTransaction,
    updateTransactionItem,
    removeTransaction,
    clearTransactionsMemory,
    txToEntry,
  }
}
