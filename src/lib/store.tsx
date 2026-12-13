import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createStorage, type ChunkRecord, type EventRecord, type FileRecord, type Storage } from './storage'
import { getTgContext, type TgContext } from './telegram'
import { parseFile, chunkText } from './parser'
import { searchChunks, type SearchHit } from './search'
import { DEMO_FILES } from './demo-data'
import { ragRequest, type RagResponse, type SearchMode } from './rag'

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

export interface QueryResult {
  id: string
  question: string
  hits: (SearchHit & { fileName: string })[]
  durationMs: number
  createdAt: string
  mode: SearchMode
  rag?: RagResponse
}

interface StoreState {
  tg: TgContext
  storageMode: 'local' | 'supabase'
  ready: boolean
  error: string | null
  files: FileRecord[]
  events: EventRecord[]
  results: QueryResult[]
  busy: boolean
  uploadFiles: (files: FileList | File[]) => Promise<void>
  uploadDemo: () => Promise<void>
  removeFile: (fileId: string) => Promise<void>
  ask: (question: string, mode: SearchMode, operationId?: string) => Promise<void>
  clearError: () => void
  reload: () => Promise<void>
}

const StoreContext = createContext<StoreState | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const storageRef = useRef<Storage | null>(null)
  if (!storageRef.current) storageRef.current = createStorage()
  const storage = storageRef.current

  const [tg] = useState<TgContext>(() => getTgContext())
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [files, setFiles] = useState<FileRecord[]>([])
  const [events, setEvents] = useState<EventRecord[]>([])
  const [results, setResults] = useState<QueryResult[]>([])
  const [busy, setBusy] = useState(false)

  const logEvent = useCallback(
    async (type: EventRecord['type'], payload: Record<string, unknown>, durationMs: number | null = null, isTest = false) => {
      const ev: EventRecord = {
        id: uid(),
        user_id: tg.userId,
        type,
        payload,
        duration_ms: durationMs,
        is_test: isTest,
        created_at: new Date().toISOString(),
      }
      try {
        await storage.addEvent(ev)
        setEvents((prev) => [ev, ...prev])
      } catch {
        /* событие не критично - не ломаем сценарий */
      }
    },
    [storage, tg.userId],
  )

  const reload = useCallback(async () => {
    const [f, e] = await Promise.all([storage.listFiles(tg.userId), storage.listEvents(tg.userId)])
    setFiles(f)
    setEvents(e)
  }, [storage, tg.userId])

  useEffect(() => {
    reload()
      .then(() => setReady(true))
      .catch((e: Error) => {
        setError(`Не удалось загрузить данные: ${e.message}`)
        setReady(true)
      })
  }, [reload])

  const fail = useCallback(
    (message: string, payload: Record<string, unknown> = {}) => {
      setError(message)
      void logEvent('error', { message, ...payload })
    },
    [logEvent],
  )

  const saveParsed = useCallback(
    async (name: string, kind: string, size: number, text: string, isTest: boolean) => {
      const file: FileRecord = {
        id: uid(),
        user_id: tg.userId,
        name,
        kind,
        size,
        is_test: isTest,
        created_at: new Date().toISOString(),
      }
      const chunks: ChunkRecord[] = chunkText(text).map((t, i) => ({
        id: uid(),
        file_id: file.id,
        user_id: tg.userId,
        idx: i,
        text: t,
      }))
      if (!chunks.length) throw new Error('В файле не нашлось текста для индексации.')
      await storage.addFile(file, chunks)
      await logEvent('file_upload', { file_id: file.id, name, kind, size, chunks: chunks.length }, null, isTest)
      return file
    },
    [storage, tg.userId, logEvent],
  )

  const uploadFiles = useCallback(
    async (list: FileList | File[]) => {
      setBusy(true)
      setError(null)
      const started = performance.now()
      try {
        for (const f of Array.from(list)) {
          try {
            const raw = await f.text()
            const parsed = parseFile(f.name, raw)
            await saveParsed(f.name, parsed.kind, f.size, parsed.text, false)
          } catch (e) {
            fail(`Файл «${f.name}»: ${(e as Error).message}`, { file: f.name })
          }
        }
        await reload()
      } finally {
        setBusy(false)
        void started
      }
    },
    [saveParsed, reload, fail],
  )

  const uploadDemo = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      for (const d of DEMO_FILES) {
        await saveParsed(d.name, d.kind, d.text.length, d.text, true)
      }
      await reload()
    } catch (e) {
      fail(`Не удалось загрузить учебные данные: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }, [saveParsed, reload, fail])

  const removeFile = useCallback(
    async (fileId: string) => {
      setBusy(true)
      setError(null)
      try {
        await storage.deleteFile(fileId, tg.userId)
        await logEvent('file_delete', { file_id: fileId })
        await reload()
      } catch (e) {
        fail(`Не удалось удалить файл: ${(e as Error).message}`)
      } finally {
        setBusy(false)
      }
    },
    [storage, tg.userId, reload, logEvent, fail],
  )

  const ask = useCallback(
    async (question: string, mode: SearchMode, operationId: string = crypto.randomUUID()) => {
      const q = question.trim()
      if (!q) {
        fail('Напишите вопрос текстом - пустой запрос искать не умеем.', { reason: 'empty_query' })
        return
      }
      setBusy(true)
      setError(null)
      const t0 = performance.now()
      try {
        const [chunks, freshFiles] = await Promise.all([storage.listChunks(tg.userId), storage.listFiles(tg.userId)])
        const names = new Map(freshFiles.map((f) => [f.id, f.name]))
        const rag = mode === 'rag' ? await ragRequest<RagResponse>('ask', {
          operationId,
          question: q,
          chunks: chunks.filter(c => names.has(c.file_id)).map(c => ({ id: c.id, fileId: c.file_id, fileName: names.get(c.file_id), idx: c.idx, text: c.text })),
        }) : undefined
        const hits = rag ? rag.citations.map(c => ({
          chunk: { id: c.chunkId, file_id: c.fileId, user_id: tg.userId, idx: c.chunkIndex, text: c.quote },
          fileName: c.fileName, score: 1, excerpt: c.quote, position: `${c.sourceId} · фрагмент ${c.chunkIndex + 1}`,
        })) : searchChunks(q, chunks, names).map((h) => ({ ...h, fileName: names.get(h.chunk.file_id) ?? 'без имени' }))
        const durationMs = Math.round(performance.now() - t0)
        await logEvent('query', { question: q, chunks_total: chunks.length, mode, operation_id: operationId }, durationMs)
        await logEvent(hits.length ? 'query_hit' : 'query_miss', { question: q, hits: hits.length, mode })
        const result: QueryResult = { id: operationId, question: q, hits, durationMs, createdAt: new Date().toISOString(), mode, rag }
        setResults((prev) => [result, ...prev])
      } catch (e) {
        fail(`Поиск не сработал: ${(e as Error).message}`, { question: q })
      } finally {
        setBusy(false)
      }
    },
    [storage, tg.userId, logEvent, fail],
  )

  const value = useMemo<StoreState>(
    () => ({
      tg,
      storageMode: storage.mode,
      ready,
      error,
      files,
      events,
      results,
      busy,
      uploadFiles,
      uploadDemo,
      removeFile,
      ask,
      clearError: () => setError(null),
      reload,
    }),
    [tg, storage.mode, ready, error, files, events, results, busy, uploadFiles, uploadDemo, removeFile, ask, reload],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore вне StoreProvider')
  return ctx
}
