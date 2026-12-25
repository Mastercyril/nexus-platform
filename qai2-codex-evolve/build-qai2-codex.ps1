# Build and self-test qai2-codex-evolve on Windows (free, local Ollama).
$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Modelfile = Join-Path $Here "..\modelfiles\Modelfile.qai2-codex-evolve"
$Python = if (Get-Command python -ErrorAction SilentlyContinue) { "python" } else { "py" }

if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) { throw "Ollama is not installed or not on PATH." }
$models = (ollama list) -join "`n"
if ($models -notmatch "josephdougherty483/qai2") {
    Write-Host "Base model josephdougherty483/qai2 not found locally; pulling it (free)."
    ollama pull josephdougherty483/qai2
}
ollama create qai2-codex-evolve -f $Modelfile

& $Python (Join-Path $Here "codex_math.py") self-test | Out-Null
if ($LASTEXITCODE -eq 0) { Write-Host "codex_math self-test: PASS" } else { throw "codex_math self-test failed" }
& $Python (Join-Path $Here "qlink_qtoken.py") self-test
Push-Location $Here
& $Python -m unittest test_evolve_codex
Pop-Location
& $Python (Join-Path $Here "evolve_codex.py") --ingest (Join-Path $Here "knowledge")
$Cards = Join-Path $Here "knowledge\breakthrough_codex_cards.json"
if (Test-Path $Cards) {
    & $Python (Join-Path $Here "evolve_codex.py") --ingest-cards $Cards --strict-ceiling
    if ($LASTEXITCODE -ne 0) { throw "Breakthrough Codex card ingest failed" }
}
ollama run qai2-codex-evolve "Reply with one sentence: who are you?"
Write-Host "qai2-codex-evolve is ready. Start the learning chat with: $Python evolve_codex.py --chat"
