import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { InputError } from './errors.mjs'
import { retrieve, validateAnswer, validateRagInput } from './rag-core.mjs'
export { cosine, retrieve, validateAnswer, validateRagInput } from './rag-core.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')

export function createRag({ provider, dbPath = ':memory:' }) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS embeddings (owner TEXT, model TEXT, hash TEXT, vector TEXT NOT NULL, PRIMARY KEY(owner,model,hash));
    CREATE TABLE IF NOT EXISTS rag_runs (owner TEXT, id TEXT, hash TEXT, status TEXT, result TEXT, error TEXT, at TEXT, PRIMARY KEY(owner,id));
    CREATE TABLE IF NOT EXISTS rag_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, operation_id TEXT, event TEXT, at TEXT);`)
  db.prepare("UPDATE rag_runs SET status='failed',error='Сервер перезапущен во время поиска. Повторите тот же запрос.' WHERE status='processing'").run()
  const log = (owner, id, event) => db.prepare('INSERT INTO rag_log(owner,operation_id,event,at) VALUES (?,?,?,?)').run(owner, id, event, new Date().toISOString())
  const modelKey = `${provider.embeddingModel}@v1`
  return {
    close: () => db.close(),
    status: () => provider.status(),
    journal(owner) {
      return {
        operations: db.prepare('SELECT id,status,error,at FROM rag_runs WHERE owner=? ORDER BY at DESC LIMIT 100').all(owner),
        journal: db.prepare('SELECT seq,operation_id,event,at FROM rag_log WHERE owner=? ORDER BY seq DESC LIMIT 500').all(owner),
      }
    },
    async ask(owner, raw) {
      const input = validateRagInput(raw)
      const id = input.operationId
      const hash = digest(JSON.stringify({ ...input, embeddingModel: provider.embeddingModel, chatModel: provider.chatModel }))
      const previous = db.prepare('SELECT * FROM rag_runs WHERE owner=? AND id=?').get(owner, id)
      if (previous && previous.hash !== hash) throw new InputError('Номер запроса уже используется для другого вопроса или набора файлов.')
      if (previous?.status === 'completed') { log(owner, id, 'repeat_cached'); return { ...JSON.parse(previous.result), repeated: true } }
      if (previous?.status === 'processing') throw new InputError('Этот запрос еще выполняется. Дождитесь ответа и повторите с тем же номером.')
      db.prepare("INSERT INTO rag_runs(owner,id,hash,status,at) VALUES (?,?,?,'processing',?) ON CONFLICT(owner,id) DO UPDATE SET status='processing',error=NULL").run(owner, id, hash, new Date().toISOString())
      const started = performance.now()
      try {
        log(owner, id, 'request_started')
        const vectors = [], missing = []
        for (let i = 0; i < input.chunks.length; i++) {
          const chunkHash = digest(input.chunks[i].text)
          const cached = db.prepare('SELECT vector FROM embeddings WHERE owner=? AND model=? AND hash=?').get(owner, modelKey, chunkHash)
          if (cached) vectors[i] = JSON.parse(cached.vector)
          else missing.push({ index: i, hash: chunkHash, text: input.chunks[i].text })
        }
        for (let i = 0; i < missing.length; i += 16) {
          const batch = missing.slice(i, i + 16)
          const embedded = await provider.embed(batch.map(c => c.text))
          for (let j = 0; j < batch.length; j++) {
            vectors[batch[j].index] = embedded[j]
            db.prepare('INSERT OR REPLACE INTO embeddings(owner,model,hash,vector) VALUES (?,?,?,?)').run(owner, modelKey, batch[j].hash, JSON.stringify(embedded[j]))
          }
        }
        log(owner, id, `index_ready:${input.chunks.length}:new=${missing.length}`)
        let answer = validateAnswer(null, []), sources = [], usage = { promptTokens: 0, outputTokens: 0 }
        if (input.chunks.length) {
          const [queryVector] = await provider.embed([input.question])
          sources = retrieve(input.question, input.chunks, vectors, queryVector)
          log(owner, id, `retrieved:${sources.length}`)
          const context = sources.map(({ sourceId, fileName, idx, text }) => ({ sourceId, fileName, fragment: idx + 1, text }))
          let generated = await provider.generate(input.question, context)
          usage = generated.usage
          answer = validateAnswer(generated.output, sources)
          if (answer.insufficientEvidence && generated.output?.insufficientEvidence === false) {
            log(owner, id, 'validation_retry')
            generated = await provider.generate(input.question, context, true)
            usage = { promptTokens: (usage.promptTokens ?? 0) + (generated.usage.promptTokens ?? 0), outputTokens: (usage.outputTokens ?? 0) + (generated.usage.outputTokens ?? 0) }
            answer = validateAnswer(generated.output, sources)
          }
          log(owner, id, answer.insufficientEvidence ? 'answer_withheld' : 'answer_validated')
        }
        const result = { operationId: id, ...answer, sources, durationMs: Math.round(performance.now() - started), indexedChunks: input.chunks.length, newEmbeddings: missing.length, chatModel: provider.chatModel, embeddingModel: provider.embeddingModel, usage, repeated: false }
        db.prepare("UPDATE rag_runs SET status='completed',result=?,error=NULL WHERE owner=? AND id=?").run(JSON.stringify(result), owner, id)
        log(owner, id, 'completed')
        return result
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Ошибка локальной модели.'
        db.prepare("UPDATE rag_runs SET status='failed',error=? WHERE owner=? AND id=?").run(message, owner, id)
        log(owner, id, 'failed')
        throw error
      }
    },
  }
}
