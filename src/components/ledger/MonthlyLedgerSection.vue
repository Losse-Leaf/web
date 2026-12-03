<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { Edit2, Plus, Search, Trash2, Wallet, X } from 'lucide-vue-next'
import type { Transaction, TransactionSummary } from '../../types'
import { formatMoney, parseOccurredDate } from '../../utils/format'
import { formatCurrencyAmount, isForeignCurrency } from '../../utils/currency'

const props = defineProps<{
  year: number
  month: number
  summary: TransactionSummary | null
  transactionsList: Transaction[]
  isLoading: boolean
}>()

const emit = defineEmits<{
  (e: 'openAdd'): void
  (e: 'editTransaction', tx: Transaction): void
  (e: 'deleteTransaction', id: number): void
}>()

const selectedCategoryFilter = ref<string>('')
const txTypeFilter = ref<'all' | 'expense' | 'income'>('all')
const searchQuery = ref('')

watch(
  () => [props.year, props.month],
  () => {
    selectedCategoryFilter.value = ''
    txTypeFilter.value = 'all'
    searchQuery.value = ''
  },
)

const toggleCategoryFilter = (cat: string) => {
  selectedCategoryFilter.value = selectedCategoryFilter.value === cat ? '' : cat
}

const CATEGORY_COLORS: Record<string, string> = {
  // v3 9 项 2 字大类
  餐饮: '#a24f2b',
  交通: '#4a6b82',
  购物: '#8c6d46',
  居家: '#3f5a4a',
  订阅: '#6d597a',
  娱乐: '#7a5980',
  医疗: '#b35c5c',
  学习: '#5c6773',
  其他: '#8a857b',
  // 历史内部/兼容分类兜底色
  好物购置: '#7f5539',
  利息手续费: '#6b4e4e',
}

const FALLBACK_PALETTE = ['#6b7b5c', '#9c6644', '#586f7c', '#7f5539', '#6d597a', '#b56576', '#4a5759']

const getCategoryColor = (cat: string) => {
  if (CATEGORY_COLORS[cat]) return CATEGORY_COLORS[cat]
  let hash = 0
  for (let i = 0; i < cat.length; i++) {
    hash = (hash * 31 + cat.charCodeAt(i)) >>> 0
  }
  return FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length]
}

const spectrumItems = computed(() => {
  if (!props.summary || !props.summary.total_expense || props.summary.total_expense <= 0) return []
  const breakdown = props.summary.category_breakdown || {}
  const total = props.summary.total_expense
  return Object.entries(breakdown)
    .filter(([_, amt]) => amt > 0)
    .map(([cat, amt]) => ({
      category: cat,
      amount: amt,
      percentage: Math.round((amt / total) * 1000) / 10,
      color: getCategoryColor(cat),
    }))
    .sort((a, b) => b.amount - a.amount)
})

const foreignSummaryBadges = computed(() => {
  const raw = props.summary?.foreign_currency_breakdown
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw)
    .filter(([code, minor]) => isForeignCurrency(code) && Number(minor) > 0)
    .map(([code, minor]) => ({
      code: code.toUpperCase(),
      formatted: formatCurrencyAmount(Number(minor), code),
    }))
})

interface DayGroup {
  dateStr: string
  displayDay: string
  items: Transaction[]
  dayTotalExpense: number
}

const dayGroups = computed(() => {
  const map = new Map<string, Transaction[]>()
  const catFilter = selectedCategoryFilter.value
  const typeFilter = txTypeFilter.value
  const q = searchQuery.value.trim().toLowerCase()
  const listToGroup = props.transactionsList.filter((t) => {
    if (catFilter && t.category !== catFilter) return false
    if (typeFilter !== 'all' && t.type !== typeFilter) return false
    if (q) {
      const hay = `${t.title || ''} ${t.category || ''} ${t.note || ''} ${t.payment_method || ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  listToGroup.forEach((tx) => {
    const { month, day, year } = parseOccurredDate(tx.occurred_at)
    const key = tx.occurred_at ? `${Number(month)}月${Number(day)}日` : '近期'
    const list = map.get(`${year}-${key}`) || []
    list.push(tx)
    map.set(`${year}-${key}`, list)
  })

  const groups: DayGroup[] = []
  map.forEach((items, displayDay) => {
    let dayTotal = 0
    items.forEach((it) => {
      if (it.type === 'expense') dayTotal += it.amount
    })
    const label = displayDay.split('-').slice(1).join('-')
    groups.push({
      dateStr: label,
      displayDay: label,
      items,
      dayTotalExpense: dayTotal,
    })
  })

  return groups
})
</script>

<template>
  <section class="space-y-8">
    <!-- 框体化月度核心收支三联表 + 支出光谱分布 -->
    <div class="rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/20 overflow-hidden">
      <div class="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] font-serif-editorial">
        <div class="p-5 sm:p-6 space-y-1">
          <span class="font-mono-archive text-xs tracking-wider text-[var(--ink-muted)] block">
            {{ month }} 月支出合计
          </span>
          <div class="text-2xl sm:text-3xl font-medium tracking-tight text-[var(--ink-primary)]">
            ¥{{ formatMoney(summary?.total_expense || 0) }}
          </div>
          <div v-if="foreignSummaryBadges.length > 0" class="flex flex-wrap gap-1.5 pt-1">
            <span
              v-for="fb in foreignSummaryBadges"
              :key="fb.code"
              class="text-[10px] font-mono-archive px-1.5 py-0.5 rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-archive)] text-[var(--ink-secondary)]"
            >
              含 {{ fb.code }} {{ fb.formatted }}
            </span>
          </div>
        </div>

        <div class="p-5 sm:p-6 space-y-1">
          <span class="font-mono-archive text-xs tracking-wider text-[var(--ink-muted)] block">
            {{ month }} 月收入合计
          </span>
          <div class="text-2xl sm:text-3xl font-medium tracking-tight text-[var(--accent-moss)]">
            ¥{{ formatMoney(summary?.total_income || 0) }}
          </div>
        </div>

        <div class="p-5 sm:p-6 space-y-1">
          <span class="font-mono-archive text-xs tracking-wider text-[var(--ink-muted)] block">
            当月净结余
          </span>
          <div
            class="text-2xl sm:text-3xl font-medium tracking-tight"
            :class="(summary?.balance || 0) >= 0 ? 'text-[var(--ink-primary)]' : 'text-red-700'"
          >
            {{ (summary?.balance || 0) < 0 ? '-' : '' }}¥{{ formatMoney(Math.abs(summary?.balance || 0)) }}
          </div>
        </div>
      </div>

      <!-- 支出光谱细线条 -->
      <div
        class="p-5 sm:p-6 border-t border-[var(--border-subtle)] bg-[var(--bg-archive)]/50 space-y-3.5 min-h-[160px] transition-opacity"
        :class="summary && summary.total_expense > 0 && spectrumItems.length > 0 ? '' : 'opacity-0 pointer-events-none'"
      >
        <div class="flex items-center justify-between text-xs font-mono-archive text-[var(--ink-muted)]">
          <span class="tracking-wider">支出类目分布</span>
          <span>{{ spectrumItems.length }} 个支出类目</span>
        </div>

        <div class="h-2 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden flex">
          <div
            v-for="item in spectrumItems"
            :key="item.category"
            @click="toggleCategoryFilter(item.category)"
            :style="{ width: `${item.percentage}%`, backgroundColor: item.color }"
            class="h-full transition-all duration-300 relative group cursor-pointer"
            :title="`${item.category}: ¥${formatMoney(item.amount)} (${item.percentage}%)`"
          ></div>
        </div>

        <div class="flex items-center gap-x-5 overflow-x-auto whitespace-nowrap text-xs font-mono-archive min-h-[26px]">
          <button
            v-for="item in spectrumItems"
            :key="item.category"
            type="button"
            @click="toggleCategoryFilter(item.category)"
            class="flex items-center gap-2 py-0.5 px-1.5 rounded-xs transition-colors cursor-pointer border shrink-0"
            :class="selectedCategoryFilter === item.category
              ? 'border-[var(--ink-primary)] bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-semibold'
              : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'"
          >
            <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: item.color }"></span>
            <span>{{ item.category }}</span>
            <span class="text-[var(--ink-muted)]">{{ item.percentage }}%</span>
            <span class="font-mono-archive text-[var(--ink-primary)]">¥{{ formatMoney(item.amount) }}</span>
          </button>

          <button
            type="button"
            @click="selectedCategoryFilter = ''"
            :disabled="!selectedCategoryFilter"
            class="text-[11px] text-[var(--accent-warm)] hover-underline cursor-pointer ml-auto shrink-0 transition-opacity"
            :class="selectedCategoryFilter ? '' : 'opacity-0 pointer-events-none'"
          >
            清空类目筛选（显示全部）
          </button>
        </div>
      </div>
    </div>

    <!-- 本月收支检索与类型筛选条 -->
    <div
      v-if="!isLoading && transactionsList.length > 0"
      class="flex flex-wrap items-center justify-between gap-3 text-xs font-mono-archive"
    >
      <div class="inline-flex items-center p-0.5 rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30">
        <button
          v-for="opt in [
            { value: 'all', label: '全部' },
            { value: 'expense', label: '支出' },
            { value: 'income', label: '收入' },
          ]"
          :key="opt.value"
          type="button"
          @click="txTypeFilter = opt.value as 'all' | 'expense' | 'income'"
          class="px-2.5 py-1 rounded-xs transition-colors cursor-pointer"
          :class="txTypeFilter === opt.value
            ? 'bg-[var(--ink-primary)] text-[var(--bg-archive)] font-medium'
            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'"
        >
          {{ opt.label }}
        </button>
      </div>

      <div class="relative flex-1 sm:flex-initial sm:w-64">
        <Search class="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="检索本月流水（标题/分类/备注/账户）"
          class="w-full pl-8 pr-7 py-1.5 text-xs bg-[var(--bg-archive)] border border-[var(--border-subtle)] focus:border-[var(--ink-primary)] rounded-xs outline-none text-[var(--ink-primary)]"
        />
        <button
          v-if="searchQuery"
          type="button"
          @click="searchQuery = ''"
          aria-label="清空搜索"
          class="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
        >
          <X class="w-3 h-3" />
        </button>
      </div>
    </div>

    <!-- 记账列表 (按日汇聚) -->
    <div v-if="isLoading" class="min-h-[320px] space-y-4 animate-pulse" aria-hidden="true">
      <div class="h-3 w-28 rounded-xs bg-[var(--bg-subtle)]"></div>
      <div class="h-10 rounded-xs bg-[var(--bg-subtle)]"></div>
      <div class="h-10 rounded-xs bg-[var(--bg-subtle)]"></div>
      <div class="h-10 rounded-xs bg-[var(--bg-subtle)]"></div>
    </div>

    <div
      v-else-if="dayGroups.length === 0"
      class="min-h-[320px] px-6 rounded-xs border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/15 text-center flex flex-col items-center justify-center space-y-4"
    >
      <div class="w-10 h-10 rounded-full border border-[var(--border-subtle)] flex items-center justify-center mx-auto text-[var(--ink-muted)]">
        <Wallet class="w-4 h-4" />
      </div>
      <div class="space-y-1 font-serif-editorial">
        <h3 class="text-base text-[var(--ink-primary)]">
          {{
            searchQuery || txTypeFilter !== 'all' || selectedCategoryFilter
              ? '未找到匹配的账目记录'
              : `${year} 年 ${month} 月尚无收支流水`
          }}
        </h3>
        <p class="text-xs text-[var(--ink-muted)]">
          {{
            searchQuery || txTypeFilter !== 'all' || selectedCategoryFilter
              ? '试试更换检索关键词或重置筛选条件。'
              : '从一顿具体的餐食、一次出行或一笔进账开始，记录真实的日常收支。'
          }}
        </p>
      </div>
      <button
        v-if="searchQuery || txTypeFilter !== 'all' || selectedCategoryFilter"
        type="button"
        @click="searchQuery = ''; txTypeFilter = 'all'; selectedCategoryFilter = ''"
        class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-mono-archive border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs cursor-pointer transition-colors"
      >
        <span>重置筛选</span>
      </button>
      <button
        v-else
        type="button"
        @click="emit('openAdd')"
        class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-mono-archive border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs cursor-pointer transition-colors"
      >
        <Plus class="w-3.5 h-3.5" />
        <span>添加本月第一笔账目</span>
      </button>
    </div>

    <div v-else class="space-y-8 min-h-[320px]">
      <section
        v-for="group in dayGroups"
        :key="group.dateStr"
        class="space-y-2"
      >
        <div class="flex items-baseline justify-between border-b-2 border-double border-[var(--border-divider)] pb-1.5 text-xs font-mono-archive text-[var(--ink-muted)]">
          <div class="flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-[var(--accent-warm)]"></span>
            <span class="text-sm font-serif-editorial text-[var(--ink-primary)] font-medium tracking-wide">
              {{ group.displayDay }}
            </span>
          </div>
          <span v-if="group.dayTotalExpense > 0" class="tracking-wide">
            支出小计：<span class="text-[var(--ink-primary)] font-medium tabular-nums">-¥{{ formatMoney(group.dayTotalExpense) }}</span>
          </span>
        </div>

        <div class="divide-y divide-[var(--border-subtle)]/50">
          <div
            v-for="tx in group.items"
            :key="tx.id"
            class="py-2.5 flex items-center justify-between group hover:bg-[var(--bg-subtle)]/40 px-2 rounded-xs transition-colors"
          >
            <div class="flex items-center gap-2.5 min-w-0 flex-1 mr-3">
              <span class="text-[11px] font-mono-archive tracking-wider text-[var(--ink-muted)] border border-[var(--border-subtle)] bg-[var(--bg-archive)] px-1.5 py-0.5 rounded-xs shrink-0 select-none">
                {{ tx.category }}
              </span>
              <span class="font-serif-editorial text-sm sm:text-base text-[var(--ink-primary)] truncate">
                {{ tx.title }}
              </span>
              <span
                v-if="tx.is_installment"
                class="text-[11px] font-mono-archive tracking-wider text-[var(--accent-warm)] border border-[var(--accent-warm)]/40 px-1.5 py-0.2 rounded-xs bg-[var(--accent-warm)]/5 shrink-0 select-none"
              >
                分期
              </span>
              <span v-if="tx.payment_method" class="text-[11px] font-mono-archive text-[var(--ink-muted)] hidden lg:inline shrink-0">
                [{{ tx.payment_method }}]
              </span>
              <span v-if="tx.note" class="text-xs font-serif-editorial text-[var(--ink-muted)] truncate hidden md:inline">
                — {{ tx.note }}
              </span>
              <div class="dot-leader hidden sm:block"></div>
            </div>

            <div class="flex items-center gap-3 font-mono-archive text-sm shrink-0">
              <div class="text-right tabular-nums">
                <span
                  class="font-medium"
                  :class="tx.type === 'expense' ? 'text-[var(--ink-primary)]' : 'text-[var(--accent-moss)]'"
                >
                  {{ tx.type === 'expense' ? '-' : '+' }}¥{{ formatMoney(tx.amount) }}
                </span>
                <span
                  v-if="isForeignCurrency(tx.currency) && (tx.original_amount ?? 0) > 0"
                  class="ml-1.5 text-[11px] text-[var(--ink-muted)]"
                >
                  ({{ formatCurrencyAmount(tx.original_amount || 0, tx.currency) }})
                </span>
              </div>

              <div class="flex items-center gap-1.5 text-xs text-[var(--ink-muted)] opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
                <button
                  type="button"
                  @click="emit('editTransaction', tx)"
                  class="p-1 hover:text-[var(--ink-primary)] cursor-pointer transition-colors"
                  title="修改账目"
                >
                  <Edit2 class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  @click="emit('deleteTransaction', tx.id)"
                  class="p-1 hover:text-red-700 cursor-pointer transition-colors"
                  title="删除账目"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </section>
</template>
