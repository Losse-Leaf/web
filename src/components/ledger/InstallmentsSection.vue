<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-vue-next'
import type {
  CreditChannel,
  InstallmentPlanDetail,
  InstallmentPlanSummary,
} from '../../types'
import {
  createInstallmentPlan,
  deleteInstallmentPlan,
  fetchInstallmentPlanDetail,
  fetchInstallmentPlans,
  payInstallmentItem,
  settleInstallmentPlan,
  unpayInstallmentItem,
} from '../../utils/api'
import { useCategories } from '../../composables/useCategories'
import { askConfirm, showAlert } from '../../composables/useConfirm'
import { formatMoney, parseYuanToCents } from '../../utils/format'
import PaperSelect from '../PaperSelect.vue'
import PaperDatePicker from '../PaperDatePicker.vue'

const props = defineProps<{
  creditChannels: CreditChannel[]
  refreshKey?: number
}>()

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const { expenseCategories, paymentMethods, loadCategories } = useCategories()

const plans = ref<InstallmentPlanSummary[]>([])
const isLoading = ref(false)
const loadError = ref('')
const statusFilter = ref<'active' | 'settled' | 'all'>('active')

const expandedPlanId = ref<number | null>(null)
const detailByPlanId = ref<Record<number, InstallmentPlanDetail>>({})
const loadingDetailId = ref<number | null>(null)

const showCreateForm = ref(false)
const newTitle = ref('')
const newPrincipal = ref('')
const newPeriods = ref(12)
const newFeeMode = ref<'none' | 'fixed_per_period' | 'total_fee'>('none')
const newFeeText = ref('0')
const newChannelCode = ref('')
const newFirstDueDate = ref('')
const newRepayDay = ref(10)
const newCategoryName = ref('')
const newNote = ref('')
const isCreating = ref(false)
const createError = ref('')

let listSeq = 0

const loadPlans = async () => {
  const seq = ++listSeq
  isLoading.value = true
  loadError.value = ''
  try {
    const res = await fetchInstallmentPlans(
      statusFilter.value === 'all' ? undefined : statusFilter.value,
    )
    if (seq !== listSeq) return
    plans.value = Array.isArray(res) ? res : []
  } catch (err: any) {
    if (seq !== listSeq) return
    loadError.value = err?.message || '加载分期计划失败'
  } finally {
    if (seq === listSeq) isLoading.value = false
  }
}

watch(statusFilter, () => {
  void loadPlans()
})

watch(
  () => props.refreshKey,
  () => {
    void loadPlans()
  },
)

onMounted(() => {
  void loadCategories()
  void loadPlans()
})

const summaryStats = computed(() => {
  const activePlans = plans.value.filter((p) => p.status !== 'settled')
  const remainingTotal = activePlans.reduce((sum, p) => sum + (p.remaining_total || 0), 0)
  const overdueCount = activePlans.filter((p) => p.is_overdue).length
  const nextDueDates = activePlans
    .map((p) => p.next_due_date)
    .filter((d): d is string => Boolean(d))
    .sort()
  return {
    activeCount: activePlans.length,
    remainingTotal,
    overdueCount,
    nearestDueDate: nextDueDates[0] || '',
  }
})

const openCreateForm = () => {
  showCreateForm.value = !showCreateForm.value
  createError.value = ''
  if (showCreateForm.value) {
    const ch = props.creditChannels[0]
    newChannelCode.value = ch?.code || ''
    newRepayDay.value = ch?.repayment_day || 10
    newCategoryName.value = expenseCategories.value.includes('购物')
      ? '购物'
      : expenseCategories.value[0] || '购物'
  }
}

const onChannelChange = (code: string) => {
  newChannelCode.value = code
  const matched = props.creditChannels.find((c) => c.code === code)
  if (matched && matched.repayment_day > 0) {
    newRepayDay.value = matched.repayment_day
  }
}

const submitNewPlan = async () => {
  if (isCreating.value) return
  createError.value = ''

  if (!newTitle.value.trim()) {
    createError.value = '请填写分期计划名称'
    return
  }
  const parsedPrincipal = parseYuanToCents(newPrincipal.value, { fieldLabel: '分期本金' })
  if (!parsedPrincipal.ok) {
    createError.value = parsedPrincipal.error
    return
  }
  const periods = Math.round(Number(newPeriods.value))
  if (!Number.isFinite(periods) || periods < 1 || periods > 120) {
    createError.value = '分期期数须为 1 至 120 期'
    return
  }

  let feeValue = 0
  if (newFeeMode.value !== 'none') {
    const parsedFee = parseYuanToCents(newFeeText.value, {
      allowEmpty: true,
      allowZero: true,
      fieldLabel: '手续费',
    })
    if (!parsedFee.ok) {
      createError.value = parsedFee.error
      return
    }
    feeValue = parsedFee.cents
  }

  try {
    isCreating.value = true
    await createInstallmentPlan({
      channel_code: newChannelCode.value || props.creditChannels[0]?.code || undefined,
      title: newTitle.value.trim(),
      kind: 'expense',
      principal: parsedPrincipal.cents,
      periods,
      fee_mode: newFeeMode.value,
      fee_value: feeValue,
      first_due_date: newFirstDueDate.value || undefined,
      repay_day: Math.min(31, Math.max(1, Math.round(Number(newRepayDay.value)) || 10)),
      category_name: newCategoryName.value || expenseCategories.value[0] || '购物',
      note: newNote.value.trim() || undefined,
    })
    newTitle.value = ''
    newPrincipal.value = ''
    newFeeText.value = '0'
    newFirstDueDate.value = ''
    newNote.value = ''
    showCreateForm.value = false
    await loadPlans()
    emit('changed')
  } catch (err: any) {
    createError.value = err?.message || '创建分期计划失败'
  } finally {
    isCreating.value = false
  }
}

const loadDetail = async (planId: number) => {
  loadingDetailId.value = planId
  try {
    const detail = await fetchInstallmentPlanDetail(planId)
    if (expandedPlanId.value === planId || loadingDetailId.value === planId) {
      detailByPlanId.value = {
        ...detailByPlanId.value,
        [planId]: detail,
      }
    }
  } catch (err: any) {
    await showAlert({
      title: '加载失败',
      message: err?.message || '加载期次明细失败',
      danger: true,
    })
  } finally {
    if (loadingDetailId.value === planId) {
      loadingDetailId.value = null
    }
  }
}

const toggleExpand = async (plan: InstallmentPlanSummary) => {
  if (expandedPlanId.value === plan.id) {
    expandedPlanId.value = null
    return
  }
  expandedPlanId.value = plan.id
  await loadDetail(plan.id)
}

const handlePayItem = async (planId: number, itemId: number) => {
  try {
    await payInstallmentItem(itemId, {
      pay_account: paymentMethods.value[0] || '银行卡',
    })
    await Promise.all([loadDetail(planId), loadPlans()])
    emit('changed')
  } catch (err: any) {
    await showAlert({ title: '还款标记失败', message: err?.message || '操作失败', danger: true })
  }
}

const handleUnpayItem = async (planId: number, itemId: number) => {
  try {
    await unpayInstallmentItem(itemId)
    await Promise.all([loadDetail(planId), loadPlans()])
    emit('changed')
  } catch (err: any) {
    await showAlert({ title: '撤销失败', message: err?.message || '操作失败', danger: true })
  }
}

const handleSettlePlan = async (plan: InstallmentPlanSummary) => {
  const ok = await askConfirm({
    title: '提前结清分期计划？',
    message: `将按剩余待还本金 ¥${formatMoney(plan.remaining_principal)} 把「${plan.title}」剩余期次标记为已还并生成结清流水。`,
    confirmText: '确认结清',
  })
  if (!ok) return
  try {
    await settleInstallmentPlan(plan.id, {
      paid_amount: plan.remaining_principal,
      pay_account: paymentMethods.value[0] || '银行卡',
    })
    await Promise.all([loadDetail(plan.id), loadPlans()])
    emit('changed')
  } catch (err: any) {
    await showAlert({ title: '结清失败', message: err?.message || '操作失败', danger: true })
  }
}

const handleDeletePlan = async (plan: InstallmentPlanSummary) => {
  const ok = await askConfirm({
    title: '删除分期计划？',
    message: `确定删除分期计划「${plan.title}」？`,
    confirmText: '删除',
    danger: true,
  })
  if (!ok) return
  try {
    await deleteInstallmentPlan(plan.id)
    if (expandedPlanId.value === plan.id) expandedPlanId.value = null
    await loadPlans()
    emit('changed')
  } catch (err: any) {
    await showAlert({ title: '删除失败', message: err?.message || '操作失败', danger: true })
  }
}
</script>

<template>
  <section class="space-y-6">
    <!-- 顶部概览指标卡 + 操作 -->
    <div class="rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/20 overflow-hidden">
      <div class="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] font-serif-editorial">
        <div class="p-5 space-y-1">
          <span class="font-mono-archive text-xs text-[var(--ink-muted)] block">进行中分期</span>
          <div class="text-2xl font-medium text-[var(--ink-primary)] tabular-nums">
            {{ summaryStats.activeCount }} 笔
          </div>
        </div>
        <div class="p-5 space-y-1">
          <span class="font-mono-archive text-xs text-[var(--ink-muted)] block">待还总额（含息费）</span>
          <div class="text-2xl font-medium text-[var(--accent-warm)] tabular-nums">
            ¥{{ formatMoney(summaryStats.remainingTotal) }}
          </div>
        </div>
        <div class="p-5 space-y-1">
          <span class="font-mono-archive text-xs text-[var(--ink-muted)] block">最近应还日</span>
          <div class="text-lg font-mono-archive font-medium text-[var(--ink-primary)] pt-1">
            {{ summaryStats.nearestDueDate || '暂无待还' }}
            <span v-if="summaryStats.overdueCount > 0" class="text-xs text-red-600 ml-1">
              ({{ summaryStats.overdueCount }} 笔逾期)
            </span>
          </div>
        </div>
      </div>

      <div class="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-archive)]/60 flex flex-wrap items-center justify-between gap-3 font-mono-archive text-xs">
        <div class="flex items-center gap-1.5">
          <button
            v-for="opt in [
              { key: 'active', label: '进行中' },
              { key: 'settled', label: '已结清' },
              { key: 'all', label: '全部' },
            ] as const"
            :key="opt.key"
            type="button"
            @click="statusFilter = opt.key"
            class="px-2.5 py-1 rounded-xs border transition-colors cursor-pointer"
            :class="statusFilter === opt.key ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-archive)]' : 'border-[var(--border-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'"
          >
            {{ opt.label }}
          </button>
        </div>

        <button
          type="button"
          @click="openCreateForm"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-[var(--ink-primary)] text-[var(--bg-archive)] hover:opacity-90 cursor-pointer"
        >
          <Plus class="w-3.5 h-3.5 transition-transform" :class="showCreateForm ? 'rotate-45' : ''" />
          <span>{{ showCreateForm ? '收起新建' : '新建分期计划' }}</span>
        </button>
      </div>
    </div>

    <!-- 新建分期计划表单 -->
    <form
      v-if="showCreateForm"
      @submit.prevent="submitNewPlan"
      class="p-5 rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/25 space-y-4 font-mono-archive text-xs"
    >
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">计划名称 *</label>
          <input
            v-model="newTitle"
            type="text"
            placeholder="例如：MacBook Pro 分期"
            class="w-full px-3 py-1.5 border border-[var(--border-subtle)] focus:border-[var(--ink-primary)] rounded-xs bg-[var(--bg-archive)] outline-none font-serif-editorial"
          />
        </div>
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">本金总额 (¥) *</label>
          <input
            v-model="newPrincipal"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="0.00"
            class="w-full px-3 py-1.5 border border-[var(--border-subtle)] focus:border-[var(--ink-primary)] rounded-xs bg-[var(--bg-archive)] outline-none tabular-nums"
          />
        </div>
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">分期期数 *</label>
          <input
            v-model.number="newPeriods"
            type="number"
            min="1"
            max="120"
            class="w-full px-3 py-1.5 border border-[var(--border-subtle)] focus:border-[var(--ink-primary)] rounded-xs bg-[var(--bg-archive)] outline-none tabular-nums"
          />
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">信贷渠道</label>
          <PaperSelect
            :modelValue="newChannelCode"
            @update:modelValue="onChannelChange"
            size="sm"
            :options="
              creditChannels.length === 0
                ? [{ value: '', label: '默认渠道' }]
                : creditChannels.map((c) => ({
                    value: c.code,
                    label: c.name,
                    sublabel: `每月${c.repayment_day}日`,
                  }))
            "
          />
        </div>
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">费用模式</label>
          <PaperSelect
            v-model="newFeeMode"
            size="sm"
            :options="[
              { value: 'none', label: '免息分期' },
              { value: 'fixed_per_period', label: '每期固定手续费 (元)' },
              { value: 'total_fee', label: '总手续费 (元)' },
            ]"
          />
        </div>
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">手续费金额 (¥)</label>
          <input
            v-model="newFeeText"
            type="number"
            step="0.01"
            min="0"
            :disabled="newFeeMode === 'none'"
            class="w-full px-3 py-1.5 border border-[var(--border-subtle)] rounded-xs bg-[var(--bg-archive)] outline-none disabled:opacity-40"
          />
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">消费类目</label>
          <PaperSelect
            v-model="newCategoryName"
            size="sm"
            :options="expenseCategories.map((c) => ({ value: c, label: c }))"
          />
        </div>
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">首期应还日 (可选)</label>
          <PaperDatePicker v-model="newFirstDueDate" :clearable="true" size="sm" />
        </div>
        <div>
          <label class="block text-[var(--ink-muted)] mb-1">每月还款日 (1~31)</label>
          <input
            v-model.number="newRepayDay"
            type="number"
            min="1"
            max="31"
            class="w-full px-3 py-1.5 border border-[var(--border-subtle)] rounded-xs bg-[var(--bg-archive)] outline-none"
          />
        </div>
      </div>

      <div>
        <label class="block text-[var(--ink-muted)] mb-1">备注说明</label>
        <input
          v-model="newNote"
          type="text"
          class="w-full px-3 py-1.5 border border-[var(--border-subtle)] rounded-xs bg-[var(--bg-archive)] outline-none font-serif-editorial"
        />
      </div>

      <p v-if="createError" class="text-[var(--accent-vermilion)]">{{ createError }}</p>

      <div class="flex items-center justify-end gap-2">
        <button
          type="button"
          @click="showCreateForm = false"
          class="px-3 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
        >
          取消
        </button>
        <button
          type="submit"
          :disabled="isCreating"
          class="px-4 py-1.5 rounded-xs bg-[var(--ink-primary)] text-[var(--bg-archive)] cursor-pointer disabled:opacity-50"
        >
          {{ isCreating ? '创建中...' : '生成还款计划' }}
        </button>
      </div>
    </form>

    <!-- 计划列表 -->
    <div v-if="isLoading" class="py-12 text-center font-mono-archive text-xs text-[var(--ink-muted)]">
      正在翻阅分期计划...
    </div>

    <div
      v-else-if="loadError"
      class="py-10 text-center border border-dashed border-rose-500/40 rounded-xs font-mono-archive text-xs text-rose-600 space-y-2"
    >
      <p>{{ loadError }}</p>
      <button
        type="button"
        @click="loadPlans"
        class="px-3 py-1 border border-[var(--border-subtle)] rounded-xs text-[var(--ink-primary)] cursor-pointer"
      >
        重试
      </button>
    </div>

    <div
      v-else-if="plans.length === 0"
      class="py-14 text-center border border-dashed border-[var(--border-subtle)] rounded-xs space-y-2 text-xs font-mono-archive text-[var(--ink-muted)]"
    >
      <Layers class="w-5 h-5 mx-auto opacity-60" />
      <p>当前筛选下暂无分期计划</p>
    </div>

    <div v-else class="space-y-4">
      <article
        v-for="plan in plans"
        :key="plan.id"
        class="border border-[var(--border-subtle)] rounded-xs bg-[var(--bg-archive)] overflow-hidden"
      >
        <div
          @click="toggleExpand(plan)"
          class="p-4 flex flex-wrap items-center justify-between gap-4 cursor-pointer hover:bg-[var(--bg-subtle)]/35 transition-colors"
        >
          <div class="flex items-start gap-3 min-w-0 flex-1">
            <component
              :is="expandedPlanId === plan.id ? ChevronDown : ChevronRight"
              class="w-4 h-4 mt-1 text-[var(--ink-muted)] shrink-0"
            />
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-serif-editorial text-base font-medium text-[var(--ink-primary)] truncate">
                  {{ plan.title }}
                </h3>
                <span class="px-1.5 py-0.5 text-[10px] font-mono-archive border border-[var(--border-subtle)] rounded-xs text-[var(--ink-muted)]">
                  {{ plan.channel_name || plan.channel_code }}
                </span>
                <span
                  v-if="plan.status === 'settled'"
                  class="px-1.5 py-0.5 text-[10px] font-mono-archive rounded-xs bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                >
                  已结清
                </span>
                <span
                  v-else-if="plan.is_overdue"
                  class="px-1.5 py-0.5 text-[10px] font-mono-archive rounded-xs bg-rose-500/10 text-rose-600 border border-rose-500/25"
                >
                  逾期 {{ plan.overdue_days }} 天
                </span>
              </div>
              <div class="font-mono-archive text-[11px] text-[var(--ink-muted)] flex flex-wrap gap-x-3 gap-y-1">
                <span>已还 {{ plan.paid_periods }}/{{ plan.periods }} 期</span>
                <span>本金 ¥{{ formatMoney(plan.principal) }}</span>
                <span v-if="plan.next_due_date && plan.status !== 'settled'" class="inline-flex items-center gap-1">
                  <CalendarClock class="w-3 h-3" />
                  下期 {{ plan.next_due_date }} · ¥{{ formatMoney(plan.next_total) }}
                </span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-3 shrink-0" @click.stop>
            <div class="text-right font-mono-archive">
              <div class="text-xs text-[var(--ink-muted)]">待还</div>
              <div class="text-sm font-semibold tabular-nums text-[var(--ink-primary)]">
                ¥{{ formatMoney(plan.remaining_total) }}
              </div>
            </div>

            <button
              v-if="plan.status !== 'settled'"
              type="button"
              @click="handleSettlePlan(plan)"
              class="px-2.5 py-1 text-[11px] font-mono-archive border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs cursor-pointer"
            >
              提前结清
            </button>
            <button
              type="button"
              @click="handleDeletePlan(plan)"
              class="p-1 text-[var(--ink-muted)] hover:text-red-700 cursor-pointer"
              title="删除计划"
            >
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <!-- 展开的期次明细 -->
        <div
          v-if="expandedPlanId === plan.id"
          class="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/20 p-4 space-y-2 font-mono-archive text-xs"
        >
          <div v-if="loadingDetailId === plan.id" class="py-4 text-center text-[var(--ink-muted)]">
            正在加载每期还款明细...
          </div>
          <div v-else-if="detailByPlanId[plan.id]" class="divide-y divide-[var(--border-subtle)]/50">
            <div
              v-for="item in detailByPlanId[plan.id].items"
              :key="item.id"
              class="py-2 flex flex-wrap items-center justify-between gap-2"
            >
              <div class="flex items-center gap-3">
                <span class="text-[var(--ink-muted)] w-12">第 {{ item.seq }} 期</span>
                <span>{{ item.due_date }}</span>
                <span class="tabular-nums text-[var(--ink-primary)]">
                  ¥{{ formatMoney(item.principal_part + item.fee_part) }}
                </span>
                <span v-if="item.fee_part > 0" class="text-[11px] text-[var(--ink-muted)]">
                  (本金 ¥{{ formatMoney(item.principal_part) }} + 费 ¥{{ formatMoney(item.fee_part) }})
                </span>
              </div>

              <div class="flex items-center gap-2">
                <template v-if="item.status === 'paid'">
                  <span class="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 class="w-3.5 h-3.5" />
                    <span>已还</span>
                  </span>
                  <button
                    type="button"
                    @click="handleUnpayItem(plan.id, item.id)"
                    class="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <RotateCcw class="w-3 h-3" />
                    <span>撤销</span>
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  @click="handlePayItem(plan.id, item.id)"
                  class="px-2.5 py-0.5 bg-[var(--ink-primary)] text-[var(--bg-archive)] hover:opacity-90 rounded-xs text-[11px] cursor-pointer"
                >
                  标记已还
                </button>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
