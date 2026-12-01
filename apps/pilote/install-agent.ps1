# Installation verifiee de l'agent de commandes Hermes, sans administrateur.
$ErrorActionPreference = 'Stop'
$base = 'https://votre-domaine.example/echo-VOTRE_CLE'
$jeton = '<JETON>'
$versionAttendue = 'sol-20261201-9'
$dir = Join-Path $env:USERPROFILE 'hermes'
$agent = Join-Path $dir 'agent.ps1'
$stage = Join-Path $dir 'agent.nouveau.ps1'
$probeFile = Join-Path $dir 'install-probe.txt'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function AgentPathFromCommand($line) {
    if (-not $line) { return $null }
    $line = $line.Replace('""', '"')
    $m = [regex]::Match($line, '(?i)(?:^|\s)-File\s+(?:"([^"]+\.ps1)"|''([^'']+\.ps1)''|([^\s]+\.ps1))')
    if (-not $m.Success) { return $null }
    foreach ($g in $m.Groups[1..3]) { if ($g.Success) { return $g.Value } }
    return $null
}
function IsCommandAgent($line) {
    if (-not $line) { return $false }
    $path = AgentPathFromCommand $line
    if ($path -and (Test-Path -LiteralPath $path)) {
        try {
            $head = Get-Content -LiteralPath $path -TotalCount 50 -ErrorAction Stop | Out-String
            if ($head -match 'agent-pc-cmd\.ps1|releve les ordres deposes par le deck|HermesEchoPcCmd') { return $true }
            $body = Get-Content -LiteralPath $path -Raw -ErrorAction Stop
            if ($body -match '/metriques/.*?/cmd' -and $body -match '/metriques/.*?/ack') { return $true }
        } catch { }
    }
    return ($line -match '(?i)(agent-pc-cmd|agent-[a-f0-9]{16}\.ps1|[\\/]hermes[\\/]agent\.ps1)')
}
function RunningAgents {
    @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" |
        Where-Object { $_.ProcessId -ne $PID -and (IsCommandAgent $_.CommandLine) })
}

try {
    Write-Host '1/4 Telechargement et validation...'
    Invoke-WebRequest -UseBasicParsing -Uri "$base/metriques/$jeton/agent-cmd.ps1" -OutFile $stage
    $bytes = [System.IO.File]::ReadAllBytes($stage)
    if (@($bytes | Where-Object { $_ -gt 127 }).Count -gt 0) { throw 'Agent non ASCII' }
    $source = [System.IO.File]::ReadAllText($stage, [System.Text.Encoding]::ASCII)
    # Motif volontairement limite a A REMPLACER : la route substitue le marqueur de
    # jeton partout dans ce script, y compris dans une condition qui le citerait ;
    # c'est ce qui faisait echouer le telechargement ("Jeton ou version absente").
    if ($source -match '<A REMPLACER>' -or $source -notmatch [regex]::Escape("$" + "VersionAgent = '$versionAttendue'")) {
        throw 'Jeton ou version absente du telechargement'
    }
    $tokens = $null; $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($stage, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count -gt 0) { throw ('Syntaxe PowerShell invalide: ' + $errors[0].Message) }
    $sha = (Get-FileHash -LiteralPath $stage -Algorithm SHA256).Hash.ToLowerInvariant()

    Write-Host '2/4 Arret des agents concurrents...'
    # Une ancienne tache de session pourrait relancer une copie au prochain login.
    # Ces operations sont FACULTATIVES : une tache systeme non modifiable ne doit pas
    # faire echouer l'installation ("Acces refuse" alors que l'agent, lui, est bien
    # arretable). On signale, on continue.
    try {
        foreach ($task in @(Get-ScheduledTask -ErrorAction SilentlyContinue)) {
            if ($null -eq $task) { continue }
            foreach ($action in @($task.Actions)) {
                if ($action.Execute -match '(?i)(powershell|pwsh)(\.exe)?$' -and (IsCommandAgent $action.Arguments)) {
                    try {
                        Disable-ScheduledTask -InputObject $task -ErrorAction Stop | Out-Null
                        Write-Host ('Tache ancienne desactivee: ' + $task.TaskPath + $task.TaskName)
                    } catch {
                        Write-Host ('Tache non modifiable, ignoree: ' + $task.TaskPath + $task.TaskName)
                    }
                    break
                }
            }
        }
    } catch {
        Write-Host 'Liste des taches inaccessible, on continue.'
    }
    foreach ($p in @(RunningAgents)) {
        try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop }
        catch { Write-Host ('Processus non arretable (ignore): PID ' + $p.ProcessId) }
    }
    Start-Sleep -Milliseconds 500
    $restants = @(RunningAgents)
    if ($restants.Count -gt 0) { throw ('Agents encore actifs, droits insuffisants : ' + (($restants | ForEach-Object ProcessId) -join ',')) }
    Copy-Item -LiteralPath $stage -Destination $agent -Force
    if ((Get-FileHash -LiteralPath $agent -Algorithm SHA256).Hash.ToLowerInvariant() -ne $sha) { throw 'Copie agent incorrecte' }
    Remove-Item -LiteralPath $stage -Force

    Write-Host '3/4 Nettoyage des lanceurs et demarrage...'
    $startup = [Environment]::GetFolderPath('Startup')
    $vbs = Join-Path $startup 'hermes-agent.vbs'
    foreach ($old in @(Get-ChildItem -LiteralPath $startup -Filter '*.vbs' -ErrorAction SilentlyContinue)) {
        if ($old.FullName -eq $vbs) { continue }
        $content = Get-Content -LiteralPath $old.FullName -Raw -ErrorAction Stop
        if (IsCommandAgent $content) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction Stop }
    }
    $line = 'CreateObject("WScript.Shell").Run "powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File ""' + $agent + '""", 0, False'
    Set-Content -LiteralPath $vbs -Value $line -Encoding ASCII
    $probe = 'install-' + [guid]::NewGuid().ToString('N')
    Set-Content -LiteralPath $probeFile -Value $probe -Encoding ASCII
    Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + $vbs + '"')

    Write-Host '4/4 Attente de la preuve envoyee au pont...'
    $confirmed = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        try {
            $ack = Invoke-RestMethod -Method Get -Uri "$base/kv/pcack" -TimeoutSec 5 -ErrorAction Stop
            if ($ack.id -eq $probe -and $ack.version -eq $versionAttendue -and $ack.sha256 -eq $sha -and $ack.ok) {
                $confirmed = $true
                Write-Host ('OK - agent ' + $ack.version + ' PID ' + $ack.pid + ' SHA256 ' + $ack.sha256)
                break
            }
        } catch { }
    }
    if (-not $confirmed) { throw ('Aucune preuve du nouvel agent sous 30 s; voir ' + $probeFile + ' et agent-pc-cmd.log') }
    $instances = @(RunningAgents)
    if ($instances.Count -ne 1 -or $instances[0].ProcessId -ne [int]$ack.pid) {
        throw ('Preuve recue mais instances concurrentes: ' + (($instances | ForEach-Object ProcessId) -join ','))
    }
    Write-Host ('Lanceur: ' + $vbs)
} catch {
    Write-Host ('ECHEC - ' + $_.Exception.Message)
    exit 1
}
