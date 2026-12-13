import { useMemo } from 'react'
import { useStore } from '../lib/store'
import type { EventRecord } from '../lib/storage'
import DeliveryJournal from '../components/DeliveryJournal'
import RagJournal from '../components/RagJournal'

interface Metric {
  title: string
  value: string
  note: string
  how: string
  source: string
}

function topQuestions(events: EventRecord[]): { q: string; n: number }[] {
  const map = new Map<string, number>()
  for (const e of events) {
    if (e.type !== 'query') continue
    const q = String(e.payload.question ?? '')
    if (!q) continue
    map.set(q, (map.get(q) ?? 0) + 1)
  }
  return [...map.entries()].map(([q, n]) => ({ q, n })).sort((a, b) => b.n - a.n).slice(0, 3)
}

export default function MetricsPage() {
  const { events, files } = useStore()

  const metrics = useMemo<Metric[]>(() => {
    const uploads = events.filter((e) => e.type === 'file_upload').length
    const queries = events.filter((e) => e.type === 'query')
    const hits = events.filter((e) => e.type === 'query_hit').length
    const durations = queries.map((e) => e.duration_ms).filter((d): d is number => typeof d === 'number')
    const avg = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0
    const top = topQuestions(events)
    return [
      {
        title: 'Загрузок файлов',
        value: String(uploads),
        note: `Сейчас в базе ${files.length} файлов (после удалений)`,
        how: 'Количество событий file_upload',
        source: 'таблица events, тип file_upload',
      },
      {
        title: 'Вопросов задано',
        value: String(queries.length),
        note: 'Считаются все вопросы, включая без ответа',
        how: 'Количество событий query',
        source: 'таблица events, тип query',
      },
      {
        title: 'Доля находок',
        value: queries.length ? `${Math.round((hits / queries.length) * 100)}%` : '-',
        note: 'Вопрос считается найденным, если вернулся хотя бы один фрагмент',
        how: 'query_hit / query * 100%',
        source: 'таблица events, типы query и query_hit',
      },
      {
        title: 'Среднее время ответа',
        value: durations.length ? `${avg} мс` : '-',
        note: 'От нажатия «Найти» до показа результата',
        how: 'Среднее duration_ms по событиям query',
        source: 'таблица events, поле duration_ms',
      },
      {
        title: 'Топ-3 вопроса',
        value: top.length ? '' : '-',
        note: '',
        how: 'Группировка событий query по тексту вопроса',
        source: 'таблица events, payload.question',
      },
    ]
  }, [events, files])

  const top = useMemo(() => topQuestions(events), [events])
  const byType = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of events) map.set(e.type, (map.get(e.type) ?? 0) + 1)
    return [...map.entries()].sort()
  }, [events])
  const testCount = events.filter((e) => e.is_test).length

  return (
    <div className="page">
      <header className="page-header">
        <h1>Метрики</h1>
        <p className="muted">Считаются по журналу событий этого пользователя. Учебные события помечены отдельно.</p>
      </header>

      <div className="metric-grid">
        {metrics.map((m) => (
          <div key={m.title} className="card metric">
            <div className="metric-title muted small">{m.title}</div>
            {m.title === 'Топ-3 вопроса' ? (
              top.length ? (
                <ol className="metric-top">
                  {top.map((t) => (
                    <li key={t.q}>
                      <span>{t.q}</span>
                      <span className="muted small">{t.n}x</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <div className="metric-value">-</div>
              )
            ) : (
              <div className="metric-value">{m.value}</div>
            )}
            {m.note && <div className="muted small">{m.note}</div>}
            <details className="metric-how">
              <summary>Как считается</summary>
              <p className="small">
                {m.how}
                <br />
                Данные: {m.source}.
              </p>
            </details>
          </div>
        ))}
      </div>

      <div className="card">
        <h3 className="card-title">Сверка с исходными записями</h3>
        <p className="small">
          Всего событий в журнале: {events.length} (из них учебных: {testCount}). Разбивка по типам:
        </p>
        <ul className="small by-type">
          {byType.map(([t, n]) => (
            <li key={t}>
              <code>{t}</code> - {n}
            </li>
          ))}
        </ul>
      </div>
      <DeliveryJournal />
      <RagJournal />
    </div>
  )
}
