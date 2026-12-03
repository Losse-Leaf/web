<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { Search, X, Calendar, ArrowRight, Sparkles, Loader2, Wallet } from 'lucide-vue-next'
import {
  getEntryDisplayCategoryLabel,
  type LifeEntry,
  type Transaction,
  type Wish,
} from '../types'
import { getAdminToken, searchGlobalArchive } from '../utils/api'
import { filterEntriesBySearch } from '../composables/useArchive'
import { useTransactions } from '../composables/useTransactions'
import { parseOccurredDate, formatMoney } from '../utils/format'
import { formatCurrencyAmount, isForeignCurrency } from '../utils/currency'
import { useBodyScrollLock } from '../composables/useBodyScrollLock'
import { useFocusTrap } from '../composables/useFocusTrap'

const props = defineProps<{
  isOpen: boolean
  entries: LifeEntry[]
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'selectEntry', entry: LifeEntry): void
  (e: 'selectWish', wish: Wish): void
  (e: 'selectTransaction', tx: Transaction): void
}>()

const dialogRef = ref<HTMLElement | null>(null)
const { transactions } = useTransactions()
const isAdmin = computed(() => Boolean(getAdminToken()))

const query = ref('')
const debouncedQuery = ref('')
const inputRef = ref<HTMLInputElement | null>(null)
const isSearchingRemote = ref(false)
const remoteEntries = ref<LifeEntry[]>([])
const remoteWishes = ref<Wish[]>([])
let debounceTimer: number | null = null
let activeSearchReqId = 0
let searchAbortController: AbortController | null = null

watch(query, (newQ) => {
  activeIndex.value = 0
  if (debounceTimer) clearTimeout(debounceTimer)
  searchAbortController?.abort()
  searchAbortController = null
  const trimmed = newQ.trim()
  // 查询改变时立即清空上一轮远端结果，防止新旧词条结果短暂混显
  remoteEntries.value = []
  remoteWishes.value = []
  if (!trimmed) {
    activeSearchReqId++
    debouncedQuery.value = ''
    isSearchingRemote.value = false
    return
  }
  debounceTimer = window.setTimeout(async () => {
    debouncedQuery.value = newQ
    const reqId = ++activeSearchReqId
    const controller = new AbortController()
    searchAbortController = controller
    isSearchingRemote.value = true
    try {
      const res = await searchGlobalArchive(trimmed, 30, controller.signal)
      if (reqId === activeSearchReqId && !controller.signal.aborted) {
        remoteEntries.value = res.entries || []
        remoteWishes.value = res.wishes || []
      }
    } catch {
      // 远端检索失败时平滑回退至本地缓存过滤
    } finally {
      if (reqId === activeSearchReqId) {
        isSearchingRemote.value = false
      }
    }
  }, 250)
})

onUnmounted(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
  searchAbortController?.abort()
})

const results = computed<LifeEntry[]>(() => {
  const localMatches = filterEntriesBySearch(props.entries, debouncedQuery.value)
  if (remoteEntries.value.length === 0) return localMatches
  const seen = new Set<number>()
  const merged: LifeEntry[] = []
  for (const item of localMatches) {
    if (item && item.id) {
      seen.add(item.id)
      merged.push(item)
    }
  }
  for (const item of remoteEntries.value) {
    if (item && item.id && !seen.has(item.id)) {
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
})

const matchingTransactions = computed<Transaction[]>(() => {
  if (!isAdmin.value) return []
  const q = debouncedQuery.value.trim().toLowerCase()
  if (!q) return []
  return transactions.value
    .filter((tx) => {
      const hay = `${tx.title || ''} ${tx.category || ''} ${tx.note || ''} ${tx.payment_method || ''}`.toLowerCase()
      return hay.includes(q)
    })
    .slice(0, 20)
})

const hasAnyResults = computed(() => {
  return (
    results.value.length > 0 ||
    remoteWishes.value.length > 0 ||
    matchingTransactions.value.length > 0
  )
})

type FlatResult =
  | { kind: 'entry'; item: LifeEntry }
  | { kind: 'wish'; item: Wish }
  | { kind: 'transaction'; item: Transaction }

const flatResults = computed<FlatResult[]>(() => [
  ...results.value.map((item) => ({ kind: 'entry' as const, item })),
  ...remoteWishes.value.map((item) => ({ kind: 'wish' as const, item })),
  ...matchingTransactions.value.map((item) => ({ kind: 'transaction' as const, item })),
])

const wishOffset = computed(() => results.value.length)
const txOffset = computed(() => results.value.length + remoteWishes.value.length)

const activeIndex = ref(0)

watch(flatResults, () => {
  const count = flatResults.value.length
  if (activeIndex.value >= count) {
    activeIndex.value = count > 0 ? count - 1 : 0
  }
})

watch(activeIndex, () => {
  nextTick(() => {
    document
      .getElementById(`search-result-item-${activeIndex.value}`)
      ?.scrollIntoView({ block: 'nearest' })
  })
})

const handleSelect = (result: FlatResult) => {
  if (result.kind === 'entry') {
    emit('selectEntry', result.item)
  } else if (result.kind === 'wish') {
    emit('selectWish', result.item)
  } else {
    emit('selectTransaction', result.item)
  }
  emit('close')
}

const clearSearch = () => {
  if (debounceTimer) clearTimeout(debounceTimer)
  activeIndex.value = 0
  activeSearchReqId++
  query.value = ''
  debouncedQuery.value = ''
  remoteEntries.value = []
  remoteWishes.value = []
  isSearchingRemote.value = false
}

watch(
  () => props.isOpen,
  (open) => {
    if (open) {
      nextTick(() => {
        inputRef.value?.focus()
      })
    } else {
      clearSearch()
    }
  }
)

const handleKeyDown = (e: KeyboardEvent) => {
  if (!props.isOpen) return
  const count = flatResults.value.length
  if (count === 0) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % count
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + count) % count
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const target = flatResults.value[activeIndex.value]
    if (target) handleSelect(target)
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  if (props.isOpen) {
    nextTick(() => {
      inputRef.value?.focus()
    })
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
})

useBodyScrollLock(() => props.isOpen)
useFocusTrap(dialogRef, () => props.isOpen, { onEscape: () => emit('close') })
</script>

<template>
  <div
    v-if="isOpen"
    role="dialog"
    aria-modal="true"
    aria-label="全站检索"
    class="fixed inset-0 z-50 flex items-start justify-center pt-4 sm:pt-20 px-3 sm:px-4 bg-black/45 backdrop-blur-xs transition-opacity duration-200"
    style="padding-top: max(1rem, env(safe-area-inset-top, 0px));"
    @click.self="emit('close')"
  >
    <div
      ref="dialogRef"
      class="w-full max-w-2xl bg-[var(--bg-archive)] border border-[var(--border-subtle)] rounded-xs shadow-2xl overflow-hidden flex flex-col h-[min(88dvh,720px)] sm:h-[min(80dvh,720px)] max-h-[88dvh] sm:max-h-[80vh] text-left animate-in fade-in zoom-in-95 duration-200 pb-[max(1rem,env(safe-area-inset-bottom,1rem))]"
    >
      <!-- 搜索输入栏 -->
      <div class="p-4 border-b border-[var(--border-subtle)] flex items-center gap-3">
        <Search class="w-5 h-5 text-[var(--ink-muted)] shrink-0" />
        <input
          ref="inputRef"
          v-model="query"
          type="text"
          placeholder="搜索……"
          class="w-full bg-transparent text-sm sm:text-base text-[var(--ink-primary)] placeholder-[var(--ink-muted)] focus:outline-hidden font-serif-editorial"
        />
        <span class="w-4 h-4 shrink-0 flex items-center justify-center">
          <Loader2
            v-if="isSearchingRemote"
            class="w-3.5 h-3.5 animate-spin text-[var(--accent-warm)]"
            title="正在检索全量历史归档..."
          />
        </span>
        <button
          type="button"
          :disabled="!query"
          @click="clearSearch"
          class="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] px-1.5 py-0.5 border border-[var(--border-subtle)] rounded-xs cursor-pointer shrink-0 transition-opacity"
          :class="query ? 'opacity-100' : 'opacity-0 pointer-events-none'"
        >
          清空
        </button>
        <button
          @click="emit('close')"
          class="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer shrink-0"
        >
          <X class="w-5 h-5" />
        </button>
      </div>

      <!-- 搜索结果列表区 -->
      <div class="flex-grow min-h-0 overflow-y-auto p-4 space-y-5">
        <div v-if="!query" class="py-12 text-center text-xs font-mono-archive text-[var(--ink-muted)] space-y-2">
          <p>输入关键词开始检索生活档案</p>
          <p class="text-[11px] opacity-70">支持跨年份全库检索生活记录与心愿清单</p>
        </div>

        <div v-else-if="!hasAnyResults && !isSearchingRemote" class="py-12 text-center text-xs font-mono-archive text-[var(--ink-muted)]">
          <p>没有找到匹配的生活碎片</p>
          <p class="text-[11px] opacity-70 pt-1">换个关键词试试，生活总有些未曾命名的瞬间</p>
        </div>

        <!-- 1. 生活记录匹配结果 -->
        <div v-if="results.length > 0" class="space-y-2">
          <div class="px-2 text-[11px] font-mono-archive text-[var(--ink-muted)] flex items-center justify-between">
            <span>生活印记 ({{ results.length }})</span>
          </div>
          <div class="divide-y divide-[var(--border-subtle)]/60">
            <div
              v-for="(item, idx) in results"
              :id="`search-result-item-${idx}`"
              :key="item.id"
              @click="handleSelect({ kind: 'entry', item })"
              @mouseenter="activeIndex = idx"
              class="py-3 px-2 hover:bg-[var(--bg-subtle)]/80 rounded-xs cursor-pointer transition-colors group space-y-1.5"
              :class="activeIndex === idx ? 'bg-[var(--bg-subtle)]/80' : ''"
            >
              <div class="flex items-center justify-between text-xs font-mono-archive text-[var(--ink-muted)]">
                <span class="text-[var(--accent-warm)] tracking-wider text-[11px]">
                  [{{ getEntryDisplayCategoryLabel(item) }}]
                </span>
                <span class="flex items-center gap-1">
                  <Calendar class="w-3 h-3" />
                  {{ parseOccurredDate(item.occurred_at).dotDate }}
                </span>
              </div>

              <h3 class="font-serif-editorial text-base text-[var(--ink-primary)] group-hover:text-[var(--accent-warm)] transition-colors truncate">
                {{ item.title || '无题记事' }}
              </h3>

              <p class="text-xs text-[var(--ink-secondary)] line-clamp-2 leading-relaxed">
                {{ item.content }}
              </p>

              <div class="flex items-center justify-between pt-1 text-[11px] font-mono-archive text-[var(--ink-muted)]">
                <span>{{ item.location || '' }}</span>
                <span class="group-hover:translate-x-1 transition-transform text-[var(--ink-primary)] flex items-center gap-1">
                  查看详情 <ArrowRight class="w-3 h-3" />
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- 2. 心愿清单匹配结果 -->
        <div v-if="remoteWishes.length > 0" class="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
          <div class="px-2 text-[11px] font-mono-archive text-[var(--ink-muted)] flex items-center gap-1.5">
            <Sparkles class="w-3.5 h-3.5 text-[var(--accent-warm)]" />
            <span>心愿清单 ({{ remoteWishes.length }})</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 px-2">
            <div
              v-for="(w, idx) in remoteWishes"
              :id="`search-result-item-${wishOffset + idx}`"
              :key="w.id"
              @click="handleSelect({ kind: 'wish', item: w })"
              @mouseenter="activeIndex = wishOffset + idx"
              class="p-2.5 rounded-xs border border-[var(--border-subtle)] space-y-1 cursor-pointer hover:bg-[var(--bg-subtle)]/80 transition-colors"
              :class="activeIndex === wishOffset + idx ? 'bg-[var(--bg-subtle)]/80' : 'bg-[var(--bg-subtle)]/40'"
            >
              <div class="flex items-center justify-between text-xs font-serif-editorial font-medium text-[var(--ink-primary)]">
                <span class="truncate">{{ w.title }}</span>
                <span v-if="w.budget > 0" class="text-[11px] font-mono-archive text-[var(--accent-warm)] shrink-0">
                  ¥{{ formatMoney(w.budget) }}
                </span>
              </div>
              <p v-if="w.note" class="text-[11px] text-[var(--ink-secondary)] line-clamp-1 font-serif-editorial">
                {{ w.note }}
              </p>
            </div>
          </div>
        </div>

        <!-- 3. 账目流水匹配结果（主理人） -->
        <div
          v-if="isAdmin && matchingTransactions.length > 0"
          class="space-y-2 pt-2 border-t border-[var(--border-subtle)]"
        >
          <div class="px-2 text-[11px] font-mono-archive text-[var(--ink-muted)] flex items-center gap-1.5">
            <Wallet class="w-3.5 h-3.5 text-[var(--accent-moss)]" />
            <span>日常流水 ({{ matchingTransactions.length }})</span>
          </div>
          <div class="divide-y divide-[var(--border-subtle)]/50 px-2">
            <div
              v-for="(tx, idx) in matchingTransactions"
              :id="`search-result-item-${txOffset + idx}`"
              :key="tx.id"
              @click="handleSelect({ kind: 'transaction', item: tx })"
              @mouseenter="activeIndex = txOffset + idx"
              class="py-2 px-2 rounded-xs flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-subtle)]/80 transition-colors"
              :class="activeIndex === txOffset + idx ? 'bg-[var(--bg-subtle)]/80' : ''"
            >
              <div class="min-w-0 flex items-center gap-2">
                <span class="px-1.5 py-0.5 text-[10px] font-mono-archive border border-[var(--border-subtle)] rounded-xs text-[var(--ink-muted)] shrink-0">
                  {{ tx.category }}
                </span>
                <span class="font-serif-editorial text-sm text-[var(--ink-primary)] truncate">
                  {{ tx.title }}
                </span>
                <span class="text-[11px] font-mono-archive text-[var(--ink-muted)] shrink-0">
                  {{ parseOccurredDate(tx.occurred_at).dotDate }}
                </span>
              </div>
              <span class="font-mono-archive text-xs tabular-nums shrink-0 text-[var(--ink-primary)]">
                {{ tx.type === 'expense' ? '-' : '+' }}¥{{ formatMoney(tx.amount) }}
                <template v-if="isForeignCurrency(tx.currency) && (tx.original_amount ?? 0) > 0">
                  ({{ formatCurrencyAmount(tx.original_amount || 0, tx.currency) }})
                </template>
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部快捷操作说明 -->
      <div class="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 flex items-center justify-between text-[11px] font-mono-archive text-[var(--ink-muted)]">
        <span>已收录 {{ entries.length }} 条生活印记</span>
        <span>↑↓ 选择 · ↵ 打开 · ESC 关闭</span>
      </div>
    </div>
  </div>
</template>
