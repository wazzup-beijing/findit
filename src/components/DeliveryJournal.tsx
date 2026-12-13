import { useState } from 'react'
import { downloadJson, integrationStatus, listDeliveries, type DeliveryOperation } from '../lib/integration'

const labels = { sending: 'Отправляется', sent: 'Сохранено', failed: 'Ошибка', unknown: 'Не подтверждено' }

export default function DeliveryJournal() {
  const [operations, setOperations] = useState<DeliveryOperation[]>([])
  const [note, setNote] = useState('Нажмите «Обновить», чтобы проверить подключение и журнал.')
  const [busy, setBusy] = useState(false)

  async function load(exportLog = false) {
    setBusy(true)
    try {
      const status = await integrationStatus()
      if (!status.enabled) { setNote('Отправка еще не настроена. Добавьте токен бота и параметры запуска на сервере.'); return }
      const result = await listDeliveries()
      setOperations(result.operations)
      setNote(status.mode === 'local-demo' ? 'Локальная проверка: получатель задан в настройках сервера.' : 'Личный журнал отправок через Telegram.')
      if (exportLog) downloadJson({ exportedAt: new Date().toISOString(), scope: 'current user, last 100 operations / 500 log entries', ...result }, 'findit-integration-log.json')
    } catch (e) { setNote((e as Error).message) }
    finally { setBusy(false) }
  }

  return <div className="card">
    <h3 className="card-title">Сохранение в Telegram</h3>
    <p className="small" role="status">{note}</p>
    <div className="action-row">
      <button className="btn btn-ghost" disabled={busy} onClick={() => void load()}>Обновить</button>
      <button className="btn btn-ghost" disabled={busy} onClick={() => void load(true)}>Скачать журнал JSON</button>
    </div>
    {operations.length > 0 && <ul className="delivery-log small">{operations.map(o => <li key={o.operationId}>
      <strong>{labels[o.status]}</strong> · {new Date(o.updatedAt).toLocaleString('ru-RU')} · попыток: {o.attempts}
      <div className="operation-id">{o.operationId}</div>
      {o.messageId !== null && <div>Сообщение Telegram: {o.messageId}</div>}
      {o.error && <div>{o.error}</div>}
    </li>)}</ul>}
  </div>
}
