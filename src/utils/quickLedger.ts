import { parseYuanToCents } from './format.ts'

export interface QuickLedgerParseResult {
  amountCents: number
  type: 'expense' | 'income'
  category: string
  title: string
  paymentMethod?: string
}

const EXPENSE_KEYWORD_MAP: Array<[string, string[]]> = [
  ['餐饮', ['餐', '早', '午', '晚', '饭', '咖啡', '奶茶', '外卖', '宵夜', '吃', '面', '火锅', '水果', '零食']],
  ['交通', ['车', '地铁', '公交', '高铁', '机票', '油', '高速', '停车', '骑行', '滴']],
  ['购物', ['买', '淘宝', '京东', '拼多多', '超市', '日用', '衣', '鞋', '包', '数码']],
  ['居家', ['房租', '水电', '燃气', '物业', '宽带', '家政', '家具']],
  ['订阅', ['会员', 'vip', 'icloud', 'spotify', 'netflix', 'chatgpt', '订阅', '续费']],
  ['娱乐', ['电影', '游戏', 'ktv', '门票', '演出', '展', '书']],
  ['医疗', ['药', '医', '挂号', '体检', '牙', '病']],
  ['学习', ['课', '书', '学费', '培训', '考']],
]

/**
 * 解析单行速记输入，例如：
 * - "午餐 35"
 * - "+工资 8000"
 * - "咖啡 28.5 支付宝"
 * - "打车 42 交通 微信"
 */
export function parseQuickLedgerInput(
  raw: string,
  categories: { expense: string[]; income: string[] },
  paymentMethods: string[] = [],
): { ok: true; data: QuickLedgerParseResult } | { ok: false; error: string } {
  let trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, error: '请输入如「午餐 35」或「+工资 8000」' }
  }

  let type: 'expense' | 'income' = 'expense'
  if (trimmed.startsWith('+') || trimmed.startsWith('＋')) {
    type = 'income'
    trimmed = trimmed.slice(1).trim()
  } else if (trimmed.startsWith('-')) {
    trimmed = trimmed.slice(1).trim()
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean)
  let amountIdx = -1
  let amountCents = 0

  for (let i = 0; i < tokens.length; i++) {
    const cleanNum = tokens[i].replace(/^[¥￥]/, '')
    if (/^\d+(\.\d{1,2})?$/.test(cleanNum)) {
      const parsed = parseYuanToCents(cleanNum, { fieldLabel: '金额' })
      if (parsed.ok) {
        amountIdx = i
        amountCents = parsed.cents
        break
      }
    }
  }

  if (amountIdx === -1 || amountCents <= 0) {
    return { ok: false, error: '未识别到有效金额，请包含数字（如 35 或 28.5）' }
  }

  const remaining = tokens.filter((_, idx) => idx !== amountIdx)
  const availableCats = type === 'income' ? categories.income : categories.expense
  let matchedCategory = ''
  let matchedPayment: string | undefined
  const titleParts: string[] = []

  for (const tok of remaining) {
    const lowerTok = tok.toLowerCase()
    if (!matchedCategory) {
      const exactCat = availableCats.find((c) => c.toLowerCase() === lowerTok)
      if (exactCat) {
        matchedCategory = exactCat
        continue
      }
    }
    if (!matchedPayment) {
      const exactPm = paymentMethods.find((pm) => pm.toLowerCase() === lowerTok)
      if (exactPm) {
        matchedPayment = exactPm
        continue
      }
    }
    titleParts.push(tok)
  }

  const title = titleParts.join(' ').trim() || matchedCategory || (type === 'income' ? '收入' : '消费')

  if (!matchedCategory) {
    if (type === 'income') {
      matchedCategory =
        availableCats.find((c) => title.toLowerCase().includes(c.toLowerCase())) ||
        availableCats[0] ||
        '工资'
    } else {
      const lowerTitle = title.toLowerCase()
      for (const [cat, kws] of EXPENSE_KEYWORD_MAP) {
        if (kws.some((kw) => lowerTitle.includes(kw))) {
          matchedCategory = availableCats.includes(cat) ? cat : cat
          break
        }
      }
      if (!matchedCategory) {
        matchedCategory = availableCats.includes('其他') ? '其他' : availableCats[0] || '其他'
      }
    }
  }

  return {
    ok: true,
    data: {
      amountCents,
      type,
      category: matchedCategory,
      title,
      paymentMethod: matchedPayment,
    },
  }
}
