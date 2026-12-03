<script setup lang="ts">
import { ref } from 'vue'
import { Zap, Loader2 } from 'lucide-vue-next'
import { createTransaction, getAdminToken } from '../../utils/api'
import { getBeijingISOString, formatMoney } from '../../utils/format'
import { parseQuickLedgerInput } from '../../utils/quickLedger'
import { useCategories } from '../../composables/useCategories'
import { showToast } from '../../composables/useToast'
import type { Transaction } from '../../types'

const emit = defineEmits<{
  (e: 'created', tx: Transaction): void
  (e: 'requestAuth'): void
}>()

const { expenseCategories, incomeCategories, paymentMethods } = useCategories()
const inputText = ref('')
const isSubmitting = ref(false)
const inlineError = ref('')

const handleQuickSubmit = async () => {
  if (isSubmitting.value) return
  inlineError.value = ''

  if (!getAdminToken()) {
    emit('requestAuth')
    return
  }

  const parsed = parseQuickLedgerInput(
    inputText.value,
    { expense: expenseCategories.value, income: incomeCategories.value },
    paymentMethods.value,
  )
  if (!parsed.ok) {
    inlineError.value = parsed.error
    return
  }

  try {
    isSubmitting.value = true
    const created = await createTransaction({
      amount: parsed.data.amountCents,
      currency: 'CNY',
      type: parsed.data.type,
      category: parsed.data.category,
      title: parsed.data.title,
      payment_method: parsed.data.paymentMethod || paymentMethods.value[0] || undefined,
      occurred_at: getBeijingISOString(),
    })
    inputText.value = ''
    showToast({
      message: `已记一笔：${created.title} ${created.type === 'income' ? '+' : '-'}¥${formatMoney(created.amount)}`,
      tone: 'success',
    })
    emit('created', created)
  } catch (err: any) {
    inlineError.value = err?.message || '快速记账失败'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <form
    @submit.prevent="handleQuickSubmit"
    class="rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/25 p-3 space-y-2"
  >
    <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
      <div class="flex items-center gap-1.5 text-xs font-mono-archive text-[var(--accent-warm)] shrink-0">
        <Zap class="w-3.5 h-3.5" />
        <span>速记</span>
      </div>
      <input
        v-model="inputText"
        type="text"
        placeholder="输入如「午餐 35」「咖啡 28.5 支付宝」或「+工资 8000」后回车"
        class="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs font-serif-editorial bg-[var(--bg-archive)] border border-[var(--border-subtle)] focus:border-[var(--ink-primary)] rounded-xs outline-none text-[var(--ink-primary)]"
      />
      <button
        type="submit"
        :disabled="isSubmitting || !inputText.trim()"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-archive bg-[var(--ink-primary)] text-[var(--bg-archive)] rounded-xs hover:opacity-90 disabled:opacity-45 cursor-pointer shrink-0"
      >
        <Loader2 v-if="isSubmitting" class="w-3 h-3 animate-spin" />
        <span>{{ isSubmitting ? '记账中...' : '记一笔' }}</span>
      </button>
    </div>
    <p v-if="inlineError" class="text-[11px] font-mono-archive text-[var(--accent-vermilion)]">
      {{ inlineError }}
    </p>
  </form>
</template>
