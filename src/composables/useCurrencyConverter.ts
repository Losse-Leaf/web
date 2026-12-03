import { ref, computed } from 'vue'
import { fetchExchangeRates, getAdminToken } from '../utils/api'
import {
  DEFAULT_RATES_TO_CNY,
  computeExchangeRate,
  convertToCnyCents,
  formatEditableCurrencyAmount,
  formatRate,
  isForeignCurrency,
  lookupRateToCny,
  normalizeCurrency,
  roundRate6,
} from '../utils/currency'
import { centsToInputYuan, parseYuanToCents } from '../utils/format'

export function useCurrencyConverter(options?: {
  onBeforeForeignSwitch?: () => void
}) {
  const currency = ref('CNY')
  const amount = ref('')
  const exchangeRate = ref('1')
  const cnyAmount = ref('')
  const exchangeRates = ref<Record<string, number>>({ ...DEFAULT_RATES_TO_CNY })
  const isRefreshingRates = ref(false)

  const isForeign = computed(() => isForeignCurrency(currency.value))
  const referenceRateText = computed(() =>
    formatRate(lookupRateToCny(currency.value, exchangeRates.value)),
  )

  const loadRates = async (force = false) => {
    if (!getAdminToken() || isRefreshingRates.value) return
    isRefreshingRates.value = true
    try {
      const res = await fetchExchangeRates(force)
      if (res?.rates && typeof res.rates === 'object') {
        exchangeRates.value = { ...DEFAULT_RATES_TO_CNY, ...res.rates }
        if (isForeign.value && (force || !cnyAmount.value)) {
          const refRate = lookupRateToCny(currency.value, exchangeRates.value)
          exchangeRate.value = formatRate(refRate)
          const parsed = parseYuanToCents(amount.value, { allowZero: false })
          if (parsed.ok) {
            cnyAmount.value = centsToInputYuan(convertToCnyCents(parsed.cents, refRate))
          }
        }
      }
    } catch (err) {
      console.warn('Failed to fetch exchange rates:', err)
    } finally {
      isRefreshingRates.value = false
    }
  }

  const onOriginalAmountInput = (val?: string | Event) => {
    if (typeof val === 'string') amount.value = val
    if (!isForeign.value) return
    const parsed = parseYuanToCents(amount.value, { allowZero: false })
    const r = Number(exchangeRate.value)
    const effRate =
      Number.isFinite(r) && r > 0 ? r : lookupRateToCny(currency.value, exchangeRates.value)
    if (parsed.ok) {
      cnyAmount.value = centsToInputYuan(convertToCnyCents(parsed.cents, effRate))
    } else {
      cnyAmount.value = ''
    }
  }

  const onRateInput = (val?: string | Event) => {
    if (typeof val === 'string') exchangeRate.value = val
    const parsed = parseYuanToCents(amount.value, { allowZero: false })
    const r = Number(exchangeRate.value)
    if (parsed.ok && Number.isFinite(r) && r > 0) {
      cnyAmount.value = centsToInputYuan(convertToCnyCents(parsed.cents, r))
    }
  }

  const onCnyAmountInput = (val?: string | Event) => {
    if (typeof val === 'string') cnyAmount.value = val
    const orig = parseYuanToCents(amount.value, { allowZero: false })
    const cny = parseYuanToCents(cnyAmount.value, { allowZero: false })
    if (orig.ok && cny.ok) {
      exchangeRate.value = formatRate(computeExchangeRate(cny.cents, orig.cents))
    }
  }

  const onCurrencyChange = (nextCode: string) => {
    const norm = normalizeCurrency(nextCode)
    currency.value = norm
    if (norm === 'CNY') {
      if (cnyAmount.value) amount.value = cnyAmount.value
      exchangeRate.value = '1'
    } else {
      options?.onBeforeForeignSwitch?.()
      const refRate = lookupRateToCny(norm, exchangeRates.value)
      exchangeRate.value = formatRate(refRate)
      const parsed = parseYuanToCents(amount.value, { allowZero: false })
      if (parsed.ok) {
        cnyAmount.value = centsToInputYuan(convertToCnyCents(parsed.cents, refRate))
      }
    }
  }

  const resetCurrencyState = (init?: {
    currency?: string
    amountCents?: number
    originalAmountCents?: number
    exchangeRate?: number
  }) => {
    if (!init) {
      currency.value = 'CNY'
      amount.value = ''
      exchangeRate.value = '1'
      cnyAmount.value = ''
      return
    }
    const cur = normalizeCurrency(init.currency)
    currency.value = cur
    const cny = init.amountCents ?? 0
    const origMinor =
      isForeignCurrency(cur) && (init.originalAmountCents ?? 0) > 0
        ? (init.originalAmountCents ?? cny)
        : cny
    amount.value = origMinor > 0 ? formatEditableCurrencyAmount(origMinor, cur) : ''
    cnyAmount.value = cny > 0 ? centsToInputYuan(cny) : ''
    exchangeRate.value = formatRate(
      init.exchangeRate && init.exchangeRate > 0 ? init.exchangeRate : 1,
    )
  }

  const resolveSubmitAmounts = ():
    | { ok: true; amountCents: number; currency: string; originalAmount?: number; exchangeRate?: number; isForeign: boolean }
    | { ok: false; error: string } => {
    const foreign = isForeign.value
    const parsedOrig = parseYuanToCents(amount.value, {
      fieldLabel: foreign ? '原币金额' : '金额',
    })
    if (!parsedOrig.ok) return parsedOrig
    const originalAmount = parsedOrig.cents
    if (!foreign) {
      return {
        ok: true,
        amountCents: originalAmount,
        currency: 'CNY',
        isForeign: false,
      }
    }
    const parsedCny = parseYuanToCents(cnyAmount.value, { fieldLabel: '折合人民币金额' })
    if (!parsedCny.ok) return parsedCny
    const r = Number(exchangeRate.value)
    const rateVal =
      Number.isFinite(r) && r > 0 ? roundRate6(r) : computeExchangeRate(parsedCny.cents, originalAmount)
    return {
      ok: true,
      amountCents: parsedCny.cents,
      currency: normalizeCurrency(currency.value),
      originalAmount,
      exchangeRate: rateVal,
      isForeign: true,
    }
  }

  return {
    currency,
    amount,
    exchangeRate,
    cnyAmount,
    exchangeRates,
    isRefreshingRates,
    isForeign,
    referenceRateText,
    loadRates,
    onOriginalAmountInput,
    onRateInput,
    onCnyAmountInput,
    onCurrencyChange,
    resetCurrencyState,
    resolveSubmitAmounts,
  }
}
