import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyTelegramUser(initData, token, now = Date.now()) {
  if (!token || typeof initData !== 'string' || initData.length > 10000) throw new Error('unauthorized')
  const params = new URLSearchParams(initData)
  const keys = [...params.keys()]
  if (new Set(keys).size !== keys.length) throw new Error('unauthorized')
  const hash = params.get('hash') ?? ''
  if (!/^[a-f0-9]{64}$/i.test(hash)) throw new Error('unauthorized')
  params.delete('hash')
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  const expected = createHmac('sha256', secret).update(check).digest()
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) throw new Error('unauthorized')
  const date = Number(params.get('auth_date'))
  const age = Math.floor(now / 1000) - date
  if (!Number.isSafeInteger(date) || age < -30 || age > 3600) throw new Error('expired')
  const user = JSON.parse(params.get('user') ?? 'null')
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) throw new Error('unauthorized')
  return { owner: `tg-${user.id}`, chatId: String(user.id) }
}
