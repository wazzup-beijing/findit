import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

process.loadEnvFile('.env')
const token = process.env.CLOUDFLARE_API_TOKEN
const account = process.env.CLOUDFLARE_ACCOUNT_ID
const botToken = process.env.TELEGRAM_BOT_TOKEN
if (!token || !/^[a-f0-9]{32}$/i.test(account ?? '') || !botToken) throw new Error('Local .env needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and TELEGRAM_BOT_TOKEN.')
mkdirSync('.local', { recursive: true })
const clean = value => String(value).replaceAll(token, '[redacted]').replaceAll(botToken, '[redacted]')
async function api(path, method = 'GET', body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000),
  })
  const data = await res.json()
  if (!res.ok || data.success !== true) throw new Error(`Cloudflare API ${res.status}: ${clean(data.errors?.map(e => `${e.code}: ${e.message}`).join('; ') || 'request rejected')}`)
  return data.result
}
const verified = await api('/user/tokens/verify')
if (verified.status !== 'active') throw new Error('Cloudflare token is not active.')
const databases = await api(`/accounts/${account}/d1/database?name=findit-hw3`)
let database = databases.find(db => db.name === 'findit-hw3')
if (!database) database = await api(`/accounts/${account}/d1/database`, 'POST', { name: 'findit-hw3' })
await api(`/accounts/${account}/d1/database/${database.uuid}/query`, 'POST', { sql: readFileSync('cloud/schema.sql', 'utf8') })

const config = JSON.parse(readFileSync('cloud/wrangler.json', 'utf8'))
config.main = resolve('cloud/worker.mjs')
config.account_id = account
config.d1_databases[0].database_id = database.uuid
// No paid subscription, model upgrade, or billing endpoint is called by this script.
writeFileSync('.local/cloud-wrangler.json', JSON.stringify(config, null, 2))
const configPath = resolve('.local/cloud-wrangler.json')
const cli = ['node_modules/wrangler/bin/wrangler.js']
const childEnv = { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false' }
function wrangler(args, input) {
  try {
    const output = execFileSync(process.execPath, [...cli, ...args, '--config', configPath], { env: childEnv, encoding: 'utf8', input, maxBuffer: 8 * 1024 * 1024 })
    console.log(clean(output))
    return output
  } catch (error) {
    throw new Error(clean(error.stdout || error.stderr || 'Wrangler command failed.'))
  }
}
const deployed = wrangler(['deploy'])
wrangler(['secret', 'put', 'TELEGRAM_BOT_TOKEN'], botToken + '\n')
const urls = [...deployed.matchAll(/https:\/\/[a-z0-9.-]+\.workers\.dev/g)].map(m => m[0])
if (!urls.length) throw new Error('Deployment completed but no workers.dev URL was returned. Check the Cloudflare dashboard.')
const apiBaseUrl = urls.at(-1)
let status
for (let i = 0; i < 10; i++) {
  try {
    status = await (await fetch(`${apiBaseUrl}/api/rag/status`, { signal: AbortSignal.timeout(15000) })).json()
    if (status.ready && status.localOnly === false) break
  } catch { /* deployment propagation */ }
  await new Promise(resolve => setTimeout(resolve, 2000))
}
if (!status?.ready || status.localOnly !== false) throw new Error('Cloud deployment is not ready yet. Do not switch Pages or Telegram.')
const anonymous = await fetch(`${apiBaseUrl}/api/rag/operations`, { signal: AbortSignal.timeout(15000) })
if (anonymous.status !== 401) throw new Error('Anonymous access check failed. Do not publish this deployment.')
const manifest = { apiBaseUrl, pagesUrl: 'https://wazzup-beijing.github.io/findit/', provider: 'cloudflare-workers', compute: 'Cloudflare Workers AI, independent of the local computer', auth: 'signed-telegram-initData', deployedAt: new Date().toISOString(), localOnly: false }
writeFileSync('.local/public-runtime.json', JSON.stringify(manifest, null, 2))
writeFileSync('docs/hw3/evidence/cloud-deployment.json', JSON.stringify({ ...manifest, configuredModels: status, anonymousStatus: anonymous.status, liveModelBenchmarkCompleted: false }, null, 2))
console.log(JSON.stringify({ apiBaseUrl, ready: true, next: 'Run the real cloud model checks before switching Pages and Telegram.' }))
