import { InputError } from './errors.mjs'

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

