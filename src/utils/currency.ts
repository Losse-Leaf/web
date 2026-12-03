export interface CurrencyInfo {
  code: string
  name: string
  symbol: string
  decimals: number
}

export const COMMON_CURRENCIES: CurrencyInfo[] = [
  { code: 'CNY', name: '人民币', symbol: '¥', decimals: 2 },
  { code: 'USD', name: '美元', symbol: '$', decimals: 2 },
  { code: 'HKD', name: '港币', symbol: 'HK$', decimals: 2 },
  { code: 'JPY', name: '日元', symbol: 'JP¥', decimals: 0 },
  { code: 'EUR', name: '欧元', symbol: '€', decimals: 2 },
  { code: 'GBP', name: '英镑', symbol: '£', decimals: 2 },
  { code: 'SGD', name: '新元', symbol: 'S$', decimals: 2 },
  { code: 'AUD', name: '澳元', symbol: 'A$', decimals: 2 },
  { code: 'TWD', name: '新台币', symbol: 'NT$', decimals: 2 },
  { code: 'KRW', name: '韩元', symbol: '₩', decimals: 0 },
]

export const EXTRA_CURRENCIES: CurrencyInfo[] = [
  { code: 'CAD', name: '加元', symbol: 'C$', decimals: 2 },
  { code: 'MOP', name: '澳门元', symbol: 'MOP$', decimals: 2 },
  { code: 'THB', name: '泰铢', symbol: '฿', decimals: 2 },
  { code: 'MYR', name: '林吉特', symbol: 'RM', decimals: 2 },
  { code: 'CHF', name: '瑞郎', symbol: 'CHF ', decimals: 2 },
  { code: 'NZD', name: '纽元', symbol: 'NZ$', decimals: 2 },
]

export const ALL_CURRENCIES: CurrencyInfo[] = [...COMMON_CURRENCIES, ...EXTRA_CURRENCIES]

const CURRENCY_BY_CODE = new Map(ALL_CURRENCIES.map((c) => [c.code, c]))

export const DEFAULT_RATES_TO_CNY: Record<string, number> = {
  CNY: 1.0,
  USD: 7.25,
  HKD: 0.93,
  JPY: 0.048,
  EUR: 7.85,
  GBP: 9.2,
  SGD: 5.4,
  AUD: 4.75,
  TWD: 0.225,
  KRW: 0.0052,
  CAD: 5.15,
  MOP: 0.9,
  THB: 0.21,
  MYR: 1.63,
  CHF: 8.2,
  NZD: 4.3,
}

export function normalizeCurrency(raw?: string | null): string {
  const code = (raw ?? '').trim().toUpperCase()
  return code || 'CNY'
}

export function isForeignCurrency(raw?: string | null): boolean {
  return normalizeCurrency(raw) !== 'CNY'
}

export function currencyInfo(raw?: string | null): CurrencyInfo {
  const code = normalizeCurrency(raw)
  return (
    CURRENCY_BY_CODE.get(code) ?? {
      code,
      name: code,
      symbol: `${code} `,
      decimals: 2,
    }
  )
}

export function roundRate6(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 1.0
  return Math.round(rate * 1_000_000) / 1_000_000
}

export function lookupRateToCny(
  code?: string | null,
  rates: Record<string, number> = DEFAULT_RATES_TO_CNY,
): number {
  const norm = normalizeCurrency(code)
  if (norm === 'CNY') return 1.0
  const candidate = rates[norm]
  if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
    return roundRate6(candidate)
  }
  return DEFAULT_RATES_TO_CNY[norm] ?? 1.0
}

export function convertToCnyCents(originalAmountMinor: number, rateToCny: number): number {
  if (!Number.isFinite(originalAmountMinor) || originalAmountMinor <= 0) return 0
  const rate = Number.isFinite(rateToCny) && rateToCny > 0 ? rateToCny : 1.0
  return Math.max(1, Math.round(originalAmountMinor * rate))
}

export function computeExchangeRate(cnyCents: number, originalAmountMinor: number): number {
  if (
    !Number.isFinite(cnyCents) ||
    !Number.isFinite(originalAmountMinor) ||
    cnyCents <= 0 ||
    originalAmountMinor <= 0
  ) {
    return 1.0
  }
  return roundRate6(cnyCents / originalAmountMinor)
}

export function formatCurrencyAmount(
  amountMinor: number,
  currencyCode?: string | null,
  includeSymbol = true,
): string {
  const info = currencyInfo(currencyCode)
  const absMinor = Math.abs(Math.round(amountMinor))
  const major = Math.floor(absMinor / 100)
  const remainder = absMinor % 100
  const sign = amountMinor < 0 ? '-' : ''
  const majorStr = major.toLocaleString('en-US')
  const numStr =
    info.decimals === 0 && remainder === 0
      ? majorStr
      : `${majorStr}.${String(remainder).padStart(2, '0')}`
  return includeSymbol ? `${sign}${info.symbol}${numStr}` : `${sign}${numStr}`
}

export function formatEditableCurrencyAmount(
  amountMinor: number,
  currencyCode?: string | null,
): string {
  const info = currencyInfo(currencyCode)
  const absMinor = Math.abs(Math.round(amountMinor))
  const major = Math.floor(absMinor / 100)
  const remainder = absMinor % 100
  if (info.decimals === 0 && remainder === 0) {
    return String(major)
  }
  return `${major}.${String(remainder).padStart(2, '0')}`
}

export function formatRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '1'
  const rounded = roundRate6(rate)
  return rounded.toFixed(6).replace(/0+$/, '').replace(/\.$/, '') || '1'
}
