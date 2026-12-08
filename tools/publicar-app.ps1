# Publica uma versão nova dos aplicativos: monta o instalador do Windows, pega o APK do
# GitHub Actions, cria o release e avisa os aplicativos instalados (version.json).
# Uso: powershell -File tools\publicar-app.ps1 -Versao 1.8.0 -Notas "..."
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Versao,
  [Parameter(Mandatory = $true)][string]$Notas
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
$utf = New-Object Text.UTF8Encoding $false
function Run($what) { if ($LASTEXITCODE -ne 0) { throw "falhou: $what" } }

foreach ($edit in @(@('desktop\app\package.json', '("version": ")[\d.]+(")'), @('desktop\app\main.js', '(RpgTelepatiaDesktop/)[\d.]+()'))) {
  $p = Join-Path $root $edit[0]
  $t = [IO.File]::ReadAllText($p, $utf)
  [IO.File]::WriteAllText($p, [regex]::Replace($t, $edit[1], "`${1}$Versao`${2}"), $utf)
}
[IO.File]::WriteAllText((Join-Path $root 'VERSION'), "$Versao`n", $utf)
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'tools\versao.ps1') | Out-Null
git add desktop VERSION index.html version.json; git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { git commit -q -m "Versao $Versao`n`nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"; Run commit }
git push -q; Run push

# Espera o build aprovado que contenha o código atual de cada aplicativo.
function Get-Build($workflow, $paths) {
  $code = (git log -1 --format=%H -- $paths).Trim()
  for ($i = 0; $i -lt 90; $i++) {
    $runs = gh run list --workflow $workflow --branch main --event push --limit 15 --json databaseId,headSha,status,conclusion,number | ConvertFrom-Json
    $pending = $false
    foreach ($r in $runs) {
      git merge-base --is-ancestor $code $r.headSha
      if ($LASTEXITCODE -ne 0) { continue }
      if ($r.status -ne 'completed') { $pending = $true; continue }
      if ($r.conclusion -eq 'success') { return $r }
    }
    if (-not $pending -and $i -gt 6) { throw "O build '$workflow' do código atual falhou." }
    gh run list --workflow $workflow --branch main --limit 1 --json databaseId | ConvertFrom-Json | ForEach-Object { gh run watch $_.databaseId | Out-Null }
  }
  throw "Tempo esgotado esperando o build '$workflow'."
}
$windows = Get-Build 'Windows' @('desktop', '.github/workflows/windows.yml')
$android = Get-Build 'Android' @('android', '.github/workflows/android.yml')

$dist = Join-Path $root "desktop\build\release-$Versao"
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
gh run download $windows.databaseId -n setup -D $dist; Run instalador
gh run download $android.databaseId -n apk -D $dist; Run apk
$exe = Join-Path $dist 'RpgTelepatia-Setup.exe'
$apk = Join-Path $dist 'RpgTelepatia.apk'
# Só publica arquivos com registro de origem (attestation) deste repositório, feitos pelo workflow certo.
foreach ($f in @(@($exe, 'windows.yml'), @($apk, 'android.yml'))) {
  gh attestation verify $f[0] --repo GuigaToledo/rpg-telepatia --signer-workflow "GuigaToledo/rpg-telepatia/.github/workflows/$($f[1])" | Out-Null
  Run "conferir a origem de $(Split-Path -Leaf $f[0])"
}
gh release create "v$Versao" $exe $apk --title "Rpg Telepatia $Versao" --notes $Notas; Run release
$base = "https://github.com/GuigaToledo/rpg-telepatia/releases/download/v$Versao"
$p = Join-Path $root 'version.json'
$data = [IO.File]::ReadAllText($p, $utf) | ConvertFrom-Json
$data | Add-Member -Force -NotePropertyName windows -NotePropertyValue ([ordered]@{ version = $Versao; url = "$base/RpgTelepatia-Setup.exe"; sha256 = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower() })
$data | Add-Member -Force -NotePropertyName android -NotePropertyValue ([ordered]@{ code = [int]$android.number; url = "$base/RpgTelepatia.apk"; sha256 = (Get-FileHash $apk -Algorithm SHA256).Hash.ToLower() })
[IO.File]::WriteAllText($p, (($data | ConvertTo-Json -Depth 5) + "`n"), $utf)
git add version.json; git commit -q -m "Avisa os aplicativos da versao $Versao`n`nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"; Run commit
git push -q; Run push
"Publicado $Versao (Android build $($android.number))"
