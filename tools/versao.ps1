# Calcula a versão do site a partir dos arquivos, grava em version.json e no index.html
# (o "?v=" força o navegador a baixar os arquivos novos). Roda sozinho antes de cada commit.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$utf = New-Object Text.UTF8Encoding $false

$indexPath = Join-Path $root 'index.html'
$index = [IO.File]::ReadAllText($indexPath, $utf).Replace("`r`n", "`n")
$clean = [regex]::Replace($index, '\?v=[0-9a-f]+"', '"')
$clean = [regex]::Replace($clean, '(<meta name="versao" content=")[0-9a-f]*(">)', '$1$2')

# Número mostrado ao lado do título (arquivo VERSION).
$number = [IO.File]::ReadAllText((Join-Path $root 'VERSION')).Trim()
# O site muda a cada commit (chega na hora a todos), mas VERSION só muda quando se publica um programa novo. Para o número
# ao lado do título acompanhar as atualizações do site, soma-se a contagem de commits desde a última mudança de VERSION
# (o commit que está sendo feito conta): 1.14.4 -> 1.14.4.1, 1.14.4.2... e volta a ficar 1.14.5 quando sair programa novo.
try {
  & git -C $root diff HEAD --quiet -- VERSION 2>$null
  $versaoMudou = ($LASTEXITCODE -ne 0)   # programa novo sendo publicado agora: o número fica limpo (1.15.0)
  $base = (& git -C $root log -1 --format=%H -- VERSION 2>$null)
  if ($base -and -not $versaoMudou) { $n = [int](& git -C $root rev-list --count "$base..HEAD" 2>$null) + 1; if ($n -gt 0) { $number = "$number.$n" } }
} catch { }
$clean = [regex]::Replace($clean, '(<meta name="numero" content=")[\d.]*(">)', "`${1}$number`${2}")

$text = $clean
$files = @('style.css', 'entrar.html') + @(Get-ChildItem (Join-Path $root 'js') -Filter *.js | Sort-Object Name | ForEach-Object { "js/$($_.Name)" })
foreach ($f in $files) { $text += [IO.File]::ReadAllText((Join-Path $root $f), $utf).Replace("`r`n", "`n") }
$sha = [Security.Cryptography.SHA256]::Create().ComputeHash($utf.GetBytes($text))
$version = -join ($sha[0..5] | ForEach-Object { $_.ToString('x2') })

$new = [regex]::Replace($clean, '(<meta name="versao" content=")(">)', "`${1}$version`${2}")
$new = [regex]::Replace($new, '(src="(?:js|vendor)/[^"?]+\.js|href="style\.css)"', "`$1?v=$version`"")
[IO.File]::WriteAllText($indexPath, $new, $utf)

$jsonPath = Join-Path $root 'version.json'
$data = if (Test-Path $jsonPath) { [IO.File]::ReadAllText($jsonPath, $utf) | ConvertFrom-Json } else { New-Object psobject }
$data | Add-Member -NotePropertyName web -NotePropertyValue $version -Force
[IO.File]::WriteAllText($jsonPath, (($data | ConvertTo-Json -Depth 5) + "`n"), $utf)
"versao $version"
