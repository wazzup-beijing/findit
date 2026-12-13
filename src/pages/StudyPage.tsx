import { useState } from 'react'
import { downloadJson } from '../lib/integration'
import { STUDY_KEY, summarizeStudy, trialsCsv, validateTrial, type StudyTrial } from '../lib/study'

function readTrials(): StudyTrial[] {
  try {
    const data = JSON.parse(localStorage.getItem(STUDY_KEY) ?? '[]')
    return Array.isArray(data) ? data : []
  } catch { return [] }
}

export default function StudyPage() {
  const [trials, setTrials] = useState<StudyTrial[]>(readTrials)
  const [participant, setParticipant] = useState('P01')
  const [audience, setAudience] = useState<StudyTrial['audience']>('student')
  const [condition, setCondition] = useState<'A' | 'B'>('A')
  const [task, setTask] = useState<StudyTrial['task']>('meeting')
  const [order, setOrder] = useState<1 | 2>(1)
  const [seconds, setSeconds] = useState('')
  const [preparation, setPreparation] = useState('')
  const [success, setSuccess] = useState(true)
  const [notes, setNotes] = useState('')
  const [consent, setConsent] = useState(false)
  const [started, setStarted] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const summary = summarizeStudy(trials)

  function persist(next: StudyTrial[]) {
    try { localStorage.setItem(STUDY_KEY, JSON.stringify(next)); setTrials(next); return true }
    catch { setMessage('Не удалось сохранить замер. Освободите место в браузере и повторите.'); return false }
  }

  function save() {
    if (!consent) { setMessage('До замера получите согласие участника.'); return }
    if (!seconds || !preparation) { setMessage('Заполните время повторного поиска и подготовки.'); return }
    const trial: StudyTrial = { id: crypto.randomUUID(), participant: participant.trim().toUpperCase(), audience, condition, task, order, seconds: success ? Number(seconds) : 120, preparationSeconds: Number(preparation), success, notes: notes.trim(), recordedAt: new Date().toISOString() }
    const error = validateTrial(trial, trials)
    if (error) { setMessage(error); return }
    if (persist([...trials, trial])) { setMessage('Фактический замер сохранен на этом устройстве.'); setSeconds(''); setPreparation(''); setNotes(''); setStarted(null) }
  }

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([trialsCsv(trials)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'findit-study-results.csv'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="page">
    <header className="page-header"><h1>Проверка гипотезы</h1><p className="muted">Форма ведущего исследования. Записывайте только реальные прогоны с участниками.</p></header>
    <div className="card">
      <h3 className="card-title">Правильный ответ с источником</h3>
      <p>Гипотеза: RAG увеличивает долю правильных ответов с источником минимум на 25 процентных пунктов против TF-IDF; успешность RAG не ниже 75%.</p>
      <p className="small">A: исходный поиск TF-IDF. B: RAG с локальными эмбеддингами и моделью. Лимит 120 секунд на ответ с правильным источником. Основная метрика — доля успешных ответов; время — дополнительная. Неуспех записывается как 120 секунд.</p>
      <details><summary>Инструкция ведущему и задачи</summary>
        <ol className="small">
          <li>Пригласите 4–6 студентов или молодых специалистов. Получите согласие без записи имен и личных материалов. Используйте четыре учебных файла.</li>
          <li>Покажите интерфейс на тренировочном запросе «Что такое информационный поиск?» без замера.</li>
          <li>Для P01, P03, P05: сначала A с задачей «Встреча», затем B с задачей «Консультация». Для P02, P04, P06: сначала B с задачей «Встреча», затем A с задачей «Консультация».</li>
          <li>Загрузите одинаковые учебные файлы и прогрейте модели на тренировочном запросе. Проверьте выбранный режим. Время подготовки запишите отдельно. Не показывайте ответы на тестовые задачи.</li>
          <li>Перед второй задачей очистите поле вопроса. Не показывайте другие результаты и не подсказывайте ключевые слова. Формулировку запроса участник выбирает сам.</li>
          <li>Зачитайте задание, запустите таймер. Остановите после правильного актуального ответа, имени файла и подтверждающей цитаты. При подсказке или отсутствии ответа за 120 секунд запишите неуспех и наблюдение.</li>
          <li>Не удаляйте ошибки из результатов. Экспортируйте сырые замеры и итог. Эта страница хранит данные только в текущем браузере.</li>
        </ol>
        <p className="small"><strong>Встреча:</strong> на какое время в итоге перенесли посиделки и по какому адресу собираемся? Ответ: 18:30, кофейня «Точка», Ленина 12, chat-druzya-export.txt. Ответ 18:00 — ошибка.<br /><strong>Консультация:</strong> когда и в каком кабинете можно обсудить выпускную работу с руководителем? Ответ: по вторникам в 16:00, аудитория 305, konspekt-kursovaya.md.</p>
      </details>
    </div>
    <div className="card study-form">
      <h3 className="card-title">Новый фактический замер</h3>
      <label className="check-label"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Участник согласился на обезличенный замер</label>
      <div className="study-fields">
        <label>Код участника<input className="input" value={participant} maxLength={4} onChange={e => setParticipant(e.target.value)} placeholder="P01" /></label>
        <label>Аудитория<select className="input" value={audience} onChange={e => setAudience(e.target.value as StudyTrial['audience'])}><option value="student">Студент</option><option value="young-professional">Молодой специалист</option></select></label>
        <label>Условие<select className="input" value={condition} onChange={e => setCondition(e.target.value as 'A' | 'B')}><option value="A">A · TF-IDF</option><option value="B">B · RAG</option></select></label>
        <label>Задача<select className="input" value={task} onChange={e => setTask(e.target.value as StudyTrial['task'])}><option value="meeting">Встреча с переносом</option><option value="consultation">Консультация</option></select></label>
        <label>Порядок<select className="input" value={order} onChange={e => setOrder(Number(e.target.value) as 1 | 2)}><option value="1">Первый прогон</option><option value="2">Второй прогон</option></select></label>
        <label>Подготовка и прогрев, секунд<input className="input" type="number" min="0" step="0.1" value={preparation} onChange={e => setPreparation(e.target.value)} /></label>
        <label>Решение задачи, секунд<input className="input" type="number" min="0.1" max="120" step="0.1" value={success ? seconds : '120'} disabled={!success || started !== null} onChange={e => setSeconds(e.target.value)} /></label>
      </div>
      <div className="action-row">
        <button className="btn btn-ghost" disabled={!consent || started !== null} onClick={() => { setStarted(performance.now()); setSeconds(''); setSuccess(true) }}>Начать замер</button>
        <button className="btn btn-ghost" disabled={started === null} onClick={() => { if (started !== null) { const elapsed = (performance.now() - started) / 1000; setSeconds(String(Math.min(120, Math.max(0.1, Math.round(elapsed * 10) / 10)))); if (elapsed >= 120) setSuccess(false); setStarted(null) } }}>Остановить</button>
        {started !== null && <span className="small" role="status">Замер идет…</span>}
      </div>
      <label className="check-label"><input type="checkbox" checked={success} onChange={e => { setSuccess(e.target.checked); if (!e.target.checked) { setSeconds('120'); setStarted(null) } }} /> Правильный актуальный ответ, файл и цитата без подсказки</label>
      <label>Наблюдения без личных данных<textarea className="input" value={notes} maxLength={1000} onChange={e => setNotes(e.target.value)} /></label>
      <button className="btn btn-primary" disabled={started !== null} onClick={save}>Записать замер</button>
      {message && <p className="small" role="status">{message}</p>}
    </div>
    <div className="card">
      <h3 className="card-title">Фактический результат</h3>
      <p role="status">{summary.conclusion}</p>
      <p className="small">Участников: {summary.participants}; полных пар: {summary.completePairs}; незавершенных: {summary.incompleteParticipants}. Медиана A: {summary.medianA ?? '—'} с; B: {summary.medianB ?? '—'} с. Дополнительно: медиана сокращения времени: {summary.medianIndividualReduction === null ? '—' : `${Math.round(summary.medianIndividualReduction * 100)}%`}. Успехов A/B: {summary.successA}/{summary.successB}. Прирост успешности: {summary.accuracyGain === null ? '—' : `${Math.round(summary.accuracyGain * 100)} п.п.`}.</p>
      <p className="small muted">Критерий: прирост успешности ≥25 п.п. и успешность RAG ≥75%. Расчет по полным парам. Незавершенные участники остаются в сырых данных. Вывод ограничен этой выборкой и сценарием; время подготовки не входит в основную метрику.</p>
      <div className="action-row"><button className="btn btn-ghost" onClick={exportCsv}>Скачать CSV</button><button className="btn btn-ghost" onClick={() => downloadJson({ planVersion: '2026-12-13-rag-v2', exportedAt: new Date().toISOString(), dataSource: 'facilitator-entered actual observations; not independently verified', trials, summary }, 'findit-study-report.json')}>Скачать итог JSON</button></div>
      {trials.length > 0 && <div className="table-scroll"><table className="study-table"><caption>Все записанные прогоны</caption><thead><tr><th>Код</th><th>Условие</th><th>Порядок</th><th>Секунды</th><th>Успех</th><th>Правка</th></tr></thead><tbody>{trials.map(t => <tr key={t.id}><td>{t.participant}</td><td>{t.condition}</td><td>{t.order}</td><td>{t.seconds}</td><td>{t.success ? 'Да' : 'Нет'}</td><td><button className="btn btn-ghost" aria-label={`Удалить замер ${t.participant} ${t.condition}`} onClick={() => { if (window.confirm('Удалить ошибочную запись? Экспортируйте исходные данные перед исправлением.')) persist(trials.filter(row => row.id !== t.id)) }}>Удалить</button></td></tr>)}</tbody></table></div>}
    </div>
  </div>
}
