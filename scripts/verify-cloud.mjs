import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { DEMO_FILES } from '../src/lib/demo-data.ts'
import { chunkText } from '../src/lib/parser.ts'

process.loadEnvFile('.env')
const deployment = JSON.parse(readFileSync('.local/public-runtime.json', 'utf8'))
if (deployment.provider !== 'cloudflare-workers') throw new Error('Cloud deployment is missing.')
const token = process.env.TELEGRAM_BOT_TOKEN
const userId = Number(process.env.TELEGRAM_TEST_CHAT_ID)
if (!token || !Number.isSafeInteger(userId) || userId <= 0) throw new Error('The local bot token and private test chat ID are required.')
const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId }) })
const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => `${k}=${v}`).join('\n')
const secret = createHmac('sha256', 'WebAppData').update(token).digest()
params.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
const headers = { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': params.toString(), Origin: 'https://wazzup-beijing.github.io' }
const chunks = DEMO_FILES.flatMap((f, index) => chunkText(f.text).map((text, idx) => ({ id: `c-${index}-${idx}`, fileId: `f-${index}`, fileName: f.name, idx, text })))
const cases = [
  { question: 'во сколько и где мы встречаемся с друзьями', expected: ['18:30', 'ленина', '12'], forbidden: ['28 ноября'], file: 'chat-druzya-export.txt' },
  { question: 'На какое время в итоге перенесли посиделки и по какому адресу собираемся?', expected: ['18:30', 'ленина', '12'], forbidden: ['28 ноября'], file: 'chat-druzya-export.txt' },
  { question: 'Когда и в каком кабинете можно обсудить выпускную работу с руководителем?', expected: ['вторник', '16:00', '305'], file: 'konspekt-kursovaya.md' },
  { question: 'До какого числа сдать черновик главы 1?', expected: ['15 декабря'], file: 'konspekt-kursovaya.md' },
  { question: 'Какой пароль от Wi-Fi в кофейне Точка?', mustAbstain: true },
]
async function post(body) {
  const res = await fetch(`${deployment.apiBaseUrl}/api/rag/ask`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(180000) })
  const data = await res.json()
  if (!res.ok) throw new Error(`Cloud check failed (${res.status}): ${data.error}`)
  return data
}
const results = []
const runId = randomUUID()
for (const [i, item] of cases.entries()) {
  const request = { operationId: `cloud-${runId}-${i}`, question: item.question, chunks }
  const result = await post(request)
  const answer = result.answer.toLowerCase()
  const passed = item.mustAbstain ? result.insufficientEvidence : !result.insufficientEvidence && item.expected.every(part => answer.includes(part)) && !(item.forbidden ?? []).some(part => answer.includes(part)) && result.citations.some(c => c.fileName === item.file)
  const record = { ...item, passed, result }
  if (i === 0) { const repeat = await post(request); record.repeat = { repeated: repeat.repeated, sameAnswer: repeat.answer === result.answer, sameOperation: repeat.operationId === result.operationId } }
  results.push(record)
  console.log(JSON.stringify({ case: i + 1, passed, answer: result.answer, durationMs: result.durationMs }))
}
const output = { kind: 'REAL CLOUDFLARE WORKERS AI CHECK; technical signed-initData fixture; no human participants', generatedAt: new Date().toISOString(), apiBaseUrl: deployment.apiBaseUrl, localComputerRequiredByDeployedService: false, corpus: { synthetic: true, files: 4, chunks: chunks.length }, results, passed: results.filter(r => r.passed).length, cases: cases.length, humanParticipants: 0 }
writeFileSync('docs/hw3/evidence/cloud-live.json', JSON.stringify(output, null, 2))
const provisioned = JSON.parse(readFileSync('docs/hw3/evidence/cloud-deployment.json', 'utf8'))
if (provisioned.apiBaseUrl === deployment.apiBaseUrl) writeFileSync('docs/hw3/evidence/cloud-deployment.json', JSON.stringify({ ...provisioned, liveModelBenchmarkCompleted: output.passed === output.cases, benchmarkGeneratedAt: output.generatedAt }, null, 2))
if (output.passed !== output.cases) { console.error('Cloud quality check has failures. Review evidence before switching the bot.'); process.exitCode = 1 }
