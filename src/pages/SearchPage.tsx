import { useState, type FormEvent } from 'react'
import { useStore } from '../lib/store'
import { haptic } from '../lib/telegram'
import { highlight } from '../lib/search'
import SendFragment from '../components/SendFragment'

export default function SearchPage() {
  const { ask, results, busy, files, error, clearError } = useStore()
  const [question, setQuestion] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    haptic()
    void ask(question)
    setQuestion('')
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

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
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
            <span className="muted small">Ваш вопрос:</span> {r.question}
          </div>
          {r.hits.length === 0 ? (
            <div className="card">
              <p>По вашим файлам ничего не нашлось.</p>
              <p className="muted small">Попробуйте переформулировать или загрузите файл, где это точно есть.</p>
            </div>
          ) : (
            <>
              <p className="muted small">
                Нашли {r.hits.length} {r.hits.length === 1 ? 'фрагмент' : 'фрагмента'} за {r.durationMs} мс
              </p>
              {r.hits.map((h) => (
                <article key={h.chunk.id} className="card hit">
                  <div className="hit-head">
                    <span className="hit-file">{h.fileName}</span>
                    <span className="muted small">{h.position}</span>
                  </div>
                  <p className="hit-excerpt" dangerouslySetInnerHTML={{ __html: highlight(h.excerpt, r.question) }} />
                  <SendFragment input={{ operationId: `fragment-${r.id}-${h.chunk.id}`, question: r.question, fileName: h.fileName, chunkIndex: h.chunk.idx, excerpt: h.excerpt }} />
                </article>
              ))}
            </>
          )}
        </section>
      ))}
    </div>
  )
}
