import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createIntegration } from '../server/integration.mjs'

process.loadEnvFile('.env')
const token = process.env.TELEGRAM_BOT_TOKEN
const chatId = process.env.TELEGRAM_TEST_CHAT_ID
if (!token || !chatId) throw new Error('В локальном .env нужны TELEGRAM_BOT_TOKEN и TELEGRAM_TEST_CHAT_ID.')
mkdirSync('docs/hw3/evidence', { recursive: true })
const request = {
  operationId: `hw3-telegram-${randomUUID()}`, question: 'Во сколько и где в итоге встреча?',
  fileName: 'chat-druzya-export.txt', chunkIndex: 1,
  excerpt: '2026-11-29 10:16 | Якель Александр: Принял, значит суббота 18:30, кофейня Точка на Ленина 12',
}
const identity = { owner: 'technical-check', chatId }
const dbPath = '.local/telegram-evidence.sqlite'
const apiResponses = []
async function observedFetch(url, options) {
  const res = await fetch(url, options)
  const body = await res.clone().json()
  apiResponses.push({ httpStatus: res.status, ok: body.ok, errorCode: body.error_code, message: body.ok ? { messageId: body.result.message_id, date: body.result.date, text: body.result.text, chatType: body.result.chat.type } : undefined })
  return res
}
// Wrong secret for the same bot ID guarantees rejection, without changing settings or contacting another bot.
const invalidToken = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')
let service = createIntegration({ dbPath, token: invalidToken, fetchImpl: observedFetch })
try {
  const failed = await service.send(identity, request)
  if (failed.status !== 'failed') throw new Error('Проверка отказа не дала однозначного результата; отправку останавливаем.')
  service.close()
  service = createIntegration({ dbPath, token, fetchImpl: observedFetch })
  const sent = await service.send(identity, request)
  const repeated = await service.send(identity, request)
  const evidence = {
    kind: 'REAL TELEGRAM BOT API — synthetic text, private test recipient', generatedAt: new Date().toISOString(), request,
    failed, sent, repeated, apiResponses, externalCalls: apiResponses.length,
    duplicateSuppressed: sent.status === 'sent' && repeated.messageId === sent.messageId && repeated.repeated,
    journal: service.journal(identity.owner),
  }
  writeFileSync('docs/hw3/evidence/telegram-live.json', JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify({ failed: failed.status, sent: sent.status, messageId: sent.messageId, duplicateSuppressed: evidence.duplicateSuppressed }))
} finally { service.close() }
