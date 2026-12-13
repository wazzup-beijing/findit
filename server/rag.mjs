import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { InputError } from './integration.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
const terms = text => text.toLowerCase().replace(/ё/g, 'е').match(/[а-яa-z0-9]{3,}/g) ?? []

export function cosine(a, b) {
  if (a.length !== b.length || !a.length) throw new Error('Размерности эмбеддингов не совпадают. Очистите локальный индекс после смены модели.')
  let dot = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2 }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0
}

export function retrieve(question, chunks, vectors, queryVector) {
  const queryTerms = new Set(terms(question))
  const scored = chunks.map((chunk, index) => {
    const words = new Set(terms(chunk.text))
    const lexical = [...queryTerms].filter(word => words.has(word)).length / Math.max(1, queryTerms.size)
    const semantic = cosine(vectors[index], queryVector)
    return { ...chunk, score: semantic * 0.85 + lexical * 0.15, semantic }
  }).sort((a, b) => b.score - a.score)
  const selected = []
  // Include adjacent fragments, so a later correction isn't hidden by the 600-character boundary.
  for (const hit of scored.slice(0, 3)) {
    for (const candidate of [hit, ...scored.filter(c => c.fileId === hit.fileId && Math.abs(c.idx - hit.idx) === 1).sort((a, b) => a.idx - b.idx)]) {
      if (!selected.some(s => s.id === candidate.id)) selected.push(candidate)
    }
  }
  return selected.slice(0, 8).map((chunk, i) => ({ sourceId: `S${i + 1}`, ...chunk }))
}

export function validateAnswer(output, sources) {
  const refusal = { answer: 'В загруженных материалах недостаточно данных для подтвержденного ответа.', insufficientEvidence: true, citations: [] }
  if (!output || typeof output.answer !== 'string' || typeof output.insufficientEvidence !== 'boolean' || !Array.isArray(output.citations) || output.insufficientEvidence) return refusal
  if (!output.answer.trim() || output.answer.length > 3000 || !output.citations.length || output.citations.length > 8) return refusal
  const citations = []
  for (const citation of output.citations) {
    const source = sources.find(s => s.sourceId === citation?.sourceId)
    if (!source || typeof citation.quote !== 'string' || !citation.quote.trim() || citation.quote.length > 500 || !source.text.includes(citation.quote)) return refusal
    citations.push({ sourceId: source.sourceId, chunkId: source.id, fileId: source.fileId, fileName: source.fileName, chunkIndex: source.idx, quote: citation.quote })
  }
  // Message timestamps do not prove an event date. Reject invented natural-language dates
  // and clock times even when another portion of the answer has a real citation.
  const citedText = citations.map(c => c.quote).join('\n').toLowerCase()
  const dates = output.answer.toLowerCase().match(/\b\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+\d{4}(?:\s+года)?)?/g) ?? []
  const times = output.answer.match(/\b\d{1,2}:\d{2}\b/g) ?? []
  if ([...dates, ...times].some(fact => !citedText.includes(fact))) return refusal
  return { answer: output.answer.trim(), insufficientEvidence: false, citations }
}

export function validateRagInput(raw) {
  if (!raw || typeof raw.operationId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(raw.operationId)) throw new InputError('Нужен корректный номер поискового запроса.')
  if (typeof raw.question !== 'string' || !raw.question.trim() || raw.question.length > 500) throw new InputError('Вопрос должен содержать от 1 до 500 символов.')
  if (!Array.isArray(raw.chunks) || raw.chunks.length > 200) throw new InputError('В учебном режиме поддерживается до 200 фрагментов.')
  const chunks = raw.chunks.map(c => {
    if (!c || !['id', 'fileId', 'fileName', 'text'].every(k => typeof c[k] === 'string' && c[k].trim()) || c.text.length > 1500 || c.fileName.length > 255 || c.id.length > 100 || c.fileId.length > 100 || !Number.isSafeInteger(c.idx) || c.idx < 0) throw new InputError('Некорректные данные источника.')
    return { id: c.id, fileId: c.fileId, fileName: c.fileName, text: c.text, idx: c.idx }
  }).sort((a, b) => a.fileId.localeCompare(b.fileId) || a.idx - b.idx || a.id.localeCompare(b.id))
  if (new Set(chunks.map(c => c.id)).size !== chunks.length || new Set(chunks.map(c => `${c.fileId}:${c.idx}`)).size !== chunks.length) throw new InputError('Повторяющиеся номера фрагментов.')
  return { operationId: raw.operationId, question: raw.question.trim(), chunks }
}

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
