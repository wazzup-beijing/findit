import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../cloud/worker.mjs'

const token = 'cloud-test-token'
function signed(id = 123) {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) })
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  params.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
  return params.toString()
}
function setup() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(readFileSync(new URL('../cloud/schema.sql', import.meta.url), 'utf8'))
  const calls = { embeds: 0, generate: 0 }
  const DB = { prepare(query) {
    const statement = sql.prepare(query)
    const bind = (...values) => ({
      async first() { return statement.get(...values) ?? null },
      async run() { const result = statement.run(...values); return { meta: { changes: Number(result.changes) } } },
      async all() { return { results: statement.all(...values) } },
    })
    return { bind, ...bind() }
  } }
  const env = { DB, TELEGRAM_BOT_TOKEN: token, AI: { async run(model, payload) {
    if (model.includes('bge')) { calls.embeds += payload.text.length; return { data: payload.text.map(() => [1, 0]) } }
    calls.generate++
    const source = JSON.parse(payload.messages[1].content.split('\n')[0]).sources[0]
    return { response: { answer: 'Встреча в 18:30.', insufficientEvidence: false, citations: [{ sourceId: source.sourceId, quote: 'Встреча в 18:30.' }] }, usage: { prompt_tokens: 10, completion_tokens: 10 } }
  } } }
  return { env, sql, calls, close: () => sql.close() }
}
const input = { operationId: 'cloud-operation-00001', question: 'Когда встреча?', chunks: [{ id: 'c1', fileId: 'f1', fileName: 'chat.txt', idx: 0, text: 'Встреча в 18:30.' }] }
function request(path, body, id = 123) {
  return new Request(`https://findit-api.example.workers.dev/api/${path}`, { method: body ? 'POST' : 'GET', headers: { Origin: 'https://wazzup-beijing.github.io', 'Content-Type': 'application/json', 'X-Telegram-Init-Data': signed(id) }, body: body ? JSON.stringify(body) : undefined })
}

test('cloud API enforces Telegram auth and CORS before touching data', async () => {
  const f = setup()
  try {
    const anonymous = await worker.fetch(new Request('https://findit.workers.dev/api/rag/ask', { method: 'POST', body: '{}' }), f.env)
    assert.equal(anonymous.status, 401)
    const preflight = await worker.fetch(new Request('https://findit.workers.dev/api/rag/ask', { method: 'OPTIONS', headers: { Origin: 'https://wazzup-beijing.github.io' } }), f.env)
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://wazzup-beijing.github.io')
    const blocked = await worker.fetch(new Request('https://findit.workers.dev/api/rag/status', { headers: { Origin: 'https://evil.example' } }), f.env)
    assert.equal(blocked.status, 403)
    assert.equal(f.calls.embeds, 0)
  } finally { f.close() }
})

test('cloud RAG uses real SQL, persists result, caches embeddings and isolates owners', async () => {
  const f = setup()
  try {
    const response = await worker.fetch(request('rag/ask', input), f.env)
    assert.equal(response.status, 200)
    const first = await response.json()
    assert.equal(first.answer, 'Встреча в 18:30.')
    assert.equal(first.newEmbeddings, 1)
    const repeat = await (await worker.fetch(request('rag/ask', input), f.env)).json()
    assert.equal(repeat.repeated, true)
    assert.equal(f.calls.generate, 1)
    const next = await (await worker.fetch(request('rag/ask', { ...input, operationId: 'cloud-operation-00002' }), f.env)).json()
    assert.equal(next.newEmbeddings, 0)
    const otherOwner = await (await worker.fetch(request('rag/operations', undefined, 456), f.env)).json()
    assert.equal(otherOwner.operations.length, 0)
    assert.equal((await worker.fetch(request('rag/ask', { ...input, question: 'changed' }), f.env)).status, 400)
    assert.equal(f.sql.prepare('SELECT used FROM cloud_daily_usage').get().used, 2)
  } finally { f.close() }
})

test('cloud free budget blocks new inference while cached repeats remain available', async () => {
  const f = setup()
  f.env.MAX_DAILY_RAG_REQUESTS = '1'
  try {
    assert.equal((await worker.fetch(request('rag/ask', input), f.env)).status, 200)
    assert.equal((await worker.fetch(request('rag/ask', { ...input, operationId: 'cloud-operation-00002' }), f.env)).status, 429)
    assert.equal((await worker.fetch(request('rag/ask', input), f.env)).status, 200)
    assert.equal(f.calls.generate, 1)
  } finally { f.close() }
})

test('cloud inference failure is journaled and retries safely with same operation', async () => {
  const f = setup()
  const original = f.env.AI.run
  f.env.AI.run = async () => { throw new Error('test outage') }
  try {
    assert.equal((await worker.fetch(request('rag/ask', input), f.env)).status, 502)
    f.env.AI.run = original
    assert.equal((await worker.fetch(request('rag/ask', input), f.env)).status, 200)
    const row = f.sql.prepare("SELECT status,attempts FROM cloud_runs WHERE kind='rag'").get()
    assert.equal(row.status, 'completed')
    assert.equal(row.attempts, 2)
  } finally { f.close() }
})

test('cloud parallel identical requests generate once', async () => {
  const f = setup()
  const original = f.env.AI.run
  let release, markStarted
  const started = new Promise(resolve => { markStarted = resolve })
  f.env.AI.run = async (model, payload) => {
    if (!model.includes('bge')) { markStarted(); await new Promise(resolve => { release = resolve }) }
    return original(model, payload)
  }
  try {
    const first = worker.fetch(request('rag/ask', input), f.env)
    await started
    assert.equal((await worker.fetch(request('rag/ask', input), f.env)).status, 409)
    release()
    assert.equal((await first).status, 200)
    assert.equal(f.calls.generate, 1)
  } finally { f.close() }
})

test('cloud Telegram retries explicit refusal, suppresses duplicate and derives recipient from signature', async () => {
  const f = setup()
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async (_url, init) => {
    calls++
    assert.equal(JSON.parse(init.body).chat_id, '123')
    return new Response(JSON.stringify(calls === 1 ? { ok: false } : { ok: true, result: { message_id: 42 } }), { status: calls === 1 ? 403 : 200 })
  }
  const message = { operationId: 'cloud-message-00001', question: 'Когда?', fileName: 'chat.txt', chunkIndex: 0, excerpt: 'Встреча в 18:30.', chat_id: 'attacker' }
  try {
    assert.equal((await (await worker.fetch(request('integration/send', message), f.env)).json()).status, 'failed')
    const sent = await (await worker.fetch(request('integration/send', message), f.env)).json()
    const repeat = await (await worker.fetch(request('integration/send', message), f.env)).json()
    assert.equal(sent.status, 'sent')
    assert.equal(repeat.messageId, 42)
    assert.equal(repeat.repeated, true)
    assert.equal(calls, 2)
  } finally { globalThis.fetch = originalFetch; f.close() }
})

test('cloud Telegram uncertain network outcome cannot resend', async () => {
  const f = setup()
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls++; throw new Error('network outage') }
  const message = { operationId: 'cloud-message-00002', question: 'Когда?', fileName: 'chat.txt', chunkIndex: 0, excerpt: 'Встреча в 18:30.' }
  try {
    assert.equal((await (await worker.fetch(request('integration/send', message), f.env)).json()).status, 'unknown')
    assert.equal((await (await worker.fetch(request('integration/send', message), f.env)).json()).status, 'unknown')
    assert.equal(calls, 1)
  } finally { globalThis.fetch = originalFetch; f.close() }
})
