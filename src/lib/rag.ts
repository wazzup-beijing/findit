import { apiUrl } from './api'

export type SearchMode = 'rag' | 'lexical'

export interface RagResponse {
  operationId: string
  answer: string
  insufficientEvidence: boolean
  citations: { sourceId: string; chunkId: string; fileId: string; fileName: string; chunkIndex: number; quote: string }[]
  sources: { sourceId: string; id: string; fileId: string; fileName: string; idx: number; text: string; score: number }[]
  durationMs: number
  indexedChunks: number
  newEmbeddings: number
  chatModel: string
  embeddingModel: string
  usage: { promptTokens: number | null; outputTokens: number | null }
  repeated: boolean
}

export async function ragRequest<T>(path: string, input?: unknown): Promise<T> {
  const res = await fetch(apiUrl(`rag/${path}`), {
    method: input ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': window.Telegram?.WebApp?.initData ?? '' },
    body: input ? JSON.stringify(input) : undefined,
    signal: AbortSignal.timeout(240000),
  })
  if (!res.headers.get('content-type')?.includes('application/json')) throw new Error('Сервер RAG не запущен. Запустите npm run server и Ollama.')
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Не удалось выполнить локальный RAG-поиск.')
  return data as T
}
