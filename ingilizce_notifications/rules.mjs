import { createHash, timingSafeEqual } from 'node:crypto'
export const digest = value => createHash('sha256').update(value).digest('hex')
export function matchesSecret(value, expected) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) &&
    typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected) &&
    timingSafeEqual(Buffer.from(value, 'hex'), Buffer.from(expected, 'hex'))
}
export const validToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
function validKey(value, bytes) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(value) &&
    value.length <= 100 && Buffer.from(value, 'base64url').length === bytes
}
export function validSubscription(s) {
  if (typeof s?.endpoint !== 'string' || s.endpoint.length > 2048) return false
  try {
    const url = new URL(s.endpoint)
    const host = url.hostname
    const trusted = host === 'fcm.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' ||
      host.endsWith('.push.apple.com') ||
      host.endsWith('.notify.windows.com') || host.endsWith('.wns.windows.com')
    return url.protocol === 'https:' && trusted && !url.username && !url.password &&
      !url.port && !url.hash && url.pathname !== '/' &&
      validKey(s.keys?.p256dh, 65) && validKey(s.keys?.auth, 16)
  } catch { return false }
}
export function turkeyDay(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const get = key => parts.find(p => p.type === key).value
  return [get('year'), get('month'), get('day')].join('-')
}
export const canTest = (last, now) => !Number.isFinite(last) || now - last >= 60_000
export const canDispatch = (lastDay, today) => lastDay !== today

// Bound public registration costs; existing devices can renew without consuming a slot.
export const MAX_DEVICES = 20
export const MAX_NEW_PER_DAY = 8
export const canRegister = (active, daily) => Number.isInteger(active) && active >= 0 && active < MAX_DEVICES && Number.isInteger(daily) && daily >= 0 && daily < MAX_NEW_PER_DAY
