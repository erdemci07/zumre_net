import test from 'node:test'
import assert from 'node:assert/strict'
import { digest, matchesSecret, validToken, validSubscription, turkeyDay, canTest, canDispatch, canRegister } from './rules.mjs'
const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') }
test('automatic device token validation', () => {
  assert.equal(validToken('a'.repeat(64)), true)
  assert.equal(validToken('x'.repeat(64)), false)
  assert.equal(matchesSecret(digest('a'), digest('a')), true)
  assert.equal(matchesSecret(digest('a'), digest('b')), false)
  assert.equal(matchesSecret('z'.repeat(64), digest('a')), false)
})
test('accepts known browser push providers', () => {
  for (const host of ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','a.notify.windows.com']) {
    assert.equal(validSubscription({endpoint:'https://'+host+'/push/id',keys}), true)
  }
})
test('rejects arbitrary hosts, SSRF, credentials and invalid keys', () => {
  for (const endpoint of ['https://127.0.0.1/a','https://fcm.googleapis.com.evil.test/a','https://evil.test/a','http://fcm.googleapis.com/a','https://user@fcm.googleapis.com/a','https://fcm.googleapis.com:8443/a','https://fcm.googleapis.com/a#b']) {
    assert.equal(validSubscription({endpoint,keys}), false)
  }
  assert.equal(validSubscription({endpoint:'https://fcm.googleapis.com/a',keys:{...keys,auth:'bad'}}), false)
})
test('Turkey local date crosses midnight at 21 UTC', () => {
  assert.equal(turkeyDay(new Date('2026-12-09T20:59:00Z')), '2026-12-09')
  assert.equal(turkeyDay(new Date('2026-12-09T21:00:00Z')), '2026-12-10')
})
test('test and daily dispatch limits', () => {
  assert.equal(canTest(undefined, 0), true)
  assert.equal(canTest(0, 59999), false)
  assert.equal(canTest(0, 60000), true)
  assert.equal(canDispatch('2026-12-09','2026-12-09'), false)
  assert.equal(canDispatch('2026-12-09','2026-12-10'), true)
})

test('bounded public registrations', () => {
  assert.equal(canRegister(0,0),true)
  assert.equal(canRegister(19,7),true)
  assert.equal(canRegister(20,0),false)
  assert.equal(canRegister(0,8),false)
  assert.equal(canRegister(0,-1),false)
})
