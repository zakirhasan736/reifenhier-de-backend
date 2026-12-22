import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveClientIp } from '../src/api/utils/affiliate.js'

const req = (headers, remote = '127.0.0.1') => ({ headers, socket: { remoteAddress: remote } })

test('shop exit via /to: visitor IP from x-client-ip, not our server (x-real-ip)', () => {
  assert.equal(resolveClientIp(req({ 'x-real-ip': '5.6.7.8', 'x-client-ip': '91.64.12.34' })), '91.64.12.34')
})
test('leftmost public x-forwarded-for wins over x-real-ip; private hops skipped', () => {
  assert.equal(resolveClientIp(req({ 'x-forwarded-for': '10.0.0.2, 91.64.12.34, 5.6.7.8', 'x-real-ip': '5.6.7.8' })), '91.64.12.34')
})
test('cloudflare header first; loopback only -> unknown', () => {
  assert.equal(resolveClientIp(req({ 'cf-connecting-ip': '2a02:810b::1', 'x-client-ip': '91.64.12.34' })), '2a02:810b::1')
  assert.equal(resolveClientIp(req({}, '127.0.0.1')), 'unknown')
  assert.equal(resolveClientIp(req({ 'x-client-ip': '' }, '::ffff:127.0.0.1')), 'unknown')
})
