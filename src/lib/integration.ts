import { apiUrl } from './api'

export interface DeliveryInput {
  operationId: string
  question: string
  fileName: string
  chunkIndex: number
  excerpt: string
}

export interface DeliveryOperation {
  operationId: string
  status: 'sending' | 'sent' | 'failed' | 'unknown'
  messageId: number | null
  error: string | null
  attempts: number
  retryAt: number | null
  createdAt: string
  updatedAt: string
  repeated: boolean
}

async function request<T>(path: string, input?: DeliveryInput): Promise<T> {
  const res = await fetch(apiUrl(`integration/${path}`), {
    method: input ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': window.Telegram?.WebApp?.initData ?? '',
    },
    body: input ? JSON.stringify(input) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) throw new Error('Сервис отправки недоступен. Запустите сервер FindIT.')
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Не удалось получить статус отправки.')
  return data as T
}

export const sendFragment = (input: DeliveryInput) => request<DeliveryOperation>('send', input)
export const listDeliveries = () => request<{ operations: DeliveryOperation[]; journal: { seq: number; operation_id: string; event: string; at: string }[] }>('operations')
export const integrationStatus = () => request<{ enabled: boolean; mode: 'local-demo' | 'telegram' }>('status')

export function downloadJson(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
