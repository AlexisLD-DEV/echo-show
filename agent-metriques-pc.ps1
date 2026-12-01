<#
  agent-metriques-pc.ps1  -  publie l'etat du PC Windows vers l'Echo Show (pont Hermes)
  ------------------------------------------------------------------------------------
  Toutes les 10 s : mesure CPU, RAM, uptime, disques, temperatures, puis POST du
  resultat en JSON sur le pont Hermes (stockage KV "pc"), que l'app du kiosque lit
  toutes les 5 s.

  TEMPERATURES - LA LIMITE, A LIRE AVANT DE CHERCHER UN BUG
  Windows n'expose AUCUNE temperature de coeur CPU fiable en standard. Le script
  tente, dans cet ordre :
    1. LibreHardwareMonitor / OpenHardwareMonitor avec son serveur web active
       (Options > Remote Web Server > Run, port 8085 par defaut) : lecture de
       http://localhost:8085/data.json  ->  source_temp = 'lhm'. C'est la SEULE
       source vraiment fiable, et la seule qui donne aussi le GPU.
    2. WMI MSAcpi_ThermalZoneTemperature (ACPI) -> source_temp = 'wmi'. Cette
       classe renvoie souvent une zone thermique de la carte mere (pas le coeur du
       CPU), et n'existe pas du tout sur beaucoup de cartes de bureau : l'echec est
       normal et silencieux.
    3. Sinon : temp_cpu / temp_gpu = null, source_temp = null. Le script n'invente
       JAMAIS de valeur ; l'app affiche "-" et "capteur indisponible".
  Pour de vraies temperatures : installer LibreHardwareMonitor, activer son serveur
  web, et le laisser tourner a cote de ce script.

  TROIS FACONS DE LANCER LE SCRIPT
    1) A la main (pour tester, une fenetre reste ouverte) :
         powershell -ExecutionPolicy Bypass -File .\agent-metriques-pc.ps1
    2) Tache planifiee au demarrage (recommande : silencieux, redemarre avec Windows)
         schtasks /Create /TN "Hermes-PC" /SC ONSTART /RL LIMITED /F ^
           /TR "powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\hermes\agent-metriques-pc.ps1"
       (mettre le chemin reel du .ps1 ; verifier avec: schtasks /Query /TN "Hermes-PC")
    3) Raccourci dans le dossier Demarrage (au login de l'utilisateur seulement)
         Win+R -> shell:startup -> clic droit > Nouveau > Raccourci, cible :
         powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\hermes\agent-metriques-pc.ps1

  COMMENT L'ARRETER
    - lance a la main : Ctrl+C dans la fenetre, ou fermer la fenetre
    - lance par la tache planifiee :  schtasks /End /TN "Hermes-PC"
      (et /Delete /TN "Hermes-PC" pour la supprimer)
    - au plus simple, s'il n'y a qu'une instance :
      Get-Process powershell | Where-Object { $_.MainWindowTitle -eq '' } | Stop-Process
      ou : Stop-Process -Id (Get-Content .\pid.txt) si vous l'avez note.
    Le script n'ecrit rien dans le registre ni dans le systeme : l'arreter suffit.

  JOURNAL
    agent-metriques-pc.log a cote du script. Rotation simple : au-dela de 200 Ko,
    le fichier est reecrit avec ses 250 dernieres lignes.
#>

# ---------------------------------------------------------------------------
# PARAMETRES
# ---------------------------------------------------------------------------
$Base = 'https://votre-domaine.example/echo-VOTRE_CLE'

# $Jeton : jeton DEDIE aux metriques, pas la cle d'agent du pont. Il n'autorise que
# deux choses : telecharger ce script et ecrire le fichier kv/pc. Meme s'il fuite, il
# ne donne aucun acces a l'Echo (ni exec, ni capture d'ecran, ni redemarrage).
# Il est deja rempli ci-dessous si ce fichier a ete telecharge depuis le pont.
$Jeton = '<A REMPLACER>'

$Intervalle   = 10      # secondes entre deux mesures
$TailleLogMax = 200KB   # taille du journal avant rotation simple
$Uri          = "$Base/metriques/$Jeton"

$Dossier = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($Dossier)) { $Dossier = (Get-Location).Path }
$Log = Join-Path $Dossier 'agent-metriques-pc.log'

# ---------------------------------------------------------------------------
# JOURNAL (ne doit jamais faire planter le script)
# ---------------------------------------------------------------------------
# Journal : ne pas repeter la meme erreur plus d'une fois toutes les 5 minutes,
# sinon une panne persistante ferait tourner le fichier sans arret.
$script:DernieresErreurs = @{}

function Write-Log {
    param([string]$Message, [string]$CleErreur = '')
    try {
        if ($CleErreur) {
            $maintenant = Get-Date
            $dernier = $script:DernieresErreurs[$CleErreur]
            if ($null -ne $dernier -and ($maintenant - $dernier).TotalSeconds -lt 300) { return }
            $script:DernieresErreurs[$CleErreur] = $maintenant
        }
        if (Test-Path -LiteralPath $Log) {
            $fiche = Get-Item -LiteralPath $Log -ErrorAction SilentlyContinue
            if ($null -ne $fiche -and $fiche.Length -gt $TailleLogMax) {
                # rotation simple : on ne garde que la fin du journal
                $garde = Get-Content -LiteralPath $Log -Tail 250 -ErrorAction SilentlyContinue
                Set-Content -LiteralPath $Log -Value $garde -Encoding UTF8 -ErrorAction SilentlyContinue
            }
        }
        $ligne = '{0}  {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Message
        Add-Content -LiteralPath $Log -Value $ligne -Encoding UTF8 -ErrorAction SilentlyContinue
    } catch {
        # si le journal est impossible a ecrire, on continue sans journal
    }
}

try {
    # Windows 10 ancien : forcer TLS 1.2 pour parler a https://votre-domaine.example
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
    Write-Log ("tls: {0}" -f $_.Exception.Message)
}

# ---------------------------------------------------------------------------
# FABRICATION DU JSON (a la main : garantit la forme exacte du contrat,
# quel que soit ConvertTo-Json et la culture locale)
# ---------------------------------------------------------------------------
function Format-JsonTexte {
    param($Valeur)
    if ($null -eq $Valeur) { return 'null' }
    $s = [string]$Valeur
    $s = $s.Replace('\', '\\').Replace('"', '\"')
    $s = $s.Replace("`r", ' ').Replace("`n", ' ').Replace("`t", ' ')
    return '"' + $s + '"'
}

function Format-JsonNombre {
    param($Valeur, [int]$Decimales = 1)
    if ($null -eq $Valeur) { return 'null' }
    $double = 0.0
    $ok = $false
    if ($Valeur -is [double] -or $Valeur -is [single] -or $Valeur -is [int] -or
        $Valeur -is [int64] -or $Valeur -is [decimal]) {
        $double = [double]$Valeur
        $ok = $true
    } else {
        $texte = [string]$Valeur
        $ok = [double]::TryParse($texte, [ref]$double)
        if (-not $ok) {
            # "42.5" sur un Windows francais (virgule decimale) : second essai invariant
            $secours = 0.0
            $ok = [double]::TryParse($texte, [System.Globalization.NumberStyles]::Float,
                [System.Globalization.CultureInfo]::InvariantCulture, [ref]$secours)
            if ($ok) { $double = $secours }
        }
    }
    if (-not $ok) { return 'null' }
    if ([double]::IsNaN($double) -or [double]::IsInfinity($double)) { return 'null' }
    if ($Decimales -le 0) { $format = '0' } else { $format = '0.' + ('0' * $Decimales) }
    return ([math]::Round($double, $Decimales)).ToString($format,
        [System.Globalization.CultureInfo]::InvariantCulture)
}

# ---------------------------------------------------------------------------
# TEMPERATURES
# ---------------------------------------------------------------------------
function Convert-LhmArbre {
    # Aplatit l'arbre de /data.json (LibreHardwareMonitor) en liste de capteurs.
    param($Noeud, $Liste)
    if ($null -eq $Noeud) { return }
    $props = @($Noeud.PSObject.Properties.Name)
    if (($props -contains 'Text') -and ($props -contains 'Value') -and ($props -contains 'Type')) {
        [void]$Liste.Add([pscustomobject]@{
            Texte  = [string]$Noeud.Text
            Valeur = [string]$Noeud.Value
            Type   = [string]$Noeud.Type
        })
    }
    if ($props -contains 'Children') {
        foreach ($enfant in @($Noeud.Children)) {
            Convert-LhmArbre -Noeud $enfant -Liste $Liste
        }
    }
}

function Select-TempLhm {
    # Premier capteur de temperature dont le nom correspond a un des motifs.
    param($Capteurs, [string[]]$Motifs)
    foreach ($motif in $Motifs) {
        $trouve = $Capteurs | Where-Object { $_.Texte -match $motif } | Select-Object -First 1
        if ($null -ne $trouve) {
            $brut = ($trouve.Valeur -replace '[^0-9,\.\-]', '') -replace ',', '.'
            $valeur = 0.0
            if ([double]::TryParse($brut, [ref]$valeur)) {
                if ($valeur -gt 0 -and $valeur -lt 150) { return [math]::Round($valeur, 1) }
            }
        }
    }
    return $null
}

function Get-Temperatures {
    $resultat = [ordered]@{ cpu = $null; gpu = $null; source = $null }

    # 1) LibreHardwareMonitor / OpenHardwareMonitor, serveur web sur le port 8085
    try {
        $donnees = Invoke-RestMethod -Uri 'http://localhost:8085/data.json' -TimeoutSec 4 -ErrorAction Stop
        $capteurs = New-Object System.Collections.ArrayList
        Convert-LhmArbre -Noeud $donnees -Liste $capteurs
        $temporaires = @($capteurs | Where-Object { $_.Type -eq 'Temperature' })
        if ($temporaires.Count -gt 0) {
            $resultat['cpu'] = Select-TempLhm -Capteurs $temporaires -Motifs @(
                'CPU Package', 'Core \(Tctl/Tdie\)', 'Core Max', 'CPU Cores', 'CPU Total')
            $resultat['gpu'] = Select-TempLhm -Capteurs $temporaires -Motifs @(
                'GPU Core', 'GPU Hot Spot', 'GPU Temperature')
            if (($null -ne $resultat['cpu']) -or ($null -ne $resultat['gpu'])) {
                $resultat['source'] = 'lhm'
            }
        }
    } catch {
        # normal si LibreHardwareMonitor n'est pas installe ou pas demarre
    }
    if ($resultat['source'] -eq 'lhm') { return $resultat }

    # 2) WMI ACPI : souvent absent sur une tour, parfois une zone de la carte mere
    try {
        $zones = Get-CimInstance -Namespace 'root/WMI' -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop
        foreach ($zone in @($zones)) {
            if ($null -ne $zone.CurrentTemperature) {
                $celsius = ([double]$zone.CurrentTemperature / 10) - 273.15
                if ($celsius -gt 5 -and $celsius -lt 125) {
                    $resultat['cpu'] = [math]::Round($celsius, 1)
                    $resultat['source'] = 'wmi'
                    break
                }
            }
        }
    } catch {
        # tres frequent sur les cartes de bureau ("classe non valide") : on ignore
    }

    # 3) Sinon on laisse null : l'app affichera "-"
    return $resultat
}

# ---------------------------------------------------------------------------
# AUTRES MESURES (chacune protegee : une erreur ne tue jamais le script)
# ---------------------------------------------------------------------------
function Get-CpuPct {
    try {
        $echantillon = Get-Counter -Counter '\Processor(_Total)\% Processor Time' `
                                   -SampleInterval 1 -MaxSamples 1 -ErrorAction Stop
        $valeur = $echantillon.CounterSamples[0].CookedValue
        if ($null -ne $valeur) { return [math]::Round([double]$valeur, 1) }
    } catch {
        Write-Log ("cpu: Get-Counter indisponible ({0}) - repli CIM" -f $_.Exception.Message) 'cpu'
    }
    # Repli : les noms de compteurs sont traduits sur un Windows francais, le chemin
    # anglais ci-dessus echoue alors ; la classe de perf CIM marche dans tous les cas.
    try {
        $total = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor -ErrorAction Stop |
                 Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1
        if ($null -ne $total -and $null -ne $total.PercentProcessorTime) {
            return [math]::Round([double]$total.PercentProcessorTime, 1)
        }
    } catch {
        Write-Log ("cpu: CIM indisponible ({0})" -f $_.Exception.Message) 'cpu-cim'
    }
    return $null
}

function Get-Systeme {
    $info = [ordered]@{ nom = $env:COMPUTERNAME; ram_used_mb = $null; ram_total_mb = $null; uptime_s = $null }
    try {
        $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
        if ($null -ne $os) {
            if ($os.TotalVisibleMemorySize -and $os.FreePhysicalMemory) {
                $totalMo = [double]$os.TotalVisibleMemorySize / 1024
                $libreMo = [double]$os.FreePhysicalMemory / 1024
                $info['ram_total_mb'] = [math]::Round($totalMo, 0)
                $info['ram_used_mb']  = [math]::Round($totalMo - $libreMo, 0)
            }
            if ($null -ne $os.LastBootUpTime) {
                $secondes = ((Get-Date) - $os.LastBootUpTime).TotalSeconds
                if ($secondes -ge 0) { $info['uptime_s'] = [int64][math]::Round($secondes, 0) }
            }
        }
    } catch {
        Write-Log ("systeme: {0}" -f $_.Exception.Message) 'systeme'
    }
    if ([string]::IsNullOrWhiteSpace($info['nom'])) { $info['nom'] = 'PC-WINDOWS' }
    return $info
}

function Get-Disques {
    $liste = @()
    try {
        $volumes = Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction Stop
        foreach ($volume in @($volumes)) {
            try {
                if ($null -eq $volume.Size -or [double]$volume.Size -le 0) { continue }
                $liste += [ordered]@{
                    nom      = [string]$volume.DeviceID
                    libre_go = [math]::Round([double]$volume.FreeSpace / 1GB, 1)
                    total_go = [math]::Round([double]$volume.Size / 1GB, 1)
                }
            } catch {
                Write-Log ("disque: {0}" -f $_.Exception.Message) 'disques'
            }
        }
    } catch {
        Write-Log ("disques: {0}" -f $_.Exception.Message) 'disques'
    }
    return $liste
}

function Get-TopProcessus {
    # Les trois processus les plus gourmands. PercentProcessorTime est exprimé sur
    # l'ensemble des coeurs : on divise par le nombre de coeurs pour un % système.
    $liste = @()
    try {
        $coeurs = [int]$env:NUMBER_OF_PROCESSORS
        if ($coeurs -lt 1) { $coeurs = 1 }
        $bruts = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process -ErrorAction Stop |
                 Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' } |
                 Sort-Object -Property PercentProcessorTime -Descending |
                 Select-Object -First 3
        foreach ($brut in @($bruts)) {
            $cpu = $null
            if ($null -ne $brut.PercentProcessorTime) {
                $cpu = [math]::Round([double]$brut.PercentProcessorTime / $coeurs, 1)
            }
            $ram = $null
            try {
                $proc = Get-Process -Id $brut.IDProcess -ErrorAction Stop
                $ram = [math]::Round([double]$proc.WorkingSet64 / 1MB, 0)
            } catch { }
            # les instances multiples portent un suffixe (#1, #2...) : on le retire
            $nom = [regex]::Replace([string]$brut.Name, '#\d+$', '')
            $liste += [ordered]@{ nom = $nom; cpu_pct = $cpu; ram_mb = $ram }
        }
    } catch {
        Write-Log ("top: {0}" -f $_.Exception.Message) 'top'
    }
    return $liste
}

function Get-Mesure {
    $cpu          = Get-CpuPct
    $systeme      = Get-Systeme
    $temperatures = Get-Temperatures
    $disques      = @(Get-Disques)
    $tops         = @(Get-TopProcessus)
    $ts           = [int64]([datetimeoffset]::UtcNow).ToUnixTimeSeconds()

    $elementsTop = New-Object System.Collections.Generic.List[string]
    foreach ($t in $tops) {
        $elementsTop.Add('{"nom":' + (Format-JsonTexte $t['nom']) + ',"cpu_pct":' + (Format-JsonNombre $t['cpu_pct'] 1) + ',"ram_mb":' + (Format-JsonNombre $t['ram_mb'] 0) + '}')
    }

    $elements = New-Object System.Collections.Generic.List[string]
    foreach ($disque in $disques) {
        $elements.Add('{"nom":' + (Format-JsonTexte $disque['nom']) + ',"libre_go":' + (Format-JsonNombre $disque['libre_go'] 1) + ',"total_go":' + (Format-JsonNombre $disque['total_go'] 1) + '}')
    }

    $json = '{' + `
        '"ts":' + $ts + ',' + `
        '"nom":' + (Format-JsonTexte $systeme['nom']) + ',' + `
        '"cpu_pct":' + (Format-JsonNombre $cpu 1) + ',' + `
        '"ram_used_mb":' + (Format-JsonNombre $systeme['ram_used_mb'] 0) + ',' + `
        '"ram_total_mb":' + (Format-JsonNombre $systeme['ram_total_mb'] 0) + ',' + `
        '"uptime_s":' + (Format-JsonNombre $systeme['uptime_s'] 0) + ',' + `
        '"temp_cpu":' + (Format-JsonNombre $temperatures['cpu'] 1) + ',' + `
        '"temp_gpu":' + (Format-JsonNombre $temperatures['gpu'] 1) + ',' + `
        '"disques":[' + ($elements -join ',') + '],' + `
        '"top":[' + ($elementsTop -join ',') + '],' + `
        '"source_temp":' + (Format-JsonTexte $temperatures['source']) + '}'

    return @{
        json     = $json
        cpu      = $cpu
        temp_cpu = $temperatures['cpu']
        source   = $temperatures['source']
        nb_disq  = $disques.Count
    }
}

# ---------------------------------------------------------------------------
# GARDE-FOU : cle non renseignee
# ---------------------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($Jeton) -or $Jeton.Length -lt 16) {
    Write-Host "Jeton de metriques absent : telecharge ce script depuis le pont, il contient deja le jeton."
    Write-Log 'arret: jeton non renseigne'
    exit 1
}

# ---------------------------------------------------------------------------
# BOUCLE PRINCIPALE
# ---------------------------------------------------------------------------
Write-Log ("demarrage - cible {0} - toutes les {1} s" -f $Base, $Intervalle)
Write-Host ("Metriques PC -> " + $Uri + "  toutes les " + $Intervalle + " s. Ctrl+C pour arreter.")

$compteur = 0
while ($true) {
    $debut = Get-Date
    try {
        $mesure = Get-Mesure
        try {
            Invoke-RestMethod -Method Post -Uri $Uri -ContentType 'application/json' `
                              -Body $mesure['json'] -TimeoutSec 10 -ErrorAction Stop | Out-Null
            $compteur = $compteur + 1
            if ($compteur -eq 1 -or ($compteur % 30) -eq 0) {
                Write-Log ("envoi ok #{0} cpu={1} temp_cpu={2} source={3} disques={4}" -f `
                    $compteur, $mesure['cpu'], $mesure['temp_cpu'], $mesure['source'], $mesure['nb_disq'])
            }
        } catch {
            Write-Log ("envoi echoue: {0}" -f $_.Exception.Message) 'envoi'
        }
    } catch {
        Write-Log ("boucle: {0}" -f $_.Exception.Message) 'boucle'
    }
    $ecoule  = ((Get-Date) - $debut).TotalSeconds
    $attente = $Intervalle - $ecoule
    if ($attente -lt 1) { $attente = 1 }
    Start-Sleep -Seconds ([int][math]::Round($attente, 0))
}
