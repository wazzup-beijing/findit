import { readFileSync, writeFileSync } from 'node:fs'

process.loadEnvFile('.env')
const token = process.env.TELEGRAM_BOT_TOKEN
if (!token) throw new Error('Добавьте TELEGRAM_BOT_TOKEN в локальный .env.')
async function call(method) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { signal: AbortSignal.timeout(10000) })
  const data = await res.json()
  if (!data.ok) throw new Error('Telegram отклонил запрос. Токен и содержимое ответа не выводятся.')
  return data.result
}
try {
  if ((await call('getWebhookInfo')).url) throw new Error('У бота настроен webhook. Укажите свой TELEGRAM_TEST_CHAT_ID вручную, webhook не меняем.')
  const updates = await call('getUpdates?timeout=0')
  const messages = updates.map(u => u.message).filter(m => m?.chat?.type === 'private' && m.text?.trim().toLowerCase() === 'findit дз3 тест' && Date.now() / 1000 - m.date < 86400)
  const ids = [...new Set(messages.map(m => m.chat.id))]
  if (ids.length !== 1) {
    console.log(ids.length ? 'Найдено несколько тестовых чатов. Укажите свой ID вручную.' : 'Тестовое сообщение пока не найдено. Отправьте боту: FindIT ДЗ3 тест')
    process.exitCode = 1
  } else {
    const text = readFileSync('.env', 'utf8')
    const line = `TELEGRAM_TEST_CHAT_ID=${ids[0]}`
    writeFileSync('.env', /^TELEGRAM_TEST_CHAT_ID=/m.test(text) ? text.replace(/^TELEGRAM_TEST_CHAT_ID=.*$/m, line) : text.trimEnd() + '\n' + line + '\n')
    console.log('ID тестового чата сохранен в локальный .env.')
  }
} catch (error) { console.error(error.message?.includes('Токен') || error.message?.includes('webhook') ? error.message : 'Не удалось прочитать тестовое сообщение; проверьте соединение и настройки бота.'); process.exitCode = 1 }
