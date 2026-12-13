param([switch]$Build)
$ErrorActionPreference = 'Stop'
$repoPath = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoPath
New-Item -ItemType Directory -Force .local | Out-Null

$nodeCandidates = @($env:FINDIT_NODE_PATH)
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if ($nodeCommand) { $nodeCandidates += $nodeCommand.Source }
$runtimePackages = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue | Sort-Object Version -Descending
foreach ($runtimePackage in $runtimePackages) { $nodeCandidates += Join-Path $runtimePackage.InstallLocation 'dependencies/node/bin/node.exe' }
$nodeRuntime = $null
foreach ($candidate in $nodeCandidates) {
  if ($candidate -and (Test-Path -LiteralPath $candidate)) {
    $version = & $candidate --version
    if ($version -match '^v(\d+)' -and [int]$matches[1] -ge 24) { $nodeRuntime = $candidate; break }
  }
}
if (!$nodeRuntime) { throw 'Node.js 24+ required. Install it or set FINDIT_NODE_PATH to a Node 24 executable.' }
Write-Output "Node runtime: $nodeRuntime"

$ollamaReady = $false
try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2; $ollamaReady = $true } catch { }
if (!$ollamaReady) {
  $ollamaBinary = Join-Path $repoPath '.local/tools/ollama/ollama.exe'
  if (!(Test-Path -LiteralPath $ollamaBinary)) {
    $ollamaCommand = Get-Command ollama.exe -ErrorAction SilentlyContinue
    if (!$ollamaCommand) { throw 'Install Ollama or extract its Windows archive to .local/tools/ollama.' }
    $ollamaBinary = $ollamaCommand.Source
  }
  $env:OLLAMA_HOST = '127.0.0.1:11434'
  $env:OLLAMA_MODELS = Join-Path $repoPath '.local/models'
  $env:OLLAMA_NO_CLOUD = '1'
  $ollamaProcess = Start-Process -FilePath $ollamaBinary -ArgumentList 'serve' -WorkingDirectory $repoPath -WindowStyle Hidden -RedirectStandardOutput (Join-Path $repoPath '.local/ollama.stdout.log') -RedirectStandardError (Join-Path $repoPath '.local/ollama.stderr.log') -PassThru
  $ollamaProcess.Id | Set-Content .local/ollama.pid
}

if ($Build -or !(Test-Path dist/index.html)) {
  & $nodeRuntime node_modules/typescript/bin/tsc -b
  if ($LASTEXITCODE -ne 0) { throw 'TypeScript check failed.' }
  & $nodeRuntime node_modules/vite/bin/vite.js build
  if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
}
$appReady = $false
try { $status = Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/rag/status' -TimeoutSec 5; $appReady = $status.localOnly -eq $true } catch { }
if (!$appReady) {
  $appProcess = Start-Process -FilePath $nodeRuntime -ArgumentList 'server/index.mjs' -WorkingDirectory $repoPath -WindowStyle Hidden -RedirectStandardOutput (Join-Path $repoPath '.local/server.stdout.log') -RedirectStandardError (Join-Path $repoPath '.local/server.stderr.log') -PassThru
  $appProcess.Id | Set-Content .local/server.pid
}
Write-Output 'FindIT: http://127.0.0.1:3001/'
Write-Output 'Logs and process IDs are in .local/. No paid API is used.'
