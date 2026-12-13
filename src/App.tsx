import { useState, type ReactElement } from 'react'
import { StoreProvider, useStore } from './lib/store'
import SearchPage from './pages/SearchPage'
import FilesPage from './pages/FilesPage'
import MetricsPage from './pages/MetricsPage'
import StudyPage from './pages/StudyPage'

type Tab = 'search' | 'files' | 'metrics' | 'study'

const TABS: { id: Tab; label: string; icon: ReactElement }[] = [
  {
    id: 'study', label: 'Проверка',
    icon: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M9 3h6v6l5 10a1 1 0 0 1-1 2H5a1 1 0 0 1-1-2L9 9V3z" /><path d="M7 15h10M8 3h8" /></svg>,
  },
  {
    id: 'search',
    label: 'Поиск',
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
    ),
  },
  {
    id: 'files',
    label: 'Файлы',
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      </svg>
    ),
  },
  {
    id: 'metrics',
    label: 'Метрики',
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
    ),
  },
]

function Shell() {
  const [tab, setTab] = useState<Tab>('search')
  const { ready } = useStore()

  if (!ready) {
    return (
      <div className="loading-screen">
        <div className="logo">FindIT</div>
        <p className="muted small">Загружаем ваши файлы…</p>
      </div>
    )
  }

  return (
    <div className="shell">
      <main className="content">
        <div hidden={tab !== 'search'}><SearchPage /></div>
        <div hidden={tab !== 'files'}><FilesPage /></div>
        <div hidden={tab !== 'metrics'}><MetricsPage /></div>
        <div hidden={tab !== 'study'}><StudyPage /></div>
      </main>
      <nav className="tabbar" aria-label="Основная навигация">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? 'tab-active' : ''}`}
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
