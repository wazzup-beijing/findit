import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

process.loadEnvFile('.env')
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const deployment = JSON.parse(readFileSync('.local/last-pages-deploy.json', 'utf8'))
const id = Number(process.env.TELEGRAM_TEST_CHAT_ID)
const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: 'Технический тест' }) })
const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([k, v]) => `${k}=${v}`).join('\n')
const secret = createHmac('sha256', 'WebAppData').update(process.env.TELEGRAM_BOT_TOKEN).digest()
params.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
const requests = [], errors = []
page.on('request', r => { const url = new URL(r.url()); requests.push({ origin: url.origin, path: url.pathname, method: r.method() }) })
page.on('pageerror', e => errors.push(e.message))
// Only Telegram context is a fixture. The published frontend, CORS, D1 and AI requests are real.
await page.route('https://telegram.org/js/telegram-web-app.js', route => route.fulfill({ contentType: 'text/javascript', body: '/* Technical Telegram context is injected by the test. */' }))
await page.addInitScript(({ id, initData }) => {
  window.Telegram = { WebApp: { initData, initDataUnsafe: { user: { id, first_name: 'Технический тест' } }, colorScheme: 'dark', ready() {}, expand() {} } }
}, { id, initData: params.toString() })
try {
  await page.goto(`${deployment.pagesUrl}?v=${deployment.sourceCommit.slice(0, 12)}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Файлы', exact: true }).click()
  await page.getByRole('button', { name: 'Учебные данные', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.file-item').length === 4)
  await page.getByRole('button', { name: 'Поиск', exact: true }).click()
  await page.getByRole('button', { name: 'Проверить модели', exact: true }).click()
  await page.getByText(/Сервис: Cloudflare Workers AI/).waitFor()
  await page.getByLabel('Вопрос для поиска').fill('Во сколько в итоге встреча и где?')
  await page.getByRole('button', { name: 'Найти', exact: true }).click()
  await page.locator('.rag-answer').first().waitFor({ timeout: 180000 })
  const answer = await page.locator('.rag-answer').first().innerText()
  assert.ok(answer.includes('18:30') && answer.includes('Ленина') && answer.includes('12'), answer)
  assert.ok(await page.getByRole('button', { name: 'Сохранить в Telegram' }).first().isVisible())
  assert.ok(requests.some(r => r.origin === deployment.apiBaseUrl && r.path === '/api/rag/ask'))
  assert.ok(!requests.some(r => /localhost|127\.0\.0\.1/.test(r.origin)))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  assert.deepEqual(errors, [])
  await page.screenshot({ path: 'docs/hw3/evidence/ui-cloud-published-mobile.png', fullPage: true })
  writeFileSync('docs/hw3/evidence/public-ui-check.json', JSON.stringify({ kind: 'Published GitHub Pages + real Cloudflare AI; temporary browser with a signed Telegram-context fixture, not a native Telegram session', generatedAt: new Date().toISOString(), pagesUrl: deployment.pagesUrl, apiBaseUrl: deployment.apiBaseUrl, passed: true, viewport: '375x812', answer, requests, errors, localBackendRequests: 0, humanParticipants: 0 }, null, 2))
  console.log(JSON.stringify({ passed: true, publishedFrontend: true, realCloudAi: true, localBackendRequests: 0 }))
} finally { await browser.close() }
