import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyTelegramUser } from './auth.mjs'
import { createIntegration, InputError } from './integration.mjs'
import { createOllama, ModelError } from './ollama.mjs'
import { createRag } from './rag.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
try { process.loadEnvFile(resolve(root, '.env')) } catch (e) { if (e.code !== 'ENOENT') throw e }

export function createApp(config = {}) {
  const token = config.token ?? process.env.TELEGRAM_BOT_TOKEN ?? ''
  const demo = config.demo ?? process.env.FINDIT_DEMO_MODE === 'true'
  const chatId = config.chatId ?? process.env.TELEGRAM_TEST_CHAT_ID ?? ''
  const host = config.host ?? process.env.HOST ?? '127.0.0.1'
  if (demo && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Demo mode must bind to loopback only.')
  const integration = config.integration ?? createIntegration({ dbPath: process.env.FINDIT_DB_PATH || resolve(root, '.local/integration.sqlite'), token })
  const rag = config.rag ?? createRag({ provider: createOllama({ baseUrl: process.env.OLLAMA_BASE_URL, embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL, chatModel: process.env.OLLAMA_CHAT_MODEL }), dbPath: process.env.FINDIT_RAG_DB_PATH || resolve(root, '.local/rag.sqlite') })
  const publicOrigin = config.publicOrigin ?? process.env.PUBLIC_ORIGIN
  const extraOrigins = config.allowedOrigins ?? (process.env.FINDIT_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean)
  const maxRagRequests = config.maxRagRequests ?? 1
  let activeRagRequests = 0
  const dist = resolve(root, 'dist')
  const json = (res, code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    res.end(JSON.stringify(body))
  }
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname
      if (path.startsWith('/api/')) {
        const origin = req.headers.origin
        const allowed = new Set([publicOrigin || `http://${req.headers.host}`, ...extraOrigins])
        if (origin && !allowed.has(origin)) return json(res, 403, { error: 'Запрос с другого сайта запрещен.' })
        if (origin) {
          res.setHeader('Access-Control-Allow-Origin', origin)
          res.setHeader('Vary', 'Origin')
        }
        if (req.method === 'OPTIONS') {
          res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data', 'Access-Control-Max-Age': '600' })
          return res.end()
        }
      }
      if (path === '/api/integration/status' && req.method === 'GET') return json(res, 200, { enabled: Boolean(token && (!demo || chatId)), mode: demo ? 'local-demo' : 'telegram', configured: Boolean(token) })
      if (path === '/api/rag/status' && req.method === 'GET') return json(res, 200, await rag.status())
      if (path.startsWith('/api/')) {
        let identity
        try {
          const initData = req.headers['x-telegram-init-data']
          identity = initData ? verifyTelegramUser(initData, token) : demo ? { owner: 'local-demo', chatId } : null
        } catch { /* respond without leaking signed user data */ }
        if (!identity) return json(res, 401, { error: 'Откройте приложение через Telegram. Для локальной проверки настройте демо-режим сервера.' })
        if (path === '/api/integration/operations' && req.method === 'GET') return json(res, 200, { operations: integration.list(identity.owner), journal: integration.journal(identity.owner) })
        if (path === '/api/rag/operations' && req.method === 'GET') return json(res, 200, rag.journal(identity.owner))
        if (['/api/integration/send', '/api/rag/ask'].includes(path) && req.method === 'POST') {
          if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'Нужен JSON.' })
          const chunks = []
          let bytes = 0
          for await (const chunk of req) {
            bytes += chunk.length
            if (bytes > (path === '/api/rag/ask' ? 350000 : 16000)) return json(res, 413, { error: 'Слишком много данных для учебного режима.' })
            chunks.push(chunk)
          }
          let input
          try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return json(res, 400, { error: 'Некорректный JSON.' }) }
          if (path === '/api/rag/ask') {
            if (activeRagRequests >= maxRagRequests) {
              res.setHeader('Retry-After', '5')
              return json(res, 429, { error: 'Модель сейчас обрабатывает другой вопрос. Подождите несколько секунд и повторите тот же запрос.' })
            }
            activeRagRequests++
            try { return json(res, 200, await rag.ask(identity.owner, input)) }
            finally { activeRagRequests-- }
          }
          if (!identity.chatId) return json(res, 400, { error: 'Для отправки в Telegram задайте TELEGRAM_TEST_CHAT_ID на сервере.' })
          return json(res, 200, await integration.send(identity, input))
        }
        return json(res, 404, { error: 'Маршрут не найден.' })
      }
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end() }
      const relative = decodeURIComponent(path).replace(/^\/+/, '')
      const target = resolve(dist, relative || 'index.html')
      if (!target.startsWith(dist + sep)) { res.writeHead(404); return res.end() }
      const file = existsSync(target) && extname(target) ? target : resolve(dist, 'index.html')
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
      const data = readFileSync(file)
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': file.endsWith('.html') ? 'no-cache' : 'public,max-age=3600' })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (e) {
      json(res, e instanceof InputError ? 400 : e instanceof ModelError ? 502 : 500, { error: e instanceof InputError || e instanceof ModelError ? e.message : 'Ошибка сервера. Повторите проверку статуса операции.' })
    }
  })
  server.on('close', () => { integration.close(); rag.close() })
  return { server, host }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, host } = createApp()
  server.listen(Number(process.env.PORT) || 3001, host, () => console.log(`FindIT server: http://${host}:${server.address().port}`))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)))
}
