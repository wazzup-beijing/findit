export interface FileRecord {
  id: string
  user_id: string
  name: string
  kind: string
  size: number
  is_test: boolean
  created_at: string
}

export interface ChunkRecord {
  id: string
  file_id: string
  user_id: string
  idx: number
  text: string
}

export interface EventRecord {
  id: string
  user_id: string
  type: 'file_upload' | 'file_delete' | 'query' | 'query_hit' | 'query_miss' | 'error'
  payload: Record<string, unknown>
  duration_ms: number | null
  is_test: boolean
  created_at: string
}

export interface StorageConfig {
  supabaseUrl: string
  supabaseKey: string
}

export interface Storage {
  mode: 'local' | 'supabase'
  listFiles(userId: string): Promise<FileRecord[]>
  addFile(file: FileRecord, chunks: ChunkRecord[]): Promise<void>
  deleteFile(fileId: string, userId: string): Promise<void>
  listChunks(userId: string): Promise<ChunkRecord[]>
  addEvent(event: EventRecord): Promise<void>
  listEvents(userId: string): Promise<EventRecord[]>
}

const LS_KEY = 'findit-store-v1'

interface LocalStore {
  files: FileRecord[]
  chunks: ChunkRecord[]
  events: EventRecord[]
}

function loadLocal(): LocalStore {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (raw) return JSON.parse(raw) as LocalStore
  } catch {
    /* поврежденное хранилище - начнем с чистого */
  }
  return { files: [], chunks: [], events: [] }
}

function saveLocal(store: LocalStore) {
  localStorage.setItem(LS_KEY, JSON.stringify(store))
}

class LocalStorageAdapter implements Storage {
  mode = 'local' as const
  async listFiles(userId: string) {
    return loadLocal().files.filter((f) => f.user_id === userId)
  }
  async addFile(file: FileRecord, chunks: ChunkRecord[]) {
    const s = loadLocal()
    s.files.push(file)
    s.chunks.push(...chunks)
    saveLocal(s)
  }
  async deleteFile(fileId: string, userId: string) {
    const s = loadLocal()
    s.files = s.files.filter((f) => !(f.id === fileId && f.user_id === userId))
    s.chunks = s.chunks.filter((c) => !(c.file_id === fileId && c.user_id === userId))
    saveLocal(s)
  }
  async listChunks(userId: string) {
    return loadLocal().chunks.filter((c) => c.user_id === userId)
  }
  async addEvent(event: EventRecord) {
    const s = loadLocal()
    s.events.push(event)
    saveLocal(s)
  }
  async listEvents(userId: string) {
    return loadLocal().events.filter((e) => e.user_id === userId)
  }
}

class SupabaseAdapter implements Storage {
  mode = 'supabase' as const
  private cfg: StorageConfig
  constructor(cfg: StorageConfig) {
    this.cfg = cfg
  }

  private headers() {
    return {
      apikey: this.cfg.supabaseKey,
      Authorization: `Bearer ${this.cfg.supabaseKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    }
  }

  private url(table: string, query = '') {
    return `${this.cfg.supabaseUrl.replace(/\/$/, '')}/rest/v1/${table}${query}`
  }

  private async req(path: string, init?: RequestInit) {
    const res = await fetch(this.url(path), { ...init, headers: { ...this.headers(), ...(init?.headers ?? {}) } })
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`)
    return res
  }

  async listFiles(userId: string): Promise<FileRecord[]> {
    const res = await this.req(`files?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc`)
    return res.json()
  }
  async addFile(file: FileRecord, chunks: ChunkRecord[]) {
    await this.req('files', { method: 'POST', body: JSON.stringify(file) })
    if (chunks.length) await this.req('chunks', { method: 'POST', body: JSON.stringify(chunks) })
  }
  async deleteFile(fileId: string, userId: string) {
    await this.req(`chunks?file_id=eq.${fileId}&user_id=eq.${userId}`, { method: 'DELETE' })
    await this.req(`files?id=eq.${fileId}&user_id=eq.${userId}`, { method: 'DELETE' })
  }
  async listChunks(userId: string): Promise<ChunkRecord[]> {
    const res = await this.req(`chunks?user_id=eq.${encodeURIComponent(userId)}&select=id,file_id,user_id,idx,text`)
    return res.json()
  }
  async addEvent(event: EventRecord) {
    await this.req('events', { method: 'POST', body: JSON.stringify(event) })
  }
  async listEvents(userId: string): Promise<EventRecord[]> {
    const res = await this.req(`events?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc`)
    return res.json()
  }
}

export function createStorage(): Storage {
  if (import.meta.env.VITE_STORAGE_MODE === 'local') return new LocalStorageAdapter()
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (url && key) return new SupabaseAdapter({ supabaseUrl: url, supabaseKey: key })
  return new LocalStorageAdapter()
}
