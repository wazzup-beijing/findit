import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export class InputError extends Error {}

export function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Нужны данные фрагмента.')
  if (typeof input.operationId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(input.operationId)) throw new InputError('Некорректный номер операции.')
  for (const [key, limit] of [['question', 500], ['fileName', 180], ['excerpt', 1600]]) {
    if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > limit) throw new InputError(`Некорректное поле ${key}.`)
  }
  if (!Number.isSafeInteger(input.chunkIndex) || input.chunkIndex < 0) throw new InputError('Некорректный номер фрагмента.')
  return { operationId: input.operationId, question: input.question.trim(), fileName: input.fileName.trim(), excerpt: input.excerpt.trim(), chunkIndex: input.chunkIndex }
}

export function formatMessage(input) {
  return `FindIT · сохраненный фрагмент\n\nВопрос: ${input.question}\nИсточник: ${input.fileName}, фрагмент ${input.chunkIndex + 1}\n\n${input.excerpt}\n\nОперация: ${input.operationId}`
}

function publicOperation(row, repeated = false) {
  return {
    operationId: row.id, status: row.status, messageId: row.message_id,
    error: row.error, attempts: row.attempts, createdAt: row.created_at,
    updatedAt: row.updated_at, retryAt: row.retry_at, repeated,
  }
}

export function createIntegration({ dbPath, token, fetchImpl = fetch, timeoutMs = 10000 }) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS operations (
      owner TEXT NOT NULL, id TEXT NOT NULL, payload_hash TEXT NOT NULL,
      status TEXT NOT NULL, message_id INTEGER, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retry_at INTEGER,
      PRIMARY KEY (owner, id)
    );
    CREATE TABLE IF NOT EXISTS operation_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL,
      operation_id TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL
    );`)
  const log = (owner, id, event) => db.prepare('INSERT INTO operation_log(owner,operation_id,event,at) VALUES (?,?,?,?)').run(owner, id, event, new Date().toISOString())
  // A crash may occur after Telegram accepted the message. Never resend blindly.
  for (const row of db.prepare("SELECT owner,id FROM operations WHERE status='sending'").all()) {
    db.prepare("UPDATE operations SET status='unknown',error=?,updated_at=? WHERE owner=? AND id=?").run('Сервер перезапущен во время отправки. Проверьте чат; повтор заблокирован.', new Date().toISOString(), row.owner, row.id)
    log(row.owner, row.id, 'recovered_unknown')
  }
  const get = (owner, id) => db.prepare('SELECT * FROM operations WHERE owner=? AND id=?').get(owner, id)

  return {
    close: () => db.close(),
    list(owner) {
      return db.prepare('SELECT * FROM operations WHERE owner=? ORDER BY created_at DESC LIMIT 100').all(owner).map(row => publicOperation(row))
    },
    journal(owner) {
      return db.prepare('SELECT seq,operation_id,event,at FROM operation_log WHERE owner=? ORDER BY seq DESC LIMIT 500').all(owner)
    },
    async send(identity, raw) {
      const input = validateInput(raw)
      const { operationId: id } = input
      const { owner, chatId } = identity
      // Include the configured recipient so changing demo configuration cannot silently redirect a retry.
      const hash = createHash('sha256').update(JSON.stringify({ chatId, ...input })).digest('hex')
      let row = get(owner, id)
      if (row && row.payload_hash !== hash) throw new InputError('Этот номер уже относится к другому содержимому. Обновите результаты поиска.')
      if (row && (row.status !== 'failed' || row.attempts >= 5 || row.retry_at > Date.now())) {
        log(owner, id, 'repeat_suppressed')
        return publicOperation(row, true)
      }
      if (!token) throw new InputError('Отправка еще не настроена: нужен токен бота на сервере.')
      const now = new Date().toISOString()
      db.exec('BEGIN IMMEDIATE')
      try {
        if (!row) {
          db.prepare("INSERT INTO operations(owner,id,payload_hash,status,attempts,created_at,updated_at) VALUES (?,?,?,'sending',1,?,?)").run(owner, id, hash, now, now)
        } else {
          db.prepare("UPDATE operations SET status='sending',error=NULL,retry_at=NULL,attempts=attempts+1,updated_at=? WHERE owner=? AND id=?").run(now, owner, id)
        }
        log(owner, id, row ? 'retry_started' : 'send_started')
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }

      let status = 'unknown', error = null, messageId = null, retryAt = null
      try {
        const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: formatMessage(input), link_preview_options: { is_disabled: true } }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        const result = await response.json()
        if (response.ok && result.ok === true && Number.isSafeInteger(result.result?.message_id)) {
          status = 'sent'; messageId = result.result.message_id
        } else if (result.ok === false && [400, 401, 403, 404, 429].includes(response.status)) {
          status = 'failed'
          error = response.status === 403 ? 'Бот не может написать вам. Откройте бота и нажмите /start.'
            : response.status === 429 ? 'Telegram просит подождать перед повтором.'
            : response.status === 401 ? 'Токен бота недействителен. Проверьте настройки сервера.'
            : 'Telegram отклонил сообщение. Проверьте получателя и запуск бота.'
          if (response.status === 429) retryAt = Date.now() + Math.max(1, Math.min(3600, Number(result.parameters?.retry_after) || 30)) * 1000
        } else {
          error = 'Не удалось подтвердить отправку. Проверьте чат; автоматический повтор заблокирован.'
        }
      } catch {
        // Never expose fetch errors: their URL contains the bot token.
        error = 'Связь прервалась. Сообщение могло дойти. Проверьте чат; повтор заблокирован.'
      }
      db.prepare('UPDATE operations SET status=?,message_id=?,error=?,retry_at=?,updated_at=? WHERE owner=? AND id=?').run(status, messageId, error, retryAt, new Date().toISOString(), owner, id)
      log(owner, id, status)
      row = get(owner, id)
      return publicOperation(row)
    },
  }
}
