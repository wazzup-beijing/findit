import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createRag } from '../server/rag.mjs'
import { createOllama } from '../server/ollama.mjs'
import { DEMO_FILES } from '../src/lib/demo-data.ts'
import { chunkText } from '../src/lib/parser.ts'
import { searchChunks } from '../src/lib/search.ts'

try { process.loadEnvFile('.env') } catch { /* defaults are local */ }
const provider = createOllama({ embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL, chatModel: process.env.OLLAMA_CHAT_MODEL })
const status = await provider.status()
if (!status.ready) throw new Error('Локальные модели не готовы. Запустите Ollama и скачайте модели.')
const chunks = DEMO_FILES.flatMap((f, index) => chunkText(f.text).map((text, idx) => ({ id: `c-${index}-${idx}`, fileId: `f-${index}`, fileName: f.name, idx, text })))
const oldChunks = chunks.map(c => ({ id: c.id, file_id: c.fileId, user_id: 'technical-check', idx: c.idx, text: c.text }))
const fileNames = new Map(chunks.map(c => [c.fileId, c.fileName]))
const cases = [
  { question: 'во сколько и где мы встречаемся с друзьями', expected: ['18:30', 'ленина', '12'], file: 'chat-druzya-export.txt' },
  { question: 'На какое время в итоге перенесли посиделки и по какому адресу собираемся?', expected: ['18:30', 'ленина', '12'], forbidden: ['28 ноября'], file: 'chat-druzya-export.txt' },
  { question: 'Когда и в каком кабинете можно обсудить выпускную работу с руководителем?', expected: ['вторник', '16:00', '305'], file: 'konspekt-kursovaya.md' },
  { question: 'До какого числа сдать черновик главы 1?', expected: ['15 декабря'], file: 'konspekt-kursovaya.md' },
  { question: 'Какой пароль от Wi-Fi в кофейне Точка?', expected: [], file: null, mustAbstain: true },
]
mkdirSync('.local', { recursive: true })
mkdirSync('docs/hw3/evidence', { recursive: true })
const runId = randomUUID()
const rag = createRag({ provider, dbPath: '.local/rag-evidence.sqlite' })
const results = []
try {
  for (const [i, item] of cases.entries()) {
    const request = { operationId: `rag-${runId}-${i}`, question: item.question, chunks }
    const t0 = performance.now()
    const lexical = searchChunks(item.question, oldChunks, fileNames)
    const lexicalMs = performance.now() - t0
    const result = await rag.ask('technical-check', request)
    const text = result.answer.toLowerCase()
    const passed = item.mustAbstain ? result.insufficientEvidence : !result.insufficientEvidence && item.expected.every(part => text.includes(part)) && !(item.forbidden ?? []).some(part => text.includes(part)) && result.citations.some(c => c.fileName === item.file)
    const baselineText = lexical.map(h => h.excerpt).join(' ').toLowerCase()
    const baselinePassed = item.mustAbstain ? lexical.length === 0 : item.expected.every(part => baselineText.includes(part)) && lexical.some(h => fileNames.get(h.chunk.file_id) === item.file)
    results.push({ ...item, ragPassed: passed, lexicalContainsExpectedFact: baselinePassed, lexicalMs, lexical, rag: result })
    console.log(JSON.stringify({ case: i + 1, ragPassed: passed, durationMs: result.durationMs, answer: result.answer }))
    if (i === 0) {
      const repeated = await rag.ask('technical-check', request)
      results[0].repeat = { repeated: repeated.repeated, sameAnswer: repeated.answer === result.answer, sameOperation: repeated.operationId === result.operationId }
    }
  }
  // Real connection refusal, without shutting down the user's Ollama process.
  let offline = true
  const unavailable = createOllama({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 2000 })
  const faultProvider = { ...provider, embed: texts => (offline ? unavailable : provider).embed(texts) }
  const fault = createRag({ provider: faultProvider, dbPath: '.local/rag-fault-evidence.sqlite' })
  const faultInput = { operationId: `fault-${runId}`, question: cases[0].question, chunks }
  let faultMessage
  try {
    try { await fault.ask('technical-check', faultInput) } catch (e) { faultMessage = e.message }
    const failedJournal = fault.journal('technical-check')
    offline = false
    const recovered = await fault.ask('technical-check', faultInput)
    const models = await (await fetch('http://127.0.0.1:11434/api/tags')).json()
    const output = {
      kind: 'REAL LOCAL MODEL CHECK — NO HUMAN PARTICIPANTS', generatedAt: new Date().toISOString(), runId,
      corpus: { synthetic: true, files: DEMO_FILES.length, chunks: chunks.length }, models,
      evaluation: 'Expected substrings, expected source and abstention; not a comprehensive semantic quality measure. TF-IDF checked for presence of expected fact in shown excerpts; it does not generate an answer.',
      results, summary: { ragPassed: results.filter(r => r.ragPassed).length, cases: cases.length, lexicalContainsExpectedFact: results.filter(r => r.lexicalContainsExpectedFact).length },
      fault: { kind: 'real HTTP request to closed loopback port', message: faultMessage, failedJournal, recoveredOperation: recovered.operationId, recovered: !recovered.insufficientEvidence, journal: fault.journal('technical-check') },
      journal: rag.journal('technical-check'), humanParticipants: 0,
    }
    writeFileSync('docs/hw3/evidence/rag-live.json', JSON.stringify(output, null, 2))
    console.log(JSON.stringify(output.summary))
  } finally { fault.close() }
} finally { rag.close() }
