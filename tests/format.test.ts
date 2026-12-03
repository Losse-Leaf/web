import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getBeijingISOString,
  parseOccurredDate,
  parseYuanToCents,
  renderEditorialContent,
} from '../src/utils/format.ts'

test('parseYuanToCents: accepts valid positive & two-decimal inputs', () => {
  assert.deepEqual(parseYuanToCents('42.5'), { ok: true, cents: 4250 })
  assert.deepEqual(parseYuanToCents('0.01'), { ok: true, cents: 1 })
  assert.deepEqual(parseYuanToCents('1000'), { ok: true, cents: 100000 })
  assert.deepEqual(parseYuanToCents('0', { allowZero: true }), { ok: true, cents: 0 })
  assert.deepEqual(parseYuanToCents('', { allowEmpty: true }), { ok: true, cents: 0 })
})

test('parseYuanToCents: rejects >2 decimals, scientific notation, negatives & overflow', () => {
  assert.equal(parseYuanToCents('12.345').ok, false)
  assert.equal(parseYuanToCents('1e3').ok, false)
  assert.equal(parseYuanToCents('-5').ok, false)
  assert.equal(parseYuanToCents('0').ok, false)
  assert.equal(parseYuanToCents('999999999999999').ok, false)
})

test('Beijing time helpers: parseOccurredDate & getBeijingISOString normalize offsets consistently', () => {
  const iso = getBeijingISOString('2026-11-20T16:30')
  assert.equal(iso, '2026-11-20T16:30:00+08:00')

  const fromUtc = getBeijingISOString('2026-11-20T00:30:00Z')
  assert.equal(fromUtc, '2026-11-20T08:30:00+08:00')

  const parsed = parseOccurredDate('2026-11-20T23:45:00+08:00')
  assert.equal(parsed.year, '2026')
  assert.equal(parsed.month, '11')
  assert.equal(parsed.day, '20')
  assert.equal(parsed.time, '23:45')
  assert.equal(parsed.dateKey, '2026-11-20')
  // Memoized return keeps identical object reference for identical timestamp string
  assert.equal(parseOccurredDate('2026-11-20T23:45:00+08:00'), parsed)
})

test('renderEditorialContent: escapes dangerous HTML while preserving editorial formatting', () => {
  const raw = [
    '> Quote **bold** and `code`',
    '- [ ] Todo <script>alert(1)</script>',
    '- [x] Done <img src=x onerror="alert(2)">',
  ].join('\n')

  const html = renderEditorialContent(raw)
  assert.equal(html.includes('<script>'), false)
  assert.equal(html.includes('<img'), false)
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(2)&quot;&gt;'))
  assert.ok(html.includes('<blockquote'))
  assert.ok(html.includes('<strong'))
  assert.ok(html.includes('<code'))
})
