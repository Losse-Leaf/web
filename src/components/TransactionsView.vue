<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, defineAsyncComponent } from 'vue'
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CreditCard,
  SlidersHorizontal,
} from 'lucide-vue-next'
import {
  fetchTransactionSummary,
  deleteTransaction,
  fetchCreditChannels,
  getAdminToken,
} from '../utils/api'
import type {
  Transaction,
  TransactionSummary,
  CreditChannel,
} from '../types'
import { useCategories } from '../composables/useCategories'
import { useToast } from '../composables/useToast'
import {
  useTransactions,
  filterTransactionsByBeijingMonth,
  computeTransactionSummary,
} from '../composables/useTransactions'
import { getBeijingNow } from '../utils/format'
import MonthlyLedgerSection from './ledger/MonthlyLedgerSection.vue'
import QuickLedgerBar from './ledger/QuickLedgerBar.vue'
import TransactionEditModal from './ledger/TransactionEditModal.vue'

const WishlistView = defineAsyncComponent(() => import('./WishlistView.vue'))
const CreditChannelsModal = defineAsyncComponent(() => import('./CreditChannelsModal.vue'))
const InstallmentsSection = defineAsyncComponent(() => import('./ledger/InstallmentsSection.vue'))

const props = defineProps<{
  refreshKey?: number
  wishesRefreshKey?: number
  initialTab?: 'ledger' | 'installments' | 'wishes'
  highlightedWishId?: number | null
}>()

const emit = defineEmits<{
  (e: 'openAdd', kind?: 'transaction' | 'wish'): void
  (e: 'transactionDeleted', id: number): void
  (e: 'transactionUpdated', tx: Transaction): void
  (e: 'wishResolved'): void
  (e: 'requestAuth'): void
  (e: 'tabChange', tab: 'ledger' | 'installments' | 'wishes'): void
  (e: 'clearWishHighlight'): void
}>()

const { loadCategories, openCategoryManager } = useCategories()
const {
  transactions: allTransactions,
  loadRemoteTransactions,
  addTransaction,
  updateTransactionItem,
  removeTransaction,
} = useTransactions()
const { showToast, dismissToast } = useToast()

const isAdmin = computed(() => Boolean(getAdminToken()))
const currentDate = ref(getBeijingNow())
const isMonthPickerOpen = ref(false)
const pickerYear = ref(getBeijingNow().getUTCFullYear())
const transactionsList = computed(() =>
  filterTransactionsByBeijingMonth(allTransactions.value, year.value, month.value),
)
const summary = ref<TransactionSummary | null>(null)
const isLoading = ref(false)
const activeSubTab = ref<'ledger' | 'installments' | 'wishes'>(
  isAdmin.value ? (props.initialTab || 'ledger') : 'wishes',
)

const isCreditModalOpen = ref(false)
const creditChannels = ref<CreditChannel[]>([])
const editingTx = ref<Transaction | null>(null)

const year = computed(() => currentDate.value.getUTCFullYear())
const month = computed(() => currentDate.value.getUTCMonth() + 1)

const prevMonth = () => {
  currentDate.value = new Date(Date.UTC(year.value, month.value - 2, 1))
  isMonthPickerOpen.value = false
}

const nextMonth = () => {
  currentDate.value = new Date(Date.UTC(year.value, month.value, 1))
  isMonthPickerOpen.value = false
}

const toggleMonthPicker = () => {
  pickerYear.value = year.value
  isMonthPickerOpen.value = !isMonthPickerOpen.value
}

const jumpToYearMonth = (y: number, m: number) => {
  currentDate.value = new Date(Date.UTC(y, m - 1, 1))
  isMonthPickerOpen.value = false
}

const jumpToTodayMonth = () => {
  const now = getBeijingNow()
  currentDate.value = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  isMonthPickerOpen.value = false
}

const switchTab = (tab: 'ledger' | 'installments' | 'wishes') => {
  if (tab !== 'wishes' && !isAdmin.value) {
    emit('requestAuth')
    return
  }
  activeSubTab.value = tab
  emit('tabChange', tab)
}

let dataLoadSeq = 0
let channelsLoadSeq = 0

const loadCreditChannels = async () => {
  if (!isAdmin.value) return
  const seq = ++channelsLoadSeq
  try {
    const channels = await fetchCreditChannels().catch(() => [])
    if (seq !== channelsLoadSeq) return
    creditChannels.value = channels
  } catch (err) {
    console.error('Failed to load credit channels:', err)
  }
}

const loadSummary = async () => {
  if (!isAdmin.value || activeSubTab.value !== 'ledger') return
  const seq = ++dataLoadSeq
  try {
    const sum = await fetchTransactionSummary({ year: year.value, month: month.value })
    if (seq !== dataLoadSeq) return
    summary.value = sum
  } catch (err) {
    if (seq !== dataLoadSeq) return
    console.warn('Failed to fetch monthly summary, falling back to local cache:', err)
    summary.value = computeTransactionSummary(allTransactions.value, year.value, month.value)
  }
}

const loadData = async () => {
  if (!isAdmin.value) return
  const seq = ++dataLoadSeq
  try {
    isLoading.value = true
    const summaryPromise =
      activeSubTab.value === 'ledger'
        ? fetchTransactionSummary({ year: year.value, month: month.value }).catch(() =>
            computeTransactionSummary(allTransactions.value, year.value, month.value),
          )
        : Promise.resolve(summary.value)
    const [sum] = await Promise.all([
      summaryPromise,
      loadRemoteTransactions(),
      loadCreditChannels(),
    ])
    if (seq !== dataLoadSeq) return
    if (sum) summary.value = sum
  } catch (err) {
    console.error('Failed to load transactions:', err)
  } finally {
    if (seq === dataLoadSeq) isLoading.value = false
  }
}

watch(
  () => props.initialTab,
  (nextTab) => {
    if (!nextTab) return
    if (!isAdmin.value) {
      activeSubTab.value = 'wishes'
      return
    }
    activeSubTab.value = nextTab
  },
)

watch([year, month], () => {
  void loadSummary()
})

watch(activeSubTab, (tab) => {
  if (!isAdmin.value) return
  if (tab === 'ledger') {
    void loadSummary()
  }
})

watch(
  () => props.refreshKey,
  () => {
    loadData()
  },
)

const pendingDeletes = new Map<number, { tx: Transaction; toastId: number }>()

const flushPendingDeleteOnUnload = () => {
  pendingDeletes.forEach((_val, id) => {
    try {
      void fetch(`/api/v1/transactions/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        keepalive: true,
      })
    } catch {
      // ignore
    }
  })
  pendingDeletes.clear()
}

onMounted(() => {
  window.addEventListener('beforeunload', flushPendingDeleteOnUnload)
  if (isAdmin.value) {
    loadCategories()
    loadData()
  }
})

onUnmounted(() => {
  window.removeEventListener('beforeunload', flushPendingDeleteOnUnload)
  pendingDeletes.forEach(({ toastId }) => {
    dismissToast(toastId, true)
  })
})

const handleQuickCreated = (tx: Transaction) => {
  addTransaction(tx)
  summary.value = computeTransactionSummary(allTransactions.value, year.value, month.value)
  emit('transactionUpdated', tx)
}

const handleTransactionSaved = (updated: Transaction) => {
  updateTransactionItem(updated)
  summary.value = computeTransactionSummary(allTransactions.value, year.value, month.value)
  emit('transactionUpdated', updated)
}

const removeTx = (id: number) => {
  const existing = allTransactions.value.find((t) => t.id === id)
  if (!existing) return
  if (pendingDeletes.has(id)) return

  removeTransaction(id)
  summary.value = computeTransactionSummary(allTransactions.value, year.value, month.value)

  const toastId = showToast({
    message: `已删除「${existing.title || existing.category}」`,
    tone: 'info',
    durationMs: 5000,
    actionLabel: '撤销',
    onAction: () => {
      pendingDeletes.delete(id)
      addTransaction(existing)
      summary.value = computeTransactionSummary(allTransactions.value, year.value, month.value)
      showToast({ message: '已撤销删除', tone: 'success', durationMs: 2200 })
    },
    onDismiss: async () => {
      if (!pendingDeletes.has(id)) return
      pendingDeletes.delete(id)
      try {
        await deleteTransaction(id)
        emit('transactionDeleted', id)
      } catch (err: any) {
        addTransaction(existing)
        summary.value = computeTransactionSummary(allTransactions.value, year.value, month.value)
        showToast({
          message: err?.message || '删除账目失败，已恢复记录',
          tone: 'danger',
        })
      }
    },
  })

  pendingDeletes.set(id, { tx: existing, toastId })
}

const handleWishResolved = () => {
  // 父级 App.vue 的 @wishResolved="refreshData" 会同时推进 txRefreshKey 与 wishesRefreshKey
  emit('wishResolved')
}
</script>

<template>
  <div class="max-w-5xl mx-auto px-4 sm:px-8 py-10 sm:py-20 text-left space-y-10">
    <!-- 标头与操作栏 -->
    <header class="pb-10 border-b border-[var(--border-subtle)] space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex flex-wrap items-baseline gap-3">
          <h1 class="font-serif-editorial text-4xl sm:text-5xl font-normal text-[var(--ink-primary)]">
            {{ isAdmin ? '记账' : '心愿单' }}
          </h1>
          <span class="font-mono-archive text-xs tracking-widest text-[var(--ink-muted)]">
            {{ isAdmin ? '日常流水 · 收支光谱 · 心愿单' : '好物 · 旅程 · 里程碑' }}
          </span>
        </div>

        <div v-if="isAdmin" class="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            @click="isCreditModalOpen = true"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-archive border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs transition-colors cursor-pointer text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            <CreditCard class="w-3.5 h-3.5" />
            <span>信贷渠道</span>
          </button>

          <button
            type="button"
            @click="openCategoryManager('expense')"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-archive border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs transition-colors cursor-pointer text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            <SlidersHorizontal class="w-3.5 h-3.5" />
            <span>分类管理</span>
          </button>

          <button
            type="button"
            @click="emit('openAdd', activeSubTab === 'wishes' ? 'wish' : 'transaction')"
            class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-mono-archive bg-[var(--ink-primary)] text-[var(--bg-archive)] rounded-xs hover:opacity-90 transition-opacity cursor-pointer shadow-xs"
          >
            <Plus class="w-3.5 h-3.5" />
            <span>{{ activeSubTab === 'wishes' ? '许下心愿' : '记一笔' }}</span>
          </button>
        </div>
      </div>
    </header>

    <!-- 二级子视图切换栏：日常流水 | 心愿单 -->
    <div
      v-if="isAdmin"
      class="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4"
    >
      <div class="flex items-center gap-6 text-sm font-serif-editorial">
        <button
          type="button"
          @click="switchTab('ledger')"
          class="pb-1.5 transition-colors cursor-pointer flex items-center gap-2"
          :class="
            activeSubTab === 'ledger'
              ? 'text-[var(--ink-primary)] font-medium border-b-2 border-[var(--ink-primary)]'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          "
        >
          <span>日常流水</span>
          <span class="font-mono-archive text-xs text-[var(--ink-muted)]">({{ transactionsList.length }})</span>
        </button>

        <button
          type="button"
          @click="switchTab('installments')"
          class="pb-1.5 transition-colors cursor-pointer flex items-center gap-2"
          :class="
            activeSubTab === 'installments'
              ? 'text-[var(--ink-primary)] font-medium border-b-2 border-[var(--ink-primary)]'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          "
        >
          <span>分期计划</span>
        </button>

        <button
          type="button"
          @click="switchTab('wishes')"
          class="pb-1.5 transition-colors cursor-pointer flex items-center gap-2"
          :class="
            activeSubTab === 'wishes'
              ? 'text-[var(--ink-primary)] font-medium border-b-2 border-[var(--ink-primary)]'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          "
        >
          <span>心愿单</span>
        </button>
      </div>

      <div v-if="activeSubTab === 'ledger'" class="relative flex flex-wrap items-center gap-3 font-mono-archive text-xs">
        <div class="inline-flex items-center gap-1 border border-[var(--border-subtle)] rounded-xs px-2 py-1 bg-[var(--bg-subtle)]/30">
          <button
            type="button"
            @click="prevMonth"
            class="p-0.5 hover:text-[var(--ink-primary)] text-[var(--ink-muted)] cursor-pointer"
            title="上个月"
          >
            <ChevronLeft class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            @click="toggleMonthPicker"
            class="inline-flex items-center gap-1 px-2 text-[var(--ink-primary)] font-medium hover:text-[var(--accent-warm)] cursor-pointer"
            title="快速跳转年月"
          >
            <span>{{ year }} 年 {{ month }} 月</span>
            <ChevronDown class="w-3 h-3 text-[var(--ink-muted)]" />
          </button>
          <button
            type="button"
            @click="nextMonth"
            class="p-0.5 hover:text-[var(--ink-primary)] text-[var(--ink-muted)] cursor-pointer"
            title="下个月"
          >
            <ChevronRight class="w-3.5 h-3.5" />
          </button>
        </div>

        <!-- 快速年月跳转面板 -->
        <div
          v-if="isMonthPickerOpen"
          class="absolute right-0 top-full mt-2 z-30 w-64 bg-[var(--bg-archive)] border border-[var(--border-subtle)] rounded-xs shadow-[0_12px_32px_rgba(0,0,0,0.16)] p-3 space-y-2.5"
        >
          <div class="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
            <button
              type="button"
              @click="pickerYear--"
              class="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <ChevronLeft class="w-3.5 h-3.5" />
            </button>
            <span class="font-medium text-[var(--ink-primary)]">{{ pickerYear }} 年</span>
            <button
              type="button"
              @click="pickerYear++"
              class="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <ChevronRight class="w-3.5 h-3.5" />
            </button>
          </div>
          <div class="grid grid-cols-4 gap-1.5">
            <button
              v-for="m in 12"
              :key="m"
              type="button"
              @click="jumpToYearMonth(pickerYear, m)"
              class="py-1.5 rounded-xs text-center border transition-colors cursor-pointer"
              :class="pickerYear === year && m === month
                ? 'bg-[var(--ink-primary)] text-[var(--bg-archive)] border-[var(--ink-primary)] font-medium'
                : 'border-transparent hover:border-[var(--border-subtle)] text-[var(--ink-secondary)]'"
            >
              {{ m }}月
            </button>
          </div>
          <div class="pt-1 border-t border-[var(--border-subtle)] flex justify-between items-center text-[11px]">
            <button
              type="button"
              @click="jumpToTodayMonth"
              class="text-[var(--accent-warm)] hover:underline cursor-pointer"
            >
              回到本月
            </button>
            <button
              type="button"
              @click="isMonthPickerOpen = false"
              class="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 一行速记条 -->
    <QuickLedgerBar
      v-if="isAdmin && activeSubTab === 'ledger'"
      @created="handleQuickCreated"
      @requestAuth="emit('requestAuth')"
    />

    <!-- 视图 A：月度收支概览与流水台账 -->
    <MonthlyLedgerSection
      v-if="isAdmin && activeSubTab === 'ledger'"
      :year="year"
      :month="month"
      :summary="summary"
      :transactionsList="transactionsList"
      :isLoading="isLoading"
      @openAdd="emit('openAdd', 'transaction')"
      @editTransaction="(tx) => (editingTx = tx)"
      @deleteTransaction="removeTx"
    />

    <!-- 视图 A2：分期计划台账 -->
    <InstallmentsSection
      v-else-if="isAdmin && activeSubTab === 'installments'"
      :creditChannels="creditChannels"
      :refreshKey="refreshKey"
      @changed="loadData"
    />

    <!-- 视图 B：内嵌心愿单 -->
    <WishlistView
      v-else
      :embedded="true"
      :refreshKey="wishesRefreshKey"
      :highlightedWishId="highlightedWishId"
      @wishResolved="handleWishResolved"
      @requestAuth="emit('requestAuth')"
      @clearHighlight="emit('clearWishHighlight')"
    />

    <!-- 修改账目弹窗 -->
    <TransactionEditModal
      v-if="isAdmin && Boolean(editingTx)"
      :transaction="editingTx"
      :creditChannels="creditChannels"
      @close="editingTx = null"
      @saved="handleTransactionSaved"
    />

    <!-- 信贷渠道与独立还款日管理弹窗 -->
    <CreditChannelsModal
      v-if="isAdmin && isCreditModalOpen"
      :isOpen="isCreditModalOpen"
      @close="isCreditModalOpen = false"
      @channelsUpdated="loadCreditChannels"
    />
  </div>
</template>
