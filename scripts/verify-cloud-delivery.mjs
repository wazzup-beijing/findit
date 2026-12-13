import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

process.loadEnvFile('.env')
const deployment = JSON.parse(readFileSync('.local/public-runtime.json', 'utf8'))
const benchmark = JSON.parse(readFileSync('docs/hw3/evidence/cloud-live.json', 'utf8'))
const id = Number(process.env.TELEGRAM_TEST_CHAT_ID)
const token = process.env.TELEGRAM_BOT_TOKEN
if (!Number.isSafeInteger(id) || id <= 0 || !token) throw new Error('Configured private test chat and bot token required.')
const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) })
const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => `${k}=${v}`).join('\n')
const secret = createHmac('sha256', 'WebAppData').update(token).digest()
params.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
const record = benchmark.results[0]
const citation = record.result.citations.find(c => c.quote.includes('18:30'))
if (!citation) throw new Error('Verified cloud citation not found.')
const input = { operationId: `cloud-message-${randomUUID()}`, question: record.question, fileName: citation.fileName, chunkIndex: citation.chunkIndex, excerpt: citation.quote }
async function send() {
  const res = await fetch(`${deployment.apiBaseUrl}/api/integration/send`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': params.toString(), Origin: 'https://wazzup-beijing.github.io' }, body: JSON.stringify(input) })
  const data = await res.json()
  if (!res.ok) throw new Error(`Cloud delivery HTTP ${res.status}`)
  return data
}
const sent = await send()
const repeat = await send()
const result = { kind: 'REAL CLOUD WORKER → TELEGRAM; technical signed-initData fixture; synthetic text and configured private recipient', generatedAt: new Date().toISOString(), apiBaseUrl: deployment.apiBaseUrl, input, sent, repeat, duplicateSuppressed: sent.status === 'sent' && repeat.repeated && sent.messageId === repeat.messageId }
writeFileSync('docs/hw3/evidence/cloud-telegram-live.json', JSON.stringify(result, null, 2))
if (!result.duplicateSuppressed) throw new Error('Cloud Telegram delivery did not pass.')
console.log(JSON.stringify({ sent: sent.status, messageId: sent.messageId, duplicateSuppressed: true }))
