// Разбор загруженных файлов в единый текст и нарезка на фрагменты (чанки).

export interface ParsedFile {
  kind: string
  text: string
}

interface TgMessage {
  date?: string
  from?: string
  text?: string | Array<string | { text?: string }>
}

interface TgExport {
  name?: string
  messages?: TgMessage[]
}

function msgText(t: TgMessage['text']): string {
  if (typeof t === 'string') return t
  if (Array.isArray(t)) return t.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('')
  return ''
}

/** Экспорт чата Telegram (result.json) -> читаемый текст "дата | автор: сообщение" */
function parseTelegramJson(json: unknown): string {
  const data = json as TgExport
  const msgs = Array.isArray(data?.messages) ? data.messages : []
  return msgs
    .map((m) => {
      const body = msgText(m.text).trim()
      if (!body) return null
      const date = (m.date ?? '').replace('T', ' ').slice(0, 16)
      const from = m.from ?? ''
      return `${date} | ${from}: ${body}`
    })
    .filter(Boolean)
    .join('\n')
}

/** CSV: первая строка - заголовок, каждая строка - "колонка: значение" */
function parseCsv(text: string): string {
  const rows = text.split(/\r?\n/).filter((r) => r.trim())
  if (rows.length < 2) return text
  const splitRow = (r: string) => r.split(/[;,\t]/).map((c) => c.trim().replace(/^"|"$/g, ''))
  const head = splitRow(rows[0])
  return rows
    .slice(1)
    .map((r) =>
      splitRow(r)
        .map((c, i) => (head[i] && c ? `${head[i]}: ${c}` : c))
        .filter(Boolean)
        .join(', '),
    )
    .join('\n')
}

export function parseFile(name: string, raw: string): ParsedFile {
  const lower = name.toLowerCase()
  if (lower.endsWith('.json')) {
    try {
      const json = JSON.parse(raw)
      const text = parseTelegramJson(json)
      if (!text.trim()) throw new Error('В JSON не нашлись сообщения Telegram (нужен result.json из экспорта чата).')
      return { kind: 'tg-export', text }
    } catch (e) {
      if (e instanceof SyntaxError) throw new Error('Файл не похож на JSON. Поддерживается result.json из экспорта чата Telegram.')
      throw e
    }
  }
  if (lower.endsWith('.csv')) {
    const text = parseCsv(raw)
    if (!text.trim()) throw new Error('CSV пустой или не удалось прочитать строки.')
    return { kind: 'csv', text }
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    if (!raw.trim()) throw new Error('Файл пустой - нечего индексировать.')
    return { kind: lower.endsWith('.md') ? 'md' : 'txt', text: raw }
  }
  throw new Error(`Формат «${lower.split('.').pop()}» пока не поддерживается. Сейчас принимаем .txt, .md, .csv и .json (выгрузку чата Telegram).`)
}

/** Нарезка текста на фрагменты по абзацам, максимум ~600 символов */
export function chunkText(text: string, maxLen = 600): string[] {
  const parts = text.split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean)
  const chunks: string[] = []
  let buf = ''
  for (const p of parts) {
    if (buf && buf.length + p.length + 1 > maxLen) {
      chunks.push(buf)
      buf = ''
    }
    if (p.length > maxLen) {
      for (let i = 0; i < p.length; i += maxLen) chunks.push(p.slice(i, i + maxLen))
      continue
    }
    buf = buf ? `${buf}\n${p}` : p
  }
  if (buf) chunks.push(buf)
  return chunks
}
