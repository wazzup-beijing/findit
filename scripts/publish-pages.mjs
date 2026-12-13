import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'

try { process.loadEnvFile('.env') } catch { /* secrets are optional for a static build */ }
const root = process.cwd()
const runtime = JSON.parse(readFileSync('.local/public-runtime.json', 'utf8'))
if (runtime.provider !== 'cloudflare-workers') throw new Error('Deploy the cloud backend first. A local tunnel does not satisfy the no-computer deployment requirement.')
const benchmark = JSON.parse(readFileSync('docs/hw3/evidence/cloud-live.json', 'utf8'))
if (benchmark.apiBaseUrl !== runtime.apiBaseUrl || benchmark.passed !== benchmark.cases || Date.parse(benchmark.generatedAt) < Date.parse(runtime.deployedAt)) throw new Error('The current cloud deployment must pass its live model checks before Pages can be switched.')
const api = new URL(runtime.apiBaseUrl)
if (api.protocol !== 'https:' || api.username || api.password || ['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)) throw new Error('Expected the configured public HTTPS API origin.')
const mode = await (await fetch(`${api.origin}/api/integration/status`, { signal: AbortSignal.timeout(15000) })).json()
if (mode.mode !== 'telegram') throw new Error('Refusing to publish an API with anonymous demo access.')
const git = args => execFileSync('git', args, { encoding: 'utf8', cwd: root }).trim()
if (git(['status', '--porcelain'])) throw new Error('Commit source changes before publishing the Pages build.')
const sourceCommit = git(['rev-parse', 'HEAD'])
const out = resolve('.local/pages-dist')
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', out], {
  stdio: 'inherit', env: { ...process.env, VITE_API_BASE_URL: api.origin, VITE_STORAGE_MODE: 'local', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
})
writeFileSync(join(out, '.nojekyll'), '')
const cloud = runtime.provider === 'cloudflare-workers'
const deployment = { sourceCommit, apiBaseUrl: api.origin, pagesUrl: runtime.pagesUrl, builtAt: new Date().toISOString(), auth: 'signed-telegram-initData', compute: cloud ? 'Cloudflare Workers AI, no local computer dependency' : 'local Ollama, no paid inference API', availability: cloud ? 'Subject to free Cloudflare quotas; no paid plan enabled.' : 'Temporary API URL; requires the computer, models and tunnel to remain running.' }
writeFileSync(join(out, 'deployment.json'), JSON.stringify(deployment, null, 2))
for (const name of readdirSync(out, { recursive: true })) {
  const file = join(out, name)
  if (!statSync(file).isFile()) continue
  if (/(^|[\\/])(?:\.env|Data|server|\.local)(?:[\\/]|$)/.test(name)) throw new Error('Private/server file found in static output.')
  if (process.env.TELEGRAM_BOT_TOKEN && readFileSync(file).includes(Buffer.from(process.env.TELEGRAM_BOT_TOKEN))) throw new Error('Secret found in static output.')
}
git(['fetch', 'origin', 'gh-pages'])
const parent = git(['rev-parse', 'origin/gh-pages'])
const index = resolve(`.local/pages-index-${randomUUID()}`)
const env = { ...process.env, GIT_INDEX_FILE: index }
const stagedGit = args => execFileSync('git', [`--git-dir=${resolve('.git')}`, `--work-tree=${out}`, ...args], { encoding: 'utf8', cwd: out, env }).trim()
stagedGit(['read-tree', '--empty'])
stagedGit(['add', '--all'])
const tree = stagedGit(['write-tree'])
const commit = git(['commit-tree', tree, '-p', parent, '-m', `deploy: RAG client ${sourceCommit.slice(0, 7)} with authenticated API`])
execFileSync('git', ['push', 'origin', `${commit}:refs/heads/gh-pages`], { stdio: 'inherit' })
git(['update-ref', 'refs/heads/gh-pages', commit])
const remote = git(['ls-remote', 'origin', 'refs/heads/gh-pages']).split(/\s/)[0]
if (remote !== commit) throw new Error('Remote Pages branch did not match the deployment commit.')
writeFileSync('.local/last-pages-deploy.json', JSON.stringify({ ...deployment, pagesCommit: commit }, null, 2))
console.log(JSON.stringify({ sourceCommit, pagesCommit: commit, pagesUrl: runtime.pagesUrl }))
