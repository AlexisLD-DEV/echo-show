# Pluie de code en VIDEO, en boucle, sur tous les ecrans.
# Aucun navigateur : un lecteur portable (mpv) joue un fichier video local.
# Ce script est bavard : en cas d'echec il dit ou, et il attend une touche.
$ErrorActionPreference = "Stop"

$base = "https://votre-domaine.example/echo-VOTRE_CLE"
$cle  = "@CLE@"
$dir  = Join-Path $env:LOCALAPPDATA "HermesMatrix"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

# Chaque etape est remontee au pont : sans ca, un echec en local est invisible
# depuis le serveur (le script s'arrete et la fenetre se ferme).
function Journal($etape, $detail) {
    try {
        $corps = @{ etape = "$etape"; detail = "$detail"; quand = (Get-Date).ToString("HH:mm:ss") } | ConvertTo-Json -Compress
        Invoke-RestMethod -Uri "$base/a/$cle/kv/plulog" -Method Post -Body $corps -ContentType "application/json" -TimeoutSec 12 | Out-Null
    } catch { }
}

function Echec($msg) {
    Write-Host ""
    Write-Host "ECHEC - $msg" -ForegroundColor Red
    Journal "echec" $msg
    Write-Host ""
    Read-Host "Appuie sur Entree pour fermer"
    exit 1
}

Journal "demarrage" "script lance ; dossier $dir"
Get-Process -Name "matrix", "mpv" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 400

$mpvDir = Join-Path $dir "mpv"
$mpvExe = Join-Path $mpvDir "mpv.exe"
# d3dcompiler_43.dll n'existe que dans le build autonome : sa presence prouve que
# le lecteur installe est le bon. Sans ce temoin, l'ancien build (qui exigeait le
# runtime Visual C++ absent) serait reutilise et ne demarrerait jamais.
$temoin = Join-Path $mpvDir "d3dcompiler_43.dll"
if ((-not (Test-Path $mpvExe)) -or (-not (Test-Path $temoin))) {
    if (Test-Path $mpvDir) { Remove-Item $mpvDir -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host "1/3 telechargement du lecteur (48 Mo, une seule fois)..."
    $zip = Join-Path $dir "mpv.zip"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri "$base/mpv.zip" -OutFile $zip -TimeoutSec 600
    } catch {
        Echec ("telechargement du lecteur : " + $_.Exception.Message)
    }
    $tailleZip = [int]((Get-Item $zip).Length / 1MB)
    Write-Host "    -> $tailleZip Mo"
    if ($tailleZip -lt 20) { Echec "le zip du lecteur est trop petit, telechargement incomplet." }
    Write-Host "    extraction..."
    try {
        Expand-Archive -Path $zip -DestinationPath $mpvDir -Force
    } catch {
        Echec ("extraction : " + $_.Exception.Message)
    }
    Remove-Item $zip -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path $mpvExe)) { Echec "mpv.exe absent apres extraction." }
    Journal "lecteur" "extrait ($tailleZip Mo)"
} else {
    Write-Host "1/3 lecteur deja present."
}

$video = Join-Path $dir "pluie.mp4"
if (-not (Test-Path $video) -or ((Get-Item $video).Length -lt 1000000)) {
    Write-Host "2/3 telechargement de la video (19 Mo)..."
    try {
        Invoke-WebRequest -UseBasicParsing -Uri "$base/pluie.mp4" -OutFile $video -TimeoutSec 600
    } catch {
        Echec ("telechargement de la video : " + $_.Exception.Message)
    }
} else {
    Write-Host "2/3 video deja presente."
}
$mo = [math]::Round((Get-Item $video).Length / 1MB)
Write-Host "    -> $video ($mo Mo)"
if ($mo -lt 5) { Echec "la video telechargee est trop petite." }

Journal "video" "$mo Mo"
Write-Host "3/3 lecture en boucle..."
Add-Type -AssemblyName System.Windows.Forms
$ecrans = [System.Windows.Forms.Screen]::AllScreens
Write-Host "    -> $($ecrans.Length) ecran(s) detecte(s)"
$feuille = New-Object -ComObject WScript.Shell
for ($i = 0; $i -lt $ecrans.Length; $i++) {
    $proc = Start-Process -FilePath $mpvExe -ArgumentList @(
        "--loop", "--fullscreen", "--ontop", "--no-osc", "--border=no", "--panscan=1.0",
        "--really-quiet", "--no-terminal", "--fs-screen=$i", "`"$video`""
    ) -WorkingDirectory $mpvDir -PassThru
    # mpv reste parfois derriere les fenetres ouvertes : on le passe devant.
    Start-Sleep -Milliseconds 900
    try { $feuille.AppActivate($proc.Id) | Out-Null } catch { }
}

Start-Sleep -Seconds 2
Journal "lancement" "$($ecrans.Length) ecran(s)"
$vivants = @(Get-Process -Name "mpv" -ErrorAction SilentlyContinue)
if ($vivants.Count -eq 0) {
    Echec "le lecteur n'a pas demarre. Lance a la main pour voir le message : $mpvExe"
}
Journal "actifs" "$($vivants.Count) lecteur(s)"
Write-Host "    -> $($vivants.Count) lecteur(s) actif(s)"

Write-Host ""
Write-Host "Pluie en boucle. Bouge la souris pour arreter."
Write-Host "Cette fenetre doit rester ouverte."

$p0 = [System.Windows.Forms.Cursor]::Position
while ($true) {
    Start-Sleep -Milliseconds 150
    $p = [System.Windows.Forms.Cursor]::Position
    if ([math]::Abs($p.X - $p0.X) -gt 10 -or [math]::Abs($p.Y - $p0.Y) -gt 10) { break }
    if (-not (Get-Process -Name "mpv" -ErrorAction SilentlyContinue)) { break }
}
Get-Process -Name "mpv" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Write-Host "Arrete."
