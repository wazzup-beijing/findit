import { readFileSync, writeFileSync } from 'node:fs'

process.loadEnvFile('.env')
const deploy = JSON.parse(readFileSync('.local/last-pages-deploy.json', 'utf8'))
const benchmark = JSON.parse(readFileSync('docs/hw3/evidence/cloud-live.json', 'utf8'))
if (benchmark.apiBaseUrl !== deploy.apiBaseUrl || benchmark.passed !== benchmark.cases) throw new Error('Cloud live checks must pass before updating the bot.')
const token = process.env.TELEGRAM_BOT_TOKEN
if (!token) throw new Error('Server bot token is missing.')
const response = await fetch(`${deploy.pagesUrl}deployment.json?verify=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) })
if (!response.ok) throw new Error('GitHub Pages is still publishing. Retry after the build completes.')
const live = await response.json()
if (live.sourceCommit !== deploy.sourceCommit || live.apiBaseUrl !== deploy.apiBaseUrl) throw new Error('GitHub Pages has not switched to this build yet.')
const status = await (await fetch(`${deploy.apiBaseUrl}/api/rag/status`, { signal: AbortSignal.timeout(15000) })).json()
if (!status.ready) throw new Error('Public API models are not ready.')
async function call(method, body) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
    const data = await res.json()
    if (!data.ok) throw new Error(`Telegram API rejected ${method} (${data.error_code})`)
    return data.result
  } catch { throw new Error(`Could not complete ${method}; no token or request URL logged.`) }
}
const oldMenu = await call('getChatMenuButton', {})
writeFileSync('.local/telegram-menu-backup.json', JSON.stringify({ at: new Date().toISOString(), menu: oldMenu }, null, 2))
const menuUrl = `${deploy.pagesUrl}?v=${deploy.sourceCommit.slice(0, 12)}`
await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Открыть FindIT', web_app: { url: menuUrl } } })
const menu = await call('getChatMenuButton', {})
const actualUrl = menu.web_app?.url ? new URL(menu.web_app.url) : null
const expectedUrl = new URL(menuUrl)
if (menu.type !== 'web_app' || !actualUrl || actualUrl.origin !== expectedUrl.origin || actualUrl.pathname !== expectedUrl.pathname) throw new Error('Telegram menu verification failed.')
// Some Bot API responses return the canonical URL without the version query.
// Verify the actual target serves the expected build rather than relying on query retention.
const actualDeployment = await (await fetch(new URL(`deployment.json?verify=${Date.now()}`, actualUrl), { cache: 'no-store' })).json()
if (actualDeployment.sourceCommit !== deploy.sourceCommit || actualDeployment.apiBaseUrl !== deploy.apiBaseUrl) throw new Error('The actual bot target is not serving this release.')
const evidence = { ...deploy, verifiedAt: new Date().toISOString(), telegramMenu: menu, modelsReady: status.ready, anonymousDemoEnabled: false, note: 'Default bot menu updated. Existing open Mini Apps must be closed and reopened. Availability and compute details are recorded above.' }
writeFileSync('docs/hw3/evidence/deployment.json', JSON.stringify(evidence, null, 2))
console.log(JSON.stringify({ pagesUrl: deploy.pagesUrl, apiBaseUrl: deploy.apiBaseUrl, telegramMenuUrl: menu.web_app.url, verified: true }))
