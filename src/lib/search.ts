// Поиск по смыслу в MVP: TF-IDF по фрагментам с учетом стоп-слов и простой нормализации русского текста.
// В задании ДЗ2 честно указываем: упрощенный поиск вместо эмбеддингов, эмбеддинги - следующий шаг.

import type { ChunkRecord } from './storage'

const STOP_WORDS = new Set(
  ('и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее сейчас были куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между сколько вообще самый очень очень это про это про проще скажи найди где когда восколько какой какая какие какие каково почему зачем'.split(' ')),
)

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-я0-9]+/i)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t))
}

export interface SearchHit {
  chunk: ChunkRecord
  score: number
  excerpt: string
  position: string
}

/** Индекс: документ = один чанк */
export function searchChunks(question: string, chunks: ChunkRecord[], fileNames: Map<string, string>): SearchHit[] {
  const qTokens = tokenize(question)
  if (!qTokens.length || !chunks.length) return []

  // idf по коллекции чанков
  const df = new Map<string, number>()
  const chunkTokens = chunks.map((c) => {
    const toks = tokenize(c.text)
    const uniq = new Set(toks)
    for (const t of uniq) df.set(t, (df.get(t) ?? 0) + 1)
    return toks
  })
  const N = chunks.length
  const idf = (t: string) => Math.log(1 + N / (1 + (df.get(t) ?? 0)))

  const qSet = new Set(qTokens)
  const hits: SearchHit[] = []
  chunks.forEach((chunk, i) => {
    const toks = chunkTokens[i]
    if (!toks.length) return
    const tf = new Map<string, number>()
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)
    let score = 0
    const matched = new Set<string>()
    for (const t of qSet) {
      const f = tf.get(t) ?? 0
      if (f > 0) {
        score += idf(t) * (f / toks.length)
        matched.add(t)
      }
    }
    // Бонус: нашлись все значимые слова вопроса
    if (matched.size === qSet.size && qSet.size > 0) score *= 1.5
    // Бонус: слова вопроса встречаются рядом (окно 40 символов)
    const lower = chunk.text.toLowerCase().replace(/ё/g, 'е')
    const positions: number[] = []
    for (const t of matched) {
      const p = lower.indexOf(t)
      if (p >= 0) positions.push(p)
    }
    if (positions.length > 1) {
      const span = Math.max(...positions) - Math.min(...positions)
      if (span < 120) score *= 1.3
    }
    if (score <= 0) return

    // Отрывок вокруг первого совпадения
    const anchor = positions.length ? Math.min(...positions) : 0
    const start = Math.max(0, anchor - 90)
    const end = Math.min(chunk.text.length, anchor + 260)
    let excerpt = chunk.text.slice(start, end).trim()
    if (start > 0) excerpt = '…' + excerpt
    if (end < chunk.text.length) excerpt = excerpt + '…'

    const fname = fileNames.get(chunk.file_id) ?? ''
    hits.push({
      chunk,
      score,
      excerpt,
      position: `фрагмент ${chunk.idx + 1} из файла «${fname}»`,
    })
  })

  return hits.sort((a, b) => b.score - a.score).slice(0, 3)
}

export function highlight(excerpt: string, question: string): string {
  const words = [...new Set(tokenize(question))]
  let html = excerpt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  for (const w of words) {
    const re = new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-zа-я0-9]*)`, 'gi')
    html = html.replace(re, '<mark>$1</mark>')
  }
  return html
}
