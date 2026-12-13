import { useState, type FormEvent } from 'react'
import { useStore } from '../lib/store'
import { haptic } from '../lib/telegram'
import { highlight } from '../lib/search'
import SendFragment from '../components/SendFragment'
import { ragRequest, type SearchMode } from '../lib/rag'
import { isRemoteApi } from '../lib/api'

export default function SearchPage() {
  const { ask, results, busy, files, error, clearError } = useStore()
  const [question, setQuestion] = useState('')
  const [mode, setMode] = useState<SearchMode>('rag')
  const [last, setLast] = useState<{ question: string; mode: SearchMode; id: string } | null>(null)
  const [modelStatus, setModelStatus] = useState(isRemoteApi ? 'RAG обращается к серверу моделей. Проверить его готовность можно кнопкой ниже.' : 'RAG работает через локальные модели Ollama. Первый запрос может занять больше времени из-за загрузки моделей.')

  async function checkModels() {
    try {
      const status = await ragRequest<{ ready: boolean; chatModel: string; embeddingModel: string; provider?: string; maxChunks?: number }>('status')
      setModelStatus(status.ready ? `Модели готовы: ${status.embeddingModel} + ${status.chatModel}.${status.provider ? ` Сервис: ${status.provider}.` : ''}${status.maxChunks ? ` Лимит: ${status.maxChunks} фрагмента.` : ''}` : isRemoteApi ? 'Облачный сервер пока не готов. Повторите проверку позже.' : `Запустите Ollama и скачайте модели ${status.embeddingModel} и ${status.chatModel}.`)
    } catch (e) { setModelStatus((e as Error).message) }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    haptic()
    const request = { question, mode, id: crypto.randomUUID() }
    setLast(request)
    void ask(question, mode, request.id)
  }

  return (
    <div className="page">
      <header className="page-header">
        <h1>Поиск по своим файлам</h1>
        <p className="muted">Спросите обычным языком - покажем файл, место и точный отрывок.</p>
      </header>

      <form className="search-form" onSubmit={submit}>
        <input
          className="input"
          type="text"
          maxLength={500}
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value)
            if (error) clearError()
          }}
          placeholder="Например: во сколько и где мы встречаемся с друзьями?"
          aria-label="Вопрос для поиска"
        />
        <button className="btn btn-primary" type="submit" disabled={busy}>
          Найти
        </button>
      </form>
      <fieldset className="search-modes" disabled={busy}>
        <legend className="small muted">Способ поиска</legend>
        <label><input type="radio" name="search-mode" checked={mode === 'rag'} onChange={() => setMode('rag')} /> RAG · ответ с цитатами</label>
        <label><input type="radio" name="search-mode" checked={mode === 'lexical'} onChange={() => setMode('lexical')} /> TF-IDF · исходный поиск</label>
      </fieldset>
      {mode === 'rag' && <div className="small muted"><p role="status">{modelStatus}</p><button className="btn btn-ghost" type="button" onClick={() => void checkModels()}>Проверить модели</button><p>{isRemoteApi ? 'Текст отправляется серверу RAG для поиска и формирования ответа.' : 'Текст обрабатывается локальной Ollama.'} Хранилище файлов показано на вкладке «Файлы». Если используется Supabase, файлы также хранятся в нем.</p></div>}
      {busy && <p className="small" role="status">Ищем и проверяем источники…</p>}

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
          {last && <button className="btn btn-ghost" disabled={busy} onClick={() => void ask(last.question, last.mode, last.id)}>Повторить тот же запрос</button>}
          <button className="alert-close" aria-label="Закрыть сообщение" onClick={clearError}>
            ×
          </button>
        </div>
      )}

      {files.length === 0 && !busy && (
        <div className="empty">
          <p>Сначала загрузите файлы на вкладке «Файлы».</p>
          <p className="muted small">Можно начать с учебных данных - они помечены и легко удаляются.</p>
        </div>
      )}

      {results.map((r) => (
        <section key={r.id} className="result">
          <div className="result-question">
            <span className="muted small">{r.mode === 'rag' ? 'RAG' : 'TF-IDF'} · Ваш вопрос:</span> {r.question}
          </div>
          {r.rag && <div className="card rag-answer"><h2 className="card-title">{r.rag.insufficientEvidence ? 'Недостаточно данных' : 'Ответ по источникам'}</h2><p>{r.rag.answer}</p><p className="small muted">{r.rag.chatModel} · {r.durationMs} мс · новых эмбеддингов: {r.rag.newEmbeddings}{r.rag.repeated ? ' · ответ из журнала без повторного вызова модели' : ''}</p><details className="small"><summary>Номер запроса и поиск источников</summary><p className="operation-id">{r.id}</p><p>Просмотрено фрагментов: {r.rag.indexedChunks}; отобрано для ответа: {r.rag.sources.length}. Дословность цитат проверена кодом; корректность вывода модели требует проверки человеком.</p></details></div>}
          {r.hits.length === 0 && !r.rag ? (
            <div className="card">
              <p>По вашим файлам ничего не нашлось.</p>
              <p className="muted small">Попробуйте переформулировать или загрузите файл, где это точно есть.</p>
            </div>
          ) : (
            <>
              {r.hits.length > 0 && <p className="muted small">{r.rag ? 'Подтверждающие цитаты' : `Нашли ${r.hits.length} фрагментов за ${r.durationMs} мс`}</p>}
              {r.hits.map((h, hitIndex) => (
                <article key={`${h.chunk.id}-${h.excerpt}`} className="card hit">
                  <div className="hit-head">
                    <span className="hit-file">{h.fileName}</span>
                    <span className="muted small">{h.position}</span>
                  </div>
                  <p className="hit-excerpt" dangerouslySetInnerHTML={{ __html: highlight(h.excerpt, r.question) }} />
                  <SendFragment input={{ operationId: `fragment-${r.id}-${h.chunk.id}-${hitIndex}`, question: r.question, fileName: h.fileName, chunkIndex: h.chunk.idx, excerpt: h.excerpt }} />
                </article>
              ))}
            </>
          )}
        </section>
      ))}
    </div>
  )
}
