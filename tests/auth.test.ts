import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOIDCLoginURL, resolveSafeReturnTo } from '../src/utils/auth.ts'

test('resolveSafeReturnTo: accepts safe same-origin relative paths', () => {
  assert.equal(resolveSafeReturnTo('/'), '/')
  assert.equal(resolveSafeReturnTo('/stream?year=2026#entry-1'), '/stream?year=2026#entry-1')
  assert.equal(resolveSafeReturnTo('  /ledger  '), '/ledger')
})

test('resolveSafeReturnTo: rejects open redirects and malformed targets', () => {
  assert.equal(resolveSafeReturnTo('https://evil.com/phish'), '/')
  assert.equal(resolveSafeReturnTo('http://evil.com'), '/')
  assert.equal(resolveSafeReturnTo('//evil.com/steal'), '/')
  assert.equal(resolveSafeReturnTo('/\\evil.com'), '/')
  assert.equal(resolveSafeReturnTo('javascript:alert(1)'), '/')
  assert.equal(resolveSafeReturnTo(''), '/')
})

test('buildOIDCLoginURL: encodes safe return_to parameter', () => {
  assert.equal(
    buildOIDCLoginURL('//evil.com'),
    '/api/v1/auth/oidc/login?platform=web&return_to=%2F',
  )
  assert.equal(
    buildOIDCLoginURL('/ledger'),
    '/api/v1/auth/oidc/login?platform=web&return_to=%2Fledger',
  )
})
