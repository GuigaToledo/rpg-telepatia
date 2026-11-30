# Monta o programa de Windows: baixa o Electron oficial, confere, junta o app e gera o instalador.
param([switch]$ExigirInstalador)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$version = 'v45.5.0'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$build = Join-Path $root 'build'
$dist = Join-Path $root 'dist'
$stage = Join-Path $build 'Rpg Telepatia'
New-Item -ItemType Directory -Force $build, $dist | Out-Null

$zipName = "electron-$version-win32-x64.zip"
$zip = Join-Path $build $zipName
$base = "https://github.com/electron/electron/releases/download/$version"
if (-not (Test-Path $zip)) { Invoke-WebRequest -UseBasicParsing "$base/$zipName" -OutFile $zip }
$sums = Join-Path $build 'SHASUMS256.txt'
Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt" -OutFile $sums
$expected = (Get-Content $sums | Where-Object { $_ -like "*$zipName" }) -split '\s+' | Select-Object -First 1
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $expected) { throw 'O Electron baixado não confere (SHA256).' }

if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
[IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
Rename-Item (Join-Path $stage 'electron.exe') 'Rpg Telepatia.exe'
Remove-Item (Join-Path $stage 'resources\default_app.asar')
$appDir = Join-Path $stage 'resources\app'
Copy-Item (Join-Path $root 'app') $appDir -Recurse

# Ícone .ico (PNG de 256 px dentro do formato ICO)
$png = [IO.File]::ReadAllBytes((Join-Path $root '..\img\icon-256.png'))
$ms = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter $ms
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$png.Length); $w.Write([uint32]22)
$w.Write($png); $w.Flush()
$ico = Join-Path $appDir 'icon.ico'
[IO.File]::WriteAllBytes($ico, $ms.ToArray())

# Capturador do som de outros programas
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /optimize+ /codepage:65001 /platform:x64 "/out:$appDir\TelepatiaAudio.exe" (Join-Path $root 'AudioCapture.cs')
if ($LASTEXITCODE -ne 0) { throw 'falha ao compilar o capturador' }

# Instalador padrão (Inno Setup). Sem ele instalado, só a pasta do programa é montada.
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    if ($ExigirInstalador) { throw 'Inno Setup 6 não encontrado' }
    "Programa montado em $stage (o instalador é gerado pelo GitHub Actions)."
    return
}
$version = (Get-Content (Join-Path $root 'app\package.json') -Raw | ConvertFrom-Json).version
& $iscc /Q "/DVersion=$version" (Join-Path $root 'installer.iss')
if ($LASTEXITCODE -ne 0) { throw 'falha ao gerar o instalador' }
Get-Item (Join-Path $dist 'RpgTelepatia-Setup.exe') | Select-Object Name, Length
