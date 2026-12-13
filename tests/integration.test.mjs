import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createIntegration, InputError } from '../server/integration.mjs'
import { verifyTelegramUser } from '../server/auth.mjs'
import { createApp } from '../server/index.mjs'

const identity = { owner: 'tg-123', chatId: '123' }
const input = { operationId: 'test-operation-0001', question: 'Где консультация?', fileName: 'plan.md', chunkIndex: 0, excerpt: 'Консультация во вторник в 16:00, аудитория 305.' }
const reply = (code, body) => new Response(JSON.stringify(body), { status: code })
const success = () => reply(200, { ok: true, result: { message_id: 42 } })
const build = (options = {}) => createIntegration({ dbPath: ':memory:', token: 'test-token', ...options })

test('success, identical repeat, conflicting payload, and owner isolation', async () => {
  let calls = 0
  const service = build({ fetchImpl: async (url, opts) => {
    calls++
    assert.ok(url.endsWith('/sendMessage'))
    const body = JSON.parse(opts.body)
    assert.equal(body.chat_id, '123')
    assert.ok(body.text.includes(input.operationId))
    assert.ok(body.text.includes(input.excerpt))
    assert.equal(body.parse_mode, undefined)
    return success()
  } })
  try {
    const first = await service.send(identity, input)
    const second = await service.send(identity, input)
    assert.equal(first.status, 'sent')
    assert.equal(first.messageId, 42)
    assert.equal(second.messageId, first.messageId)
    assert.equal(second.repeated, true)
    assert.equal(calls, 1)
    await assert.rejects(service.send(identity, { ...input, excerpt: 'changed' }), InputError)
    assert.equal(service.list('tg-999').length, 0)
    assert.equal(service.journal('tg-999').length, 0)
    assert.equal(service.journal(identity.owner)[0].event, 'repeat_suppressed')
  } finally { service.close() }
})

test('concurrent double click starts only one external request', async () => {
  let release, calls = 0
  const service = build({ fetchImpl: async () => { calls++; await new Promise(resolve => { release = resolve }); return success() } })
  try {
    const first = service.send(identity, input)
    const second = await service.send(identity, input)
    assert.equal(second.status, 'sending')
    assert.equal(second.repeated, true)
    release()
    assert.equal((await first).status, 'sent')
    assert.equal(calls, 1)
  } finally { service.close() }
})

test('explicit Telegram rejection allows retry with the SAME key', async () => {
  let calls = 0
  const service = build({ fetchImpl: async () => ++calls === 1 ? reply(403, { ok: false }) : success() })
  try {
    assert.equal((await service.send(identity, input)).status, 'failed')
    const retried = await service.send(identity, input)
    assert.equal(retried.status, 'sent')
    assert.equal(retried.attempts, 2)
    assert.equal(calls, 2)
  } finally { service.close() }
})

test('rate limit respects retry_after without another send', async () => {
  let calls = 0
  const service = build({ fetchImpl: async () => { calls++; return reply(429, { ok: false, parameters: { retry_after: 60 } }) } })
  try {
    const first = await service.send(identity, input)
    assert.ok(first.retryAt > Date.now())
    assert.equal((await service.send(identity, input)).repeated, true)
    assert.equal(calls, 1)
  } finally { service.close() }
})

for (const [label, fetchImpl] of [
  ['network error', async () => { throw new Error('https://api.telegram.org/botSECRET/sendMessage') }],
  ['server error', async () => reply(500, { ok: false })],
  ['malformed response', async () => new Response('not json')],
]) test(`${label} becomes unknown and cannot resend`, async () => {
  let calls = 0
  const service = build({ fetchImpl: (...args) => { calls++; return fetchImpl(...args) } })
  try {
    const first = await service.send(identity, input)
    assert.equal(first.status, 'unknown')
    assert.ok(!JSON.stringify(first).includes('SECRET'))
    assert.equal((await service.send(identity, input)).repeated, true)
    assert.equal(calls, 1)
  } finally { service.close() }
})

test('confirmed delivery survives a server restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'findit-test-'))
  const dbPath = join(dir, 'test.sqlite')
  let calls = 0
  const fetchImpl = async () => { calls++; return success() }
  let service = build({ dbPath, fetchImpl })
  try {
    await service.send(identity, input)
    service.close()
    service = build({ dbPath, fetchImpl })
    assert.equal((await service.send(identity, input)).messageId, 42)
    assert.equal(calls, 1)
  } finally { service.close(); rmSync(dir, { recursive: true }) }
})

test('unfinished send recovers to unknown after restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'findit-crash-'))
  const dbPath = join(dir, 'test.sqlite')
  let service = build({ dbPath, fetchImpl: () => new Promise(() => {}) })
  try {
    void service.send(identity, input)
    service.close()
    service = build({ dbPath, fetchImpl: async () => { throw new Error('must not send') } })
    const result = await service.send(identity, input)
    assert.equal(result.status, 'unknown')
    assert.equal(result.attempts, 1)
  } finally { service.close(); rmSync(dir, { recursive: true }) }
})

test('invalid input never calls Telegram', async () => {
  const service = build({ fetchImpl: async () => { throw new Error('must not send') } })
  try {
    for (const bad of [null, {}, { ...input, excerpt: '' }, { ...input, excerpt: 'x'.repeat(1601) }, { ...input, chunkIndex: -1 }]) await assert.rejects(service.send(identity, bad), InputError)
    assert.equal(service.list(identity.owner).length, 0)
  } finally { service.close() }
})

function signedInit(token, date = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({ auth_date: String(date), query_id: 'sample', user: JSON.stringify({ id: 123 }) })
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  params.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
  return params.toString()
}

test('Telegram signature, expiry, tampering, duplicate keys', () => {
  const signed = signedInit('test-token')
  assert.deepEqual(verifyTelegramUser(signed, 'test-token'), identity)
  assert.throws(() => verifyTelegramUser(signed, 'wrong-token'))
  assert.throws(() => verifyTelegramUser(signedInit('test-token', 1), 'test-token'))
  assert.throws(() => verifyTelegramUser(signed.replace('sample', 'changed'), 'test-token'))
  assert.throws(() => verifyTelegramUser(signed + '&query_id=sample', 'test-token'))
})

test('HTTP API: authorization, origin, malformed JSON, send, repeat, journal', async () => {
  let calls = 0
  const integration = build({ fetchImpl: async () => { calls++; return success() } })
  const rag = { close() {}, status: async () => ({ ready: true }), journal: () => ({ operations: [], journal: [] }) }
  const { server } = createApp({ token: 'test-token', demo: false, integration, rag })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': signedInit('test-token') }
  try {
    assert.equal((await fetch(base + '/api/integration/operations')).status, 401)
    assert.equal((await fetch(base + '/api/integration/send', { method: 'POST', headers: { ...headers, Origin: 'https://evil.example' }, body: JSON.stringify(input) })).status, 403)
    assert.equal((await fetch(base + '/api/integration/send', { method: 'POST', headers, body: '{' })).status, 400)
    const send = async () => (await fetch(base + '/api/integration/send', { method: 'POST', headers, body: JSON.stringify(input) })).json()
    assert.equal((await send()).status, 'sent')
    assert.equal((await send()).repeated, true)
    const log = await (await fetch(base + '/api/integration/operations', { headers })).json()
    assert.equal(log.operations.length, 1)
    assert.equal(log.journal.length, 3)
    assert.equal(calls, 1)
  } finally { await new Promise(resolve => server.close(resolve)) }
})

test('public Pages client: CORS preflight, signed auth, rejected origins and bounded model concurrency', async () => {
  let release, markStarted
  const started = new Promise(resolve => { markStarted = resolve })
  const integration = build({ fetchImpl: success })
  const rag = {
    close() {}, status: async () => ({ ready: true }), journal: () => ({ operations: [], journal: [] }),
    async ask(owner) { assert.equal(owner, 'tg-123'); markStarted(); await new Promise(resolve => { release = resolve }); return { answer: 'test' } },
  }
  const pages = 'https://wazzup-beijing.github.io'
  const { server } = createApp({ token: 'test-token', demo: false, integration, rag, publicOrigin: 'https://example.trycloudflare.com', allowedOrigins: [pages] })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/api/rag/ask`
  const headers = { Origin: pages, 'Content-Type': 'application/json', 'X-Telegram-Init-Data': signedInit('test-token') }
  try {
    const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: pages, 'Access-Control-Request-Headers': 'content-type,x-telegram-init-data' } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), pages)
    assert.equal((await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })).status, 403)
    assert.equal((await fetch(url, { method: 'POST', headers: { Origin: pages, 'Content-Type': 'application/json' }, body: '{}' })).status, 401)
    const first = fetch(url, { method: 'POST', headers, body: '{}' })
    await started
    const second = await fetch(url, { method: 'POST', headers, body: '{}' })
    assert.equal(second.status, 429)
    assert.equal(second.headers.get('retry-after'), '5')
    release()
    const response = await first
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), pages)
    assert.equal((await response.json()).answer, 'test')
  } finally { await new Promise(resolve => server.close(resolve)) }
})
