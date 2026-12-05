# Prépare une nouvelle version de Dancing! SANS Git.
#   1. télécharge le dernier code de GitHub (archive .zip de la branche main) ;
#   2. met à jour ce dossier et le dossier portable dist\Dancing! (code de l'appli seulement : tes réglages, vidéos et outils restent) ;
#   3. construit dist\Dancing!-Setup.exe avec build-installer.ps1 ;
#   4. ouvre la page « Nouvelle release » de GitHub et copie les notes de version dans le presse-papiers.
# Il reste à glisser Dancing!-Setup.exe dans la page, coller les notes (Ctrl+V) et cliquer « Publish release ».
# Utilisation : clic droit sur ce fichier > « Exécuter avec PowerShell »,
#           ou : powershell -ExecutionPolicy Bypass -File publier-sans-git.ps1
param([string]$Branch = 'main')
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$portable = Join-Path $root 'dist\Dancing!'
$setupExe = Join-Path $root 'app\target\release\dancing-setup.exe'

if (-not (Test-Path -LiteralPath (Join-Path $portable 'Dancing!.exe'))) { throw "Dossier portable introuvable : $portable" }
if (-not (Test-Path -LiteralPath $setupExe)) { throw "Installateur introuvable : $setupExe" }

$work = Join-Path $env:TEMP ('dancing-maj-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    Write-Host '1/4  Téléchargement du code depuis GitHub...'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $zip = Join-Path $work 'source.zip'
    Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/Underspace1/Dancing/archive/refs/heads/$Branch.zip" -OutFile $zip
    & "$env:WINDIR\System32\tar.exe" -xf $zip -C $work
    if ($LASTEXITCODE) { throw "Archive illisible (code $LASTEXITCODE)" }
    $src = (Get-ChildItem -LiteralPath $work -Directory | Select-Object -First 1).FullName
    $version = (Get-Content -Raw -LiteralPath (Join-Path $src 'package.json') | ConvertFrom-Json).version
    Write-Host "     version $version"

    Write-Host '2/4  Mise à jour du projet et du dossier portable...'
    # projet : tous les fichiers du dépôt (les dossiers data, videos, cache, runtime, dist ne sont pas dans le dépôt : ils restent tels quels)
    Copy-Item -Path (Join-Path $src '*') -Destination $root -Recurse -Force
    # portable : le code de l'appli seulement
    $skip = @('dancing.test.mjs', 'make-store-widgets.mjs')
    Get-ChildItem -LiteralPath $src -Filter '*.mjs' -File | Where-Object { $skip -notcontains $_.Name } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $portable -Force
    }
    foreach ($f in @('package.json', 'README.md', 'RELEASE_NOTES.md')) { Copy-Item -LiteralPath (Join-Path $src $f) -Destination $portable -Force }
    foreach ($d in @('web', 'store')) {
        $from = Join-Path $src $d; $to = Join-Path $portable $d
        if (Test-Path -LiteralPath $from) {
            New-Item -ItemType Directory -Path $to -Force | Out-Null
            Copy-Item -Path (Join-Path $from '*') -Destination $to -Recurse -Force
        }
    }

    Write-Host '3/4  Construction de l''installateur...'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'build-installer.ps1')
    if ($LASTEXITCODE) { throw "build-installer.ps1 a échoué (code $LASTEXITCODE)" }
    $out = Join-Path $root 'dist\Dancing!-Setup.exe'

    Write-Host '4/4  Ouverture de la page de release...'
    $notes = Join-Path $root 'RELEASE_NOTES.md'
    if (Test-Path -LiteralPath $notes) { Get-Content -Raw -LiteralPath $notes | Set-Clipboard; Write-Host '     notes de version copiées dans le presse-papiers' }
    $title = [uri]::EscapeDataString("Dancing! $version")
    Start-Process "https://github.com/Underspace1/Dancing/releases/new?tag=v$version&title=$title"
    Start-Process explorer.exe "/select,`"$out`""
    Write-Host ''
    Write-Host "Prêt : $out"
    Write-Host 'Sur la page GitHub : glisse Dancing!-Setup.exe, colle les notes (Ctrl+V), puis « Publish release ».'
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
