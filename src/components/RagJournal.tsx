import { useState } from 'react'
import { ragRequest } from '../lib/rag'
import { downloadJson } from '../lib/integration'

export default function RagJournal() {
  const [message, setMessage] = useState('Этапы RAG сохраняются на локальном сервере. Тексты файлов в журнал этапов не записываются.')
  async function download() {
    try { downloadJson({ exportedAt: new Date().toISOString(), ...await ragRequest<object>('operations') }, 'findit-rag-log.json'); setMessage('Журнал скачан. Повтор с тем же номером запроса отмечается repeat_cached.') }
    catch (e) { setMessage((e as Error).message) }
  }
  return <div className="card"><h3 className="card-title">Журнал RAG</h3><p className="small" role="status">{message}</p><button className="btn btn-ghost" onClick={() => void download()}>Скачать журнал RAG</button></div>
}
