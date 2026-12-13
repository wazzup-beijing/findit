import { useState } from 'react'
import { listDeliveries, sendFragment, type DeliveryInput, type DeliveryOperation } from '../lib/integration'

export default function SendFragment({ input }: { input: DeliveryInput }) {
  const [operation, setOperation] = useState<DeliveryOperation | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)

  async function send() {
    setBusy(true)
    setError('')
    try { setOperation(await sendFragment(input)) }
    catch (e) {
      setError((e as Error).message)
      // The response may be lost after the server accepted the request. Check the same key first.
      setChecking(true)
    } finally { setBusy(false) }
  }

  async function check() {
    setBusy(true)
    setError('')
    try {
      const { operations } = await listDeliveries()
      const found = operations.find(o => o.operationId === input.operationId)
      setOperation(found ?? null)
      setChecking(false)
      if (!found) setError('Операция пока не найдена. Повтор использует тот же номер и не создаст дубль подтвержденной отправки.')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  const retryBlocked = operation?.status === 'failed' && (operation.attempts >= 5 || (operation.retryAt ?? 0) > Date.now())
  return (
    <div className="delivery">
      {!operation && !checking && <button className="btn btn-ghost" disabled={busy} onClick={() => void send()}>{busy ? 'Отправляем…' : 'Сохранить в Telegram'}</button>}
      {operation?.status === 'sent' && <p className="small delivery-success" role="status">Сохранено в чате бота · сообщение №{operation.messageId}{operation.repeated ? ' · повтор без дубля' : ''}</p>}
      {operation?.status === 'failed' && <>
        <p className="small" role="alert">{operation.error}</p>
        <button className="btn btn-ghost" disabled={busy || retryBlocked} onClick={() => void send()}>Повторить отправку</button>
        {retryBlocked && <p className="small muted">{operation.attempts >= 5 ? 'Лимит 5 попыток исчерпан. Проверьте настройки сервера.' : 'Дождитесь времени повтора, затем проверьте статус.'}</p>}
      </>}
      {operation?.status === 'unknown' && <p className="small" role="alert">{operation.error} Найдите в чате номер операции ниже. Новую отправку автоматически не создаем.</p>}
      {(checking || operation?.status === 'sending' || retryBlocked) && <button className="btn btn-ghost" disabled={busy} onClick={() => void check()}>Проверить статус</button>}
      {error && <p className="small" role="alert">{error}</p>}
      {(operation || checking) && <p className="small muted operation-id">Операция: {input.operationId}</p>}
      {!operation && <p className="small muted">В личный чат бота уйдут вопрос, имя файла и этот отрывок. Перед отправкой откройте @finditprojectbot и нажмите /start.</p>}
    </div>
  )
}
