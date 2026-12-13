import { InputError } from './errors.mjs'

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

