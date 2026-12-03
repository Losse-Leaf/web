import assert from 'node:assert/strict'
import test from 'node:test'
import { parseQuickLedgerInput } from '../src/utils/quickLedger.ts'

const cats = {
  expense: ['餐饮', '交通', '购物', '居家', '订阅', '娱乐', '医疗', '学习', '其他'],
  income: ['工资', '奖金', '二手回血', '理财', '其他'],
}
const payments = ['微信支付', '支付宝', '招商信用卡']

test('parseQuickLedgerInput: parses basic expense with inferred category', () => {
  const res = parseQuickLedgerInput('午餐 35', cats, payments)
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.data.type, 'expense')
    assert.equal(res.data.amountCents, 3500)
    assert.equal(res.data.category, '餐饮')
    assert.equal(res.data.title, '午餐')
  }
})

test('parseQuickLedgerInput: parses income with + prefix', () => {
  const res = parseQuickLedgerInput('+工资 8000', cats, payments)
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.data.type, 'income')
    assert.equal(res.data.amountCents, 800000)
    assert.equal(res.data.category, '工资')
    assert.equal(res.data.title, '工资')
  }
})

test('parseQuickLedgerInput: extracts explicit category, payment method, and decimal yuan', () => {
  const res = parseQuickLedgerInput('拿铁咖啡 28.5 支付宝', cats, payments)
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.data.amountCents, 2850)
    assert.equal(res.data.category, '餐饮')
    assert.equal(res.data.title, '拿铁咖啡')
    assert.equal(res.data.paymentMethod, '支付宝')
  }

  const explicit = parseQuickLedgerInput('地铁站打车 ¥42 交通 微信支付', cats, payments)
  assert.equal(explicit.ok, true)
  if (explicit.ok) {
    assert.equal(explicit.data.amountCents, 4200)
    assert.equal(explicit.data.category, '交通')
    assert.equal(explicit.data.title, '地铁站打车')
    assert.equal(explicit.data.paymentMethod, '微信支付')
  }
})

test('parseQuickLedgerInput: rejects missing or zero amounts cleanly', () => {
  assert.equal(parseQuickLedgerInput('', cats, payments).ok, false)
  assert.equal(parseQuickLedgerInput('只有文字没有数字', cats, payments).ok, false)
  assert.equal(parseQuickLedgerInput('免费午餐 0', cats, payments).ok, false)
})
