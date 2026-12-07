# Starts the RCOMSDEP Next.js app (http://localhost:3000).
# Double-click start-stack.cmd, or run:
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\start-stack.ps1
$ErrorActionPreference = 'Continue'

Set-Location -Path $PSScriptRoot

Write-Host 'RCOMSDEP - starting the Next.js workspace...'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '  Node.js was not found. Install Node 20.12 or newer, then retry.'
  exit 1
}

if (-not (Test-Path '.env.local')) {
  Write-Host ''
  Write-Host '  Supabase is not configured yet:'
  Write-Host '    1. Copy-Item .env.example .env.local'
  Write-Host '    2. Add NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY'
  Write-Host '    3. Apply supabase/migrations/20261203000000_core.sql in the Supabase SQL editor'
  Write-Host '    4. Run: npm run seed'
  Write-Host ''
  Write-Host '  The app will still start; the login page shows the setup checklist.'
  Write-Host ''
}

if (-not (Test-Path 'node_modules\.bin\next.cmd')) {
  Write-Host '  Installing dependencies (first run)...'
  npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    Write-Host '  npm install failed. Fix the error above and retry.'
    exit 1
  }
}

Start-Job -ScriptBlock {
  Start-Sleep -Seconds 6
  Start-Process 'http://localhost:3000/' | Out-Null
} | Out-Null

Write-Host '  App        http://localhost:3000/'
Write-Host '  Demo login employee_mining_01@rcs.example / Password123!  (after seeding)'
Write-Host '  Press Ctrl+C to stop.'
Write-Host ''

npm run dev
