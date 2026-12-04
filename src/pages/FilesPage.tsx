import { useRef, useState, useEffect, useCallback } from 'react'
import { useStore } from '../lib/store'
import { haptic } from '../lib/telegram'
import type { FileRecord } from '../lib/storage'

const KIND_LABELS: Record<string, string> = {
  'tg-export': 'чат Telegram',
  txt: 'текст',
  md: 'заметка',
  csv: 'таблица',
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

function ConfirmDelete({ file, onCancel, onConfirm }: { file: FileRecord; onCancel: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div className="modal-backdrop" role="presentation" onClick={onCancel}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Удаление файла" onClick={(e) => e.stopPropagation()}>
        <h3>Удалить файл?</h3>
        <p>
          «{file.name}» и все его фрагменты будут удалены. Поиск по этому файлу перестанет работать. Отменить действие нельзя.
        </p>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onCancel}>
            Отмена
          </button>
          <button className="btn btn-danger" ref={ref} onClick={onConfirm}>
            Удалить
          </button>
        </div>
      </div>
    </div>
  )
}

export default function FilesPage() {
  const { files, busy, uploadFiles, uploadDemo, removeFile, storageMode, tg, error, clearError } = useStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const [deleting, setDeleting] = useState<FileRecord | null>(null)
  const [drag, setDrag] = useState(false)

  const onPick = () => inputRef.current?.click()
  const onInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      haptic()
      void uploadFiles(e.target.files)
      e.target.value = ''
    }
  }

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDrag(false)
      if (e.dataTransfer.files?.length) {
        haptic()
        void uploadFiles(e.dataTransfer.files)
      }
    },
    [uploadFiles],
  )

  return (
    <div className="page">
      <header className="page-header">
        <h1>Мои файлы</h1>
        <p className="muted">
          {tg.inTelegram ? `Поиск для ${tg.userName}` : 'Демо-режим вне Telegram'} · данные:{' '}
          {storageMode === 'supabase' ? 'Supabase' : 'локально в браузере'}
        </p>
      </header>

      <div
        className={`dropzone ${drag ? 'dropzone-active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
      >
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
        <p>Перетащите файлы сюда</p>
        <p className="muted small">Поддерживаются .txt, .md, .csv и .json (выгрузка чата Telegram)</p>
        <div className="dropzone-actions">
          <button className="btn btn-primary" onClick={onPick} disabled={busy}>
            Выбрать файлы
          </button>
          <button className="btn btn-ghost" onClick={() => void uploadDemo()} disabled={busy}>
            Учебные данные
          </button>
        </div>
      </div>
      <input ref={inputRef} type="file" accept=".txt,.md,.csv,.json" multiple hidden onChange={onInput} aria-label="Выбор файлов" />

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
          <button className="alert-close" onClick={clearError} aria-label="Закрыть сообщение">
            &times;
          </button>
        </div>
      )}

      {busy && <p className="muted small">Работаем…</p>}

      {files.length === 0 && !busy ? (
        <div className="empty">
          <p>Пока ни одного файла.</p>
          <p className="muted small">Загрузите свой файл или учебные данные - и задавайте вопросы на вкладке «Поиск».</p>
        </div>
      ) : (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.id} className="file-item">
              <div className="file-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              </div>
              <div className="file-meta">
                <div className="file-name">{f.name}</div>
                <div className="file-sub muted small">
                  {KIND_LABELS[f.kind] ?? f.kind} · {formatSize(f.size)} · {formatDate(f.created_at)}
                  {f.is_test && <span className="badge">учебный</span>}
                </div>
              </div>
              <button
                className="btn btn-icon"
                aria-label={`Удалить файл ${f.name}`}
                onClick={() => {
                  haptic()
                  setDeleting(f)
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6M14 11v6" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}

      {deleting && (
        <ConfirmDelete
          file={deleting}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            void removeFile(deleting.id)
            setDeleting(null)
          }}
        />
      )}
    </div>
  )
}
