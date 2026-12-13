// Обвязка Telegram WebApp API с запасным демо-режимом вне Telegram.

interface TgUser {
  id: number
  first_name?: string
  last_name?: string
  username?: string
}

interface TgWebApp {
  initData?: string
  initDataUnsafe?: { user?: TgUser }
  colorScheme?: 'light' | 'dark'
  ready?: () => void
  expand?: () => void
  openLink?: (url: string) => void
  showAlert?: (message: string) => void
  HapticFeedback?: { impactOccurred?: (style: string) => void }
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

export interface TgContext {
  inTelegram: boolean
  userId: string
  userName: string
  colorScheme: 'light' | 'dark'
}

export function getTgContext(): TgContext {
  const app = window.Telegram?.WebApp
  const user = app?.initDataUnsafe?.user
  if (app && user) {
    app.ready?.()
    app.expand?.()
    return {
      inTelegram: true,
      userId: `tg-${user.id}`,
      userName: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || `user ${user.id}`,
      colorScheme: app.colorScheme ?? 'dark',
    }
  }
  return {
    inTelegram: false,
    userId: 'demo-user',
    userName: 'Демо-пользователь',
    colorScheme: 'dark',
  }
}

export function haptic() {
  try {
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light')
  } catch {
    /* вибрация не обязательна */
  }
}
