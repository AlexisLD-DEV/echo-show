# agent-pc-cmd.ps1 -- releve les ordres deposes par le deck sur le pont et les execute.
#
# A lancer sur le PC (fenetre PowerShell, ou tache planifiee /SC ONLOGON /RL LIMITED).
# Ne demande aucun droit administrateur. Actions autorisees, rien d'autre :
#   fenetres    remet les applis en place (disposition-fenetres.ps1)
#   veilleepc   eteint l'ecran du PC (veille-ecran.ps1)
#   reveilpc    rallume l'ecran du PC
#   verrou      verrouille la session Windows
#   capturepc   capture l'ecran du PC dans kv/pccapture.png (visuel de controle)
#   youtube     ouvre YouTube dans le navigateur par defaut
#   musique / suivant / precedent    touches multimedia (lecture-pause, piste)
#   volplus / volmoins / muetpc      volume systeme
#   bureau      affiche le bureau (Windows + D)
#
# Le jeton est deja dans le script quand il est telecharge depuis le pont.
# Fichier volontairement sans accents : Windows PowerShell 5.1 lit l'UTF-8 sans BOM
# de facon aleatoire, un accent mal decode casse le script.

$Jeton    = '<A REMPLACER>'
$VersionAgent = 'sol-20261201-9'
$Base     = 'https://votre-domaine.example/echo-VOTRE_CLE'
$Intervalle = 2
$Dossier  = Split-Path -Parent $MyInvocation.MyCommand.Path
$Journal  = Join-Path $Dossier 'agent-pc-cmd.log'
$CheminAgent = $MyInvocation.MyCommand.Path
$EmpreinteAgent = (Get-FileHash -LiteralPath $CheminAgent -Algorithm SHA256).Hash.ToLowerInvariant()
$MutexAgent = [System.Threading.Mutex]::new($false, 'Local\HermesEchoPcCmd')
if (-not $MutexAgent.WaitOne(0)) {
    Write-Host 'Un autre agent Hermes est deja actif dans cette session.'
    exit 2
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Des agents plus anciens peuvent tourner en parallele (taches planifiees, anciens
# lanceurs) et voler les ordres du pont : plusieurs repondent, et le bouton VEILLE
# executait l'ancien code. On les arrete tous, sauf soi-meme et sauf l'installeur.
# Le tri se fait sur la ligne de commande : seuls les scripts agent.ps1 sont vises.
try {
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object {
            $_.ProcessId -ne $PID -and
            $_.CommandLine -and
            ($_.CommandLine -match '(?i)\.ps1') -and
            ($_.CommandLine -notmatch '(?i)install|ia\.ps1')
        } |
        ForEach-Object {
            try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { }
        }
} catch { }

function Note($texte) {
    $ligne = ('{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $texte)
    try { Add-Content -Path $Journal -Value $ligne -Encoding UTF8 } catch { }
    Write-Host $ligne
}

if ([string]::IsNullOrWhiteSpace($Jeton) -or $Jeton.Length -lt 16) {
    Write-Host 'Jeton absent : telecharge ce script depuis le pont, il contient deja le jeton.'
    exit 1
}

$UriCmd = '{0}/metriques/{1}/cmd' -f $Base, $Jeton
$UriAck = '{0}/metriques/{1}/ack' -f $Base, $Jeton
$UriCapture = '{0}/metriques/{1}/capture' -f $Base, $Jeton
$UriFenetres = '{0}/metriques/{1}/fenetres' -f $Base, $Jeton
$UriScene    = '{0}/metriques/{1}/scene' -f $Base, $Jeton
$UriEtat     = '{0}/metriques/{1}/etatpc' -f $Base, $Jeton
$UriScenes   = '{0}/metriques/{1}/scenes' -f $Base, $Jeton

# Touches multimedia : keybd_event, aucun droit administrateur, aucune dependance.
function Touche($vk) {
    if (-not ('Nat.Keys' -as [type])) {
        Add-Type -Namespace Nat -Name Keys -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
'@
    }
    [Nat.Keys]::keybd_event([byte]$vk, 0, 1, 0)   # KEYUP
    [Nat.Keys]::keybd_event([byte]$vk, 0, 3, 0)   # KEYUP bis : un seul appui
}

# Rectangle de la source demandee : "tout" (bureau virtuel), "0"/"1"/"2" (un ecran), ou "fenetre"
# (fenetre gardee au premier plan au moment du choix, memorisee dans $CibleHwnd).
# API Windows pour les fenetres : rectangle, deplacement, restauration. Compile une seule fois.
function ChargerFen {
    if ('Nat.Fen' -as [type]) { return }
    Add-Type -TypeDefinition @'
namespace Nat {
    public class Fen {
        public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
        delegate bool EnumProc(System.IntPtr h, System.IntPtr l);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool EnumWindows(EnumProc cb, System.IntPtr l);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool IsWindowVisible(System.IntPtr h);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool IsWindow(System.IntPtr h);
        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern int GetWindowTextLengthW(System.IntPtr h);
        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern int GetWindowTextW(System.IntPtr h, System.Text.StringBuilder s, int n);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern System.IntPtr GetForegroundWindow();
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool GetWindowRect(System.IntPtr h, out RECT r);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool SetWindowPos(System.IntPtr h, System.IntPtr apres, int x, int y, int cx, int cy, uint drapeaux);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool ShowWindow(System.IntPtr h, int n);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool SetForegroundWindow(System.IntPtr h);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern void SwitchToThisWindow(System.IntPtr h, bool alt);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern System.IntPtr SendMessage(System.IntPtr h, uint msg, System.IntPtr w, System.IntPtr l);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool PostMessage(System.IntPtr h, uint msg, System.IntPtr w, System.IntPtr l);

        public static System.IntPtr Actif() { return GetForegroundWindow(); }
        public static bool Existe(long h) { return IsWindow(new System.IntPtr(h)); }
        public static int[] Rect(System.IntPtr h) {
            RECT r;
            if (!GetWindowRect(h, out r)) { return null; }
            return new int[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
        }
        public static bool Restaurer(long h) { return ShowWindow(new System.IntPtr(h), 9); }

        // Agrandit ET passe au premier plan. mpv lance en plein ecran peut rester
        // derriere les fenetres deja ouvertes : on ne compte pas sur lui.
        public static void Forcer(long h) {
            System.IntPtr p = new System.IntPtr(h);
            ShowWindow(p, 3);   // SW_MAXIMIZE
            if (!SetForegroundWindow(p)) { SwitchToThisWindow(p, true); }
        }
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern bool IsIconic(System.IntPtr h);

        // Affiche la fenetre SANS toucher a sa taille : SW_RESTORE (9) demaximise une
        // fenetre maximisee, ce qui la deplacait et la redimensionnait. On ne restaure
        // donc que si elle est reellement minimisee.
        public static void Montrer(long h) {
            if (IsIconic(new System.IntPtr(h))) { ShowWindow(new System.IntPtr(h), 9); }
        }
        // ecran : 2 = eteint, -1 = rallume (SC_MONITORPOWER sur HWND_BROADCAST)
        public static void Ecran(int mode) {
            SendMessage(new System.IntPtr(0xFFFF), 0x0112, new System.IntPtr(0xF170), new System.IntPtr(mode));
        }
        public static void Fermer(long h) { PostMessage(new System.IntPtr(h), 0x0010, System.IntPtr.Zero, System.IntPtr.Zero); }
        public static bool Premier(long h) {
            System.IntPtr p = new System.IntPtr(h);
            bool ok = SetForegroundWindow(p);
            if (!ok) { SwitchToThisWindow(p, true); }
            return ok;
        }
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern bool SetCursorPos(int x, int y);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, uint dwExtra);

        // Clic gauche reel a l'ecran : sert a poser le curseur dans la zone de saisie
        // de la WebUI sans bouger la fenetre.
        public static void Clic(int x, int y) {
            SetCursorPos(x, y);
            System.Threading.Thread.Sleep(70);
            mouse_event(0x0002, 0, 0, 0, 0);
            System.Threading.Thread.Sleep(45);
            mouse_event(0x0004, 0, 0, 0, 0);
        }

        // Molette vers le bas : fait defiler la conversation jusqu'au dernier message.
        // Le clic seul ne defile rien, et Ctrl+Fin n'agit que dans la zone de saisie.
        public static void Molette(int x, int y, int crans) {
            SetCursorPos(x, y);
            System.Threading.Thread.Sleep(60);
            for (int i = 0; i < crans; i++) {
                mouse_event(0x0800, 0, 0, unchecked((uint)-120), 0);
                System.Threading.Thread.Sleep(28);
            }
        }

        public static bool Placer(long h, int x, int y, int cx, int cy) {
            return SetWindowPos(new System.IntPtr(h), System.IntPtr.Zero, x, y, cx, cy, 0x0004 | 0x0010);
        }
        // Une ligne PAR FENETRE (et non par processus) : hwnd|pid|processus|titre|x|y|w|h
        // Get-Process ne rend qu'une fenetre par processus, ce qui perdait les fenetres
        // multiples de Firefox ou de Code (vecu : 4 fenetres -> une seule restauree).
        public static string[] Lister() {
            System.Collections.Generic.List<string> res = new System.Collections.Generic.List<string>();
            EnumWindows(delegate(System.IntPtr h, System.IntPtr l) {
                if (!IsWindowVisible(h)) { return true; }
                int len = GetWindowTextLengthW(h);
                if (len <= 0) { return true; }
                System.Text.StringBuilder sb = new System.Text.StringBuilder(len + 2);
                GetWindowTextW(h, sb, sb.Capacity);
                RECT r;
                if (!GetWindowRect(h, out r)) { return true; }
                int w = r.Right - r.Left;
                int hh = r.Bottom - r.Top;
                if (w < 120 || hh < 120) { return true; }
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                string proc = "";
                try { proc = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch (System.Exception) { }
                res.Add(h.ToInt64().ToString() + "|" + pid.ToString() + "|" + proc + "|" +
                        sb.ToString().Replace("|", "/") + "|" + r.Left.ToString() + "|" +
                        r.Top.ToString() + "|" + w.ToString() + "|" + hh.ToString());
                return true;
            }, System.IntPtr.Zero);
            return res.ToArray();
        }
    }
}
'@
}

function RectangleSource($src) {
    Add-Type -AssemblyName System.Windows.Forms
    if ($src -eq 'fenetre') {
        ChargerFen
        # fenetre figee : celle choisie sur l'Echo, sinon celle au premier plan. Dans les deux
        # cas on la garde, sinon l'Echo changerait de fenetre des que l'utilisateur clique ailleurs.
        if ($script:HwndDemande -gt 0) { $script:CibleHwnd = [IntPtr]$script:HwndDemande }
        if ($script:CibleHwnd -eq [IntPtr]::Zero) { $script:CibleHwnd = [Nat.Fen]::Actif() }
        $b = [Nat.Fen]::Rect($script:CibleHwnd)
        if ($null -ne $b -and $b[2] -gt 120 -and $b[3] -gt 120) {
            return (New-Object System.Drawing.Rectangle $b[0], $b[1], $b[2], $b[3])
        }
        $script:CibleHwnd = [IntPtr]::Zero                # fenetre fermee : on repasse au bureau
        $script:HwndDemande = 0
# Etat affiche sur l'Echo : muet et ecran. On le tient ici (le PC ne sait pas relire
# le muet sans API COM fragile) et on le publie dans kv/pcsys.json a chaque changement.
$script:Muet = $false
$script:EcranAllume = $true

        return [System.Windows.Forms.SystemInformation]::VirtualScreen
    }
    if ($src -match '^\d+$') {
        $ecrans = [System.Windows.Forms.Screen]::AllScreens
        $i = [int]$src
        if ($i -lt $ecrans.Count) { return $ecrans[$i].Bounds }
    }
    return [System.Windows.Forms.SystemInformation]::VirtualScreen
}

# Capture d'ecran : duplique la source demandee, reduit a 960 px de large, encode en JPEG et
# l'envoie au pont (l'Echo l'affiche). Renvoie la duree en millisecondes.
function EnvoyerCapture {
    param([string]$src = 'tout')
    $t0 = Get-Date
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $ecran = RectangleSource $src
    $bmp = New-Object System.Drawing.Bitmap $ecran.Width, $ecran.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($ecran.Left, $ecran.Top, 0, 0, $bmp.Size)
    # 960 px de large : c'est la largeur de l'ecran de l'Echo. Un PNG 3840x1080 (2-3 Mo)
    # serait illisible ET trop lourd pour le pont.
    $larg = 960
    $haut = [int]($bmp.Height * ($larg / $bmp.Width))
    $petit = New-Object System.Drawing.Bitmap $larg, $haut
    $g2 = [System.Drawing.Graphics]::FromImage($petit)
    $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g2.DrawImage($bmp, 0, 0, $larg, $haut)
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
             Where-Object { $_.MimeType -eq 'image/jpeg' }
    $par = [System.Drawing.Imaging.EncoderParameters]::new(1)
    $par.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]70)
    $flux = [System.IO.MemoryStream]::new()
    $petit.Save($flux, $codec, $par)
    $b64 = [Convert]::ToBase64String($flux.ToArray())
    $flux.Dispose(); $g2.Dispose(); $petit.Dispose(); $g.Dispose(); $bmp.Dispose()
    $corps = @{ image = $b64 } | ConvertTo-Json -Compress
    Invoke-RestMethod -Method Post -Uri $UriCapture -ContentType 'application/json' -Body $corps -TimeoutSec 25 -ErrorAction Stop | Out-Null
    $ms = [int](((Get-Date) - $t0).TotalMilliseconds)
    return $ms
}

# ---- scenes : memoriser puis replacer la disposition des fenetres
# Identification d'une fenetre, du plus fiable au moins fiable : son handle (tant que
# l'appli n'est pas relancee), son rang parmi les fenetres du meme processus, son titre
# (qui change des qu'une page web defile). C'est ce trio qui rend la scene solide.
# Selection d'un onglet dans une fenetre multi-onglets, par l'accessibilite Windows.
# Sert quand la session est ouverte dans un onglet mais que la fenetre porte un autre titre.
function SelectionnerOnglet([string]$cible) {
    try {
        Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop
        Add-Type -AssemblyName UIAutomationTypes -ErrorAction Stop
    } catch { return $null }
    $auto = [System.Windows.Automation.AutomationElement]
    $cond = New-Object System.Windows.Automation.PropertyCondition(
        $auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
    foreach ($f in (ListerFenetres)) {
        $h = [int64]$f.hwnd
        if (-not [Nat.Fen]::Existe($h)) { continue }
        try { $racine = $auto::FromHandle([System.IntPtr]$h) } catch { continue }
        if (-not $racine) { continue }
        try { $onglets = $racine.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond) } catch { continue }
        foreach ($o in $onglets) {
            $nom = ''
            try { $nom = [string]$o.Current.Name } catch { }
            if ($nom -and $nom.ToLower().Contains($cible.ToLower())) {
                try {
                    $motif = $o.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                    $motif.Select()
                    return $h
                } catch { }
            }
        }
    }
    return $null
}

function ListerFenetres {
    ChargerFen
    $liste = @()
    $rangs = @{}
    # fenetres systeme : jamais des fenetres de travail, elles polluaient les scenes
    $exclus = @('TextInputHost', 'SearchHost', 'ShellExperienceHost', 'StartMenuExperienceHost',
                'SystemSettings', 'ApplicationFrameHost')
    foreach ($ligne in [Nat.Fen]::Lister()) {
        $c = $ligne -split '\|'
        $proc = $c[2]
        if ([string]::IsNullOrWhiteSpace($proc)) { $proc = '?' }
        if ($exclus -contains $proc) { continue }
        if ($proc -eq 'explorer' -and $c[3] -eq 'Program Manager') { continue }
        if ($rangs.ContainsKey($proc)) { $rangs[$proc] = $rangs[$proc] + 1 } else { $rangs[$proc] = 0 }
        $liste += [pscustomobject]@{
            processus = $proc
            titre     = $c[3]
            hwnd      = [int64]$c[0]
            rang      = $rangs[$proc]
            x = [int]$c[4]; y = [int]$c[5]; w = [int]$c[6]; h = [int]$c[7]
        }
    }
    return $liste
}

function CapturerScene($nom) {
    if ([string]::IsNullOrWhiteSpace($nom)) { $nom = 'Scene' }
    $fen = @(ListerFenetres)
    if ($fen.Count -eq 0) { return @{ ok = $false; out = 'aucune fenetre visible' } }
    $corps = @{ nom = $nom; fenetres = $fen } | ConvertTo-Json -Depth 5 -Compress
    # envoi en octets UTF-8 : sinon les titres accentues arrivent casses ("Parametres")
    $octets = [System.Text.Encoding]::UTF8.GetBytes($corps)
    Invoke-RestMethod -Method Post -Uri $UriScene -ContentType 'application/json; charset=utf-8' -Body $octets -TimeoutSec 20 -ErrorAction Stop | Out-Null
    return @{ ok = $true; out = ($nom + ' : ' + $fen.Count + ' fenetres') }
}

function RestaurerScene($nom) {
    if ([string]::IsNullOrWhiteSpace($nom)) { return @{ ok = $false; out = 'scene non precisee' } }
    $toutes = Invoke-RestMethod -Method Get -Uri $UriScenes -TimeoutSec 20 -ErrorAction Stop
    $scene = $toutes.$nom
    if ($null -eq $scene) { return @{ ok = $false; out = ('scene inconnue: ' + $nom) } }
    ChargerFen
    $n = 0
    $manque = @()
    $actuelles = @(ListerFenetres)
    # 1. relancer ce qui est ferme, si la scene sait comment (champ "lancements" :
    #    {"firefox": "C:\...\firefox.exe https://a https://b"}). Jamais de doublon :
    #    on ne lance que si aucun fenetre de ce processus n'existe.
    $lances = @()
    if ($null -ne $scene.lancements) {
        foreach ($f in $scene.fenetres) {
            $proc = [string]$f.processus
            if ($lances -contains $proc) { continue }
            if (@($actuelles | Where-Object { $_.processus -eq $proc }).Count -gt 0) { continue }
            $cmd = $scene.lancements.$proc
            if ($null -eq $cmd) { continue }
            try {
                # une chaine = une commande ; un tableau = plusieurs fenetres (ex. 4 onglets
                # Hermes dans 4 fenetres Firefox separees, chacune a sa place)
                $comment = @()
                if ($cmd -is [System.Array]) { $comment = @($cmd) } else { $comment = @([string]$cmd) }
                foreach ($c in $comment) {
                    if ([string]::IsNullOrWhiteSpace($c)) { continue }
                    $c = [string]$c
                    # start "" : rend la main tout de suite et accepte chemin + arguments
                    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', ('start "" ' + $c) -WindowStyle Hidden
                    Start-Sleep -Milliseconds 1800
                }
                $lances += $proc
            } catch { Note ('scene: lancement KO ' + $proc + ' : ' + $_.Exception.Message) }
        }
    }
    if ($lances.Count -gt 0) {
        Note ('scene: relance de ' + ($lances -join ', '))
        Start-Sleep -Seconds 5
        $actuelles = @(ListerFenetres)
    }
    foreach ($f in $scene.fenetres) {
        $h = [int64]($f.hwnd)
        if ($h -ne 0 -and [Nat.Fen]::Existe($h)) {
            # 1. le handle memorise repond encore : c'est exactement la bonne fenetre
            [Nat.Fen]::Restaurer($h) | Out-Null
            [Nat.Fen]::Placer($h, [int]$f.x, [int]$f.y, [int]$f.w, [int]$f.h) | Out-Null
            $n++
            continue
        }
        # 2. sinon on retrouve la fenetre du meme processus
        $meme = @($actuelles | Where-Object { $_.processus -eq $f.processus } | Sort-Object hwnd)
        if ($meme.Count -eq 0) { $manque += $f.processus; continue }
        $cible = $null
        foreach ($c in $meme) { if ($c.titre -eq $f.titre) { $cible = $c } }
        if ($null -eq $cible -and $null -ne $f.rang -and [int]$f.rang -lt $meme.Count) {
            $cible = $meme[[int]$f.rang]
        }
        if ($null -eq $cible) { $cible = $meme[0] }
        [Nat.Fen]::Restaurer([int64]$cible.hwnd) | Out-Null
        [Nat.Fen]::Placer([int64]$cible.hwnd, [int]$f.x, [int]$f.y, [int]$f.w, [int]$f.h) | Out-Null
        $n++
    }
    # on termine par le premier plan : 1er onglet (Ctrl+1) puis bas de page (Ctrl+Fin)
    $procs = @($scene.fenetres | ForEach-Object { [string]$_.processus } | Select-Object -Unique)
    $finales = @(ListerFenetres | Where-Object { $procs -contains $_.processus })
    if ($finales.Count -gt 0) { PremierOngletEtBas $finales }
    $out = ('{0} fenetres replacees' -f $n)
    if ($lances.Count -gt 0) { $out = $out + ' (' + ($lances -join ', ') + ' relance)' }
    if ($manque.Count -gt 0) { $out = $out + ' - fermees: ' + (($manque | Select-Object -Unique) -join ', ') }
    return @{ ok = $true; out = $out }
}



# Premier plan, puis 1er onglet (Ctrl+1), puis bas de page (Ctrl+Fin) : on voit
# tout de suite le dernier message de chaque session.
function PremierOngletEtBas($fen) {
    Add-Type -AssemblyName System.Windows.Forms
    foreach ($f in $fen) {
        if (-not [Nat.Fen]::Existe($f.hwnd)) { continue }
        [Nat.Fen]::Premier($f.hwnd) | Out-Null
        Start-Sleep -Milliseconds 300
        try { [System.Windows.Forms.SendKeys]::SendWait('^{1}') } catch { }
        Start-Sleep -Milliseconds 180
        try { [System.Windows.Forms.SendKeys]::SendWait('^{END}') } catch { }
        Start-Sleep -Milliseconds 120
    }
}

# ---- Le poste de travail Hermes : 5 fenetres, toujours les memes places -----
# Une par colonne du bureau virtuel : 2 sur l'ecran de gauche, 1 au milieu,
# 1 perso a droite. On ne se fie PAS a l'URL (l'id de session change a chaque
# fois) : on compte les fenetres dont le TITRE contient "Hermes".
function OuvrirHermes {
    ChargerFen
    Add-Type -AssemblyName System.Windows.Forms
    $pro = 'https://pro.votre-domaine.example'
    $perso = 'https://votre-domaine.example'
    $cible = 5
    $fen = @(ListerFenetres | Where-Object {
        $_.processus -eq 'firefox' -and ($_.titre -match 'Hermes') } | Sort-Object hwnd)
    $ouvertes = 0
    if ($fen.Count -lt $cible) {
        $manque = $cible - $fen.Count
        $liste = @()
        for ($i = 0; $i -lt $manque; $i++) {
            # le perso est toujours la DERNIERE colonne : on l'ouvre en dernier
            if ($i -eq ($manque - 1) -and $perso) { $liste += $perso } else { $liste += $pro }
        }
        foreach ($u in $liste) {
            Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',
                ('start "" firefox -new-window "' + $u + '"') -WindowStyle Hidden
            $ouvertes++
            Start-Sleep -Milliseconds 2200
        }
        if ($ouvertes -gt 0) { Start-Sleep -Seconds 4 }
        $fen = @(ListerFenetres | Where-Object {
            $_.processus -eq 'firefox' -and ($_.titre -match 'Hermes') } | Sort-Object hwnd)
    }
    if ($fen.Count -eq 0) { return @{ ok = $false; out = 'aucune fenetre Hermes' } }
    # Repartition par ECRAN REEL : 2/2/1 sur trois ecrans, 3/2 sur deux, 5 colonnes sinon.
    # La derniere fenetre (la perso) tombe donc seule sur l'ecran de droite s'il existe.
    $ecrans = @([System.Windows.Forms.Screen]::AllScreens | Sort-Object { $_.Bounds.X })
    $nb = $ecrans.Count
    $quotas = @(5)
    if ($nb -ge 3) { $quotas = @(2, 2, 1) } elseif ($nb -eq 2) { $quotas = @(3, 2) }
    $places = @()
    for ($e = 0; $e -lt $quotas.Count -and $e -lt $ecrans.Count; $e++) {
        $b = $ecrans[$e].Bounds
        $k = [int]$quotas[$e]
        $w = [int]($b.Width / $k)
        for ($j = 0; $j -lt $k; $j++) {
            $places += ,@(($b.X + $j * $w), $b.Y, $w, ($b.Height - 48))
        }
    }
    $n = 0
    foreach ($f in $fen) {
        if ($n -ge $places.Count) { break }
        $pl = $places[$n]
        [Nat.Fen]::Restaurer($f.hwnd) | Out-Null
        [Nat.Fen]::Placer($f.hwnd, [int]$pl[0], [int]$pl[1], [int]$pl[2], [int]$pl[3]) | Out-Null
        $n++
    }
    PremierOngletEtBas $fen
    $out = ('{0} fenetres Hermes placees' -f $n)
    if ($ouvertes -gt 0) { $out = $out + ' (' + $ouvertes + ' ouvertes)' }
    Note ('hermes: ' + $out)
    return @{ ok = $true; out = $out }
}

# ---- Mode Matrix : un voile de code vert sur TOUS les ecrans, qui disparait au
# moindre mouvement de souris (ou avec Echap). Pour masquer ce qui est affiche
# quand on s'eloigne du poste.
function LancerMatrix {
    # Ecran de veille = la VIDEO de pluie de code, jouee en boucle par mpv sur
    # tous les ecrans. Plus aucun .scr : l'ancien binaire violet est supprime,
    # c'est lui qui reapparaissait quoi qu'on fasse.
    try {
        $dir = Join-Path $env:LOCALAPPDATA "HermesMatrix"
        $mpv = Join-Path $dir "mpv\mpv.exe"
        $video = Join-Path $dir "pluie.mp4"

        Get-Process -Name "matrix", "mpv" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        $vieux = Join-Path $dir "matrix.scr"
        if (Test-Path $vieux) { Remove-Item $vieux -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Milliseconds 300

        if ((-not (Test-Path $mpv)) -or (-not (Test-Path $video))) {
            return @{ ok = $false; out = 'pluie non installee : colle install-pluie.ps1 une fois' }
        }

        Add-Type -AssemblyName System.Windows.Forms
        $ecrans = [System.Windows.Forms.Screen]::AllScreens
        ChargerFen
        for ($i = 0; $i -lt $ecrans.Length; $i++) {
            $proc = Start-Process -FilePath $mpv -ArgumentList @(
                "--loop", "--fullscreen", "--ontop", "--no-osc", "--border=no", "--panscan=1.0",
                "--really-quiet", "--no-terminal", "--fs-screen=$i", "`"$video`""
            ) -WorkingDirectory (Split-Path $mpv) -PassThru
            # mpv s'ouvre souvent DERRIERE les fenetres deja la : on le met devant
            # nous-memes, sinon on voit la video dans la barre des taches seulement.
            Start-Sleep -Milliseconds 900
            try {
                $proc.Refresh()
                if ($proc.MainWindowHandle -ne [IntPtr]::Zero) {
                    [Nat.Fen]::Forcer([int64]$proc.MainWindowHandle)
                }
            } catch { }
        }

        $vivants = @(Get-Process -Name "mpv" -ErrorAction SilentlyContinue)
        if ($vivants.Count -eq 0) {
            return @{ ok = $false; out = 'le lecteur n a pas demarre' }
        }

        # Surveillance dans un processus separe : au moindre mouvement de souris,
        # on ferme tout. Lancee separement pour ne pas bloquer l'agent.
        $surveille = Join-Path $dir "surveille.ps1"
        $code = @'
Add-Type -AssemblyName System.Windows.Forms
$p0 = [System.Windows.Forms.Cursor]::Position
while ($true) {
    Start-Sleep -Milliseconds 150
    $p = [System.Windows.Forms.Cursor]::Position
    if ([math]::Abs($p.X - $p0.X) -gt 10 -or [math]::Abs($p.Y - $p0.Y) -gt 10) { break }
    if (-not (Get-Process -Name "mpv" -ErrorAction SilentlyContinue)) { break }
}
Get-Process -Name "mpv" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
'@
        Set-Content -Path $surveille -Value $code -Encoding ASCII
        Start-Process -FilePath "powershell.exe" -WindowStyle Hidden -ArgumentList @(
            "-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", "`"$surveille`""
        )

        return @{ ok = $true; out = ("pluie: video en boucle sur " + $ecrans.Length + " ecran(s)") }
    } catch {
        return @{ ok = $false; out = ('matrix: ' + $_.Exception.Message) }
    }
}

# Etat audio reel (CoreAudio). Le muet n'est plus devine : il est mesure.
try {
    if (-not ('AudioPC' -as [type])) {
        Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr p);
    int UnregisterControlChangeNotify(IntPtr p);
    int GetChannelCount(out uint c);
    int SetMasterVolumeLevel(float f, Guid g);
    int SetMasterVolumeLevelScalar(float f, Guid g);
    int GetMasterVolumeLevel(out float f);
    int GetMasterVolumeLevelScalar(out float f);
    int SetChannelVolumeLevel(uint i, float f, Guid g);
    int SetChannelVolumeLevelScalar(uint i, float f, Guid g);
    int GetChannelVolumeLevel(uint i, out float f);
    int GetChannelVolumeLevelScalar(uint i, out float f);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, Guid g);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f1(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMEnumComObject { }
public static class AudioPC {
    static IAudioEndpointVolume Vol() {
        var e = (IMMDeviceEnumerator)(new MMEnumComObject());
        IMMDevice d;
        e.GetDefaultAudioEndpoint(0, 1, out d);
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        d.Activate(ref iid, 23, IntPtr.Zero, out o);
        return (IAudioEndpointVolume)o;
    }
    public static bool Muet() { bool m; Vol().GetMute(out m); return m; }
    public static int Volume() { float v; Vol().GetMasterVolumeLevelScalar(out v); return (int)Math.Round(v * 100); }
}
'@
    }
} catch { }

function PublierEtat {
    $muet = $script:Muet
    $vol = $null
    try { $muet = [AudioPC]::Muet(); $vol = [AudioPC]::Volume() } catch { }
    $corps = '{"muet":' + $(if ($muet) { 'true' } else { 'false' }) +
             ',"ecran":' + $(if ($script:EcranAllume) { 'true' } else { 'false' }) +
             ',"volume":' + $(if ($null -ne $vol) { $vol } else { 'null' }) +
             ',"ts":' + [int][datetimeoffset]::UtcNow.ToUnixTimeSeconds() + '}'
    $octets = [System.Text.Encoding]::UTF8.GetBytes($corps)
    try {
        Invoke-RestMethod -Method Post -Uri $UriEtat -ContentType 'application/json; charset=utf-8' -Body $octets -TimeoutSec 10 -ErrorAction Stop | Out-Null
    } catch { }
}

function Executer($nom, $arg) {
    switch ($nom) {
        'reseau' {
            $c = Get-NetAdapter -Physical -ErrorAction SilentlyContinue |
                 Where-Object { $_.Status -eq 'Up' } | Select-Object -First 1
            if (-not $c) { return @{ ok = $false; out = 'aucune carte active' } }
            $mac = $c.MacAddress
            $ip  = (Get-NetIPAddress -InterfaceIndex $c.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                    Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress
            $gw  = (Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
                    Select-Object -First 1).NextHop
            $pm  = $null
            try { $pm = (Get-NetAdapterPowerManagement -Name $c.Name -ErrorAction Stop).WakeOnMagicPacket } catch { $pm = 'inconnu' }
            $wake = (powercfg /devicequery wake_armed) -join ','
            return @{ ok = $true; out = ('carte={0};mac={1};ip={2};gw={3};wol={4};armed={5}' -f $c.Name, $mac, $ip, $gw, $pm, $wake) }
        }
        'hermesfenetres' { return OuvrirHermes }
        'travail'   { return OuvrirHermes }
        'matrix'    { return LancerMatrix }
        'pluie'     { return LancerMatrix }
        'nettoie' {
            $tues = @()
            Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
                Where-Object {
                    $_.ProcessId -ne $PID -and $_.CommandLine -and
                    ($_.CommandLine -match '(?i)\.ps1') -and
                    ($_.CommandLine -notmatch '(?i)install|ia\.ps1')
                } |
                ForEach-Object {
                    try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $tues += $_.ProcessId } catch { }
                }
            return @{ ok = $true; out = ('agents arretes: ' + ($tues -join ',') + '; il reste pid ' + $PID) }
        }
        'agentversion' { return @{ ok = $true; out = ('agent=' + $VersionAgent + '; pid=' + $PID + '; sha256=' + $EmpreinteAgent + '; path=' + $CheminAgent) } }
        'fenetres'  {
            $f = Join-Path $Dossier 'disposition-fenetres.ps1'
            if (-not (Test-Path $f)) { return @{ ok = $false; out = 'script disposition-fenetres.ps1 absent sur le PC' } }
            & $f
            return @{ ok = $true; out = 'fenetres en place' }
        }
        'veilleepc' { ChargerFen; [Nat.Fen]::Ecran(2); $script:EcranAllume = $false; PublierEtat; return @{ ok = $true; out = 'ecran eteint' } }
        'reveilpc'  { ChargerFen; [Nat.Fen]::Ecran(-1); $script:EcranAllume = $true; PublierEtat; return @{ ok = $true; out = 'ecran rallume' } }
        'ouvrir'    {
            # Ouvre une session Hermes dans une NOUVELLE fenetre : les autres restent
            # exactement ou elles sont. Sert au clic sur une session endormie.
            $u = [string]$arg
            if ($u -notmatch '^https://') { return @{ ok = $false; out = 'url invalide' } }
            $ff = @('C:\Program Files\Mozilla Firefox\firefox.exe',
                    'C:\Program Files (x86)\Mozilla Firefox\firefox.exe') |
                  Where-Object { Test-Path $_ } | Select-Object -First 1
            if ($ff) { Start-Process -FilePath $ff -ArgumentList '-new-window', $u }
            else { Start-Process $u }
            return @{ ok = $true; out = 'ouverte' }
        }
        'activer'   {
            $cible = [string]$arg
            if ([string]::IsNullOrWhiteSpace($cible)) { return @{ ok = $false; out = 'titre manquant' } }
            ChargerFen
            $tout = ListerFenetres
            $cand = @($tout | Where-Object { $_.titre -like ('*' + $cible + '*') })
            if ($cand.Count -eq 0) {
                # la session est peut-etre dans un onglet d'une fenetre au titre different
                $hOnglet = SelectionnerOnglet $cible
                if ($null -eq $hOnglet) { return @{ ok = $false; out = ('introuvable: ' + $cible) } }
                $cand = @($tout | Where-Object { [int64]$_.hwnd -eq [int64]$hOnglet })
                if ($cand.Count -eq 0) { return @{ ok = $false; out = 'onglet trouve, fenetre perdue' } }
            }
            # le titre le plus proche du libelle demande
            $f = $cand | Sort-Object { [math]::Abs($_.titre.Length - $cible.Length) } | Select-Object -First 1
            [Nat.Fen]::Montrer([int64]$f.hwnd)
            Start-Sleep -Milliseconds 120
            [Nat.Fen]::Premier([int64]$f.hwnd) | Out-Null
            Start-Sleep -Milliseconds 420
            # 1) La conversation d'abord : la molette au centre de la fenetre amene le
            #    dernier message a l'ecran. Sans ca on arrive au milieu du fil.
            $mx = [int]$f.x + [int]($f.w / 2)
            $my = [int]$f.y + [int]($f.h * 0.45)
            [Nat.Fen]::Molette($mx, $my, 14)
            Start-Sleep -Milliseconds 180
            # 2) Puis la zone de saisie. 94 % de la hauteur, et pas 88 % : a 88 % le clic
            #    tombait juste au-dessus de la textbox, d'ou le focus perdu et le curseur
            #    qui n'apparaissait pas dans le champ.
            $cy = [int]$f.y + [int]($f.h * 0.94)
            [Nat.Fen]::Clic($mx, $cy)
            return @{ ok = $true; out = ('active: ' + [string]$f.titre).Substring(0, [math]::Min(48, ('active: ' + [string]$f.titre).Length)) }
        }
        'verrou'    { Start-Process -FilePath 'rundll32.exe' -ArgumentList 'user32.dll,LockWorkStation'; return @{ ok = $true; out = 'session verrouillee' } }
        'youtube'   {
            Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',
                'start "" firefox -new-window "https://www.youtube.com/feed/subscriptions"' -WindowStyle Hidden
            return @{ ok = $true; out = 'abonnements YouTube ouverts' }
        }
        'musique'   { Touche 0xB3; return @{ ok = $true; out = 'lecture/pause' } }
        'suivant'   { Touche 0xB0; return @{ ok = $true; out = 'morceau suivant' } }
        'precedent' { Touche 0xB1; return @{ ok = $true; out = 'morceau precedent' } }
        # Volume : Windows affiche son OSD une a deux secondes. On capture tout de suite, ce qui
        # prouve l'effet (le niveau visible) au lieu de croire que la touche est partie.
        'volplus'   { 1..2 | ForEach-Object { Touche 0xAF }; return @{ ok = $true; out = 'volume augmente' } }
        'volmoins'  { 1..2 | ForEach-Object { Touche 0xAE }; return @{ ok = $true; out = 'volume baisse' } }
        'muetpc'    {
            Touche 0xAD
            $script:Muet = -not $script:Muet
            PublierEtat
            if ($script:Muet) { return @{ ok = $true; out = 'son coupe' } }
            return @{ ok = $true; out = 'son remis' }
        }
        'etatpc'    { PublierEtat; return @{ ok = $true; out = 'etat publie' } }
        'bureau'    {
            (New-Object -ComObject Shell.Application).ToggleDesktop()
            return @{ ok = $true; out = 'bureau affiche' }
        }
        # ---- scenes : sauver la disposition, la rappeler, lister les fenetres
        'listefenetres' {
            $fen = @(ListerFenetres)
            $corps = @{ fenetres = $fen; ts = [int][datetimeoffset]::UtcNow.ToUnixTimeSeconds() } |
                     ConvertTo-Json -Depth 5 -Compress
            $octets = [System.Text.Encoding]::UTF8.GetBytes($corps)
            Invoke-RestMethod -Method Post -Uri $UriFenetres -ContentType 'application/json; charset=utf-8' -Body $octets -TimeoutSec 20 -ErrorAction Stop | Out-Null
            return @{ ok = $true; out = ([string]$fen.Count + ' fenetres listees') }
        }
        'capturescene'  { return (CapturerScene ([string]$arg)) }
        'restaurescene' { return (RestaurerScene ([string]$arg)) }
        'psmatrix' {
            # Combien d'instances de l'ecran de veille tournent ? Deux instances
            # empilees expliquent un ecran qui garde l'ancien rendu et une animation
            # qui se traine.
            $p = @(Get-Process -Name matrix -ErrorAction SilentlyContinue)
            if ($p.Count -eq 0) { return @{ ok = $true; out = 'aucune instance matrix' } }
            $l = $p | ForEach-Object { ('pid={0} ram={1}Mo cpu={2:0.0}s' -f $_.Id, [int]($_.WorkingSet64 / 1MB), $_.TotalProcessorTime.TotalSeconds) }
            return @{ ok = $true; out = ([string]$p.Count + ' instance(s): ' + ($l -join ' | ')) }
        }
        'diagmatrix' {
            # Mesure le rendu a la resolution reelle de chaque ecran, sur place :
            # c'est la seule facon de savoir pourquoi c'est lent sur cette machine.
            $d = Join-Path $env:LOCALAPPDATA 'HermesMatrix'
            $exe = Join-Path $d 'matrix.scr'
            if (-not (Test-Path $exe)) { return @{ ok = $false; out = 'matrix.scr absent' } }
            $fic = Join-Path $d 'diag.txt'
            Remove-Item $fic -ErrorAction SilentlyContinue
            try { Start-Process -FilePath $exe -ArgumentList @('--diag', $fic) -Wait -ErrorAction Stop } catch { return @{ ok = $false; out = ('diag: ' + $_.Exception.Message) } }
            if (-not (Test-Path $fic)) { return @{ ok = $false; out = 'diag: fichier non ecrit' } }
            return @{ ok = $true; out = ((Get-Content $fic -Raw) -replace "`r?`n", ' ; ') }
        }
        'capturepc' {
            try {
                $ms = EnvoyerCapture
                return @{ ok = $true; out = ('capture affichee ' + $ms + ' ms') }
            } catch { return @{ ok = $false; out = ('capture: ' + $_.Exception.Message) } }
        }
        default { return @{ ok = $false; out = ('action inconnue: ' + $nom) } }
    }
}

Note ('agent pret - cible ' + $UriCmd)
try {
    $probeFile = Join-Path $Dossier 'install-probe.txt'
    if (Test-Path -LiteralPath $probeFile) {
        $probe = (Get-Content -LiteralPath $probeFile -Raw).Trim()
        if ($probe -match '^install-[a-f0-9]{32}$') {
            $hello = ConvertTo-Json @{ id = $probe; ok = $true; out = 'agent pret'; version = $VersionAgent; pid = $PID; sha256 = $EmpreinteAgent; path = $CheminAgent } -Compress
            Invoke-RestMethod -Method Post -Uri $UriAck -ContentType 'application/json' -Body ([System.Text.Encoding]::UTF8.GetBytes($hello)) -TimeoutSec 10 -ErrorAction Stop | Out-Null
            Remove-Item -LiteralPath $probeFile -Force
        }
    }
} catch { Note ('preuve de demarrage impossible: ' + $_.Exception.Message) }
try { ChargerFen } catch { Note ('API fenetres indisponible: ' + $_.Exception.Message) }
$dernier = ''
$miroirAvant = $false
$srcAvant = ''
$script:CibleHwnd = [IntPtr]::Zero
$script:HwndDemande = 0
# Etat affiche sur l'Echo : muet et ecran. On le tient ici (le PC ne sait pas relire
# le muet sans API COM fragile) et on le publie dans kv/pcsys.json a chaque changement.
$script:Muet = $false
$script:EcranAllume = $true


# Au demarrage du PC : on remet la disposition Travail une seule fois par boot.
# L'agent est relance par la tache planifiee, d'ou la marque du dernier boot traite.
try {
    $boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
    $upt = ((Get-Date) - $boot).TotalSeconds
    if ($upt -lt 900) {
        $marque = Join-Path $Dossier 'boot-scene.txt'
        $deja = ''
        if (Test-Path $marque) { $deja = (Get-Content $marque -Raw).Trim() }
        $idBoot = $boot.ToString('o')
        if ($deja -ne $idBoot) {
            Set-Content -Path $marque -Value $idBoot -Encoding ASCII
            Note 'demarrage PC : attente de 25 s avant la scene Travail'
            Start-Sleep -Seconds 25
            try {
                $r = OuvrirHermes
                Note ('demarrage PC : ' + [string]$r.out)
            } catch { Note ('demarrage PC: scene KO ' + $_.Exception.Message) }
        }
    }
} catch { Note ('demarrage PC: KO ' + $_.Exception.Message) }

while ($true) {
    $miroir = $false
    try {
        $brut = Invoke-RestMethod -Method Get -Uri $UriCmd -TimeoutSec 10 -ErrorAction Stop
        $id = [string]$brut.id
        if (-not [string]::IsNullOrWhiteSpace($id) -and $id -ne $dernier) {
            # un ordre plus vieux que 30 s est perime (le deck l'a deja declare sans reponse)
            $age = 999
            if ($null -ne $brut.ts) { $age = [int]([datetimeoffset]::UtcNow.ToUnixTimeSeconds() - [int64]$brut.ts) }
            if ($age -ge 0 -and $age -lt 30) {
                $nomAction = [string]$brut.cmd
                Note ('ordre recu: ' + $nomAction + ' (' + $id + ', ' + $age + ' s)')
                $res = Executer $nomAction ([string]$brut.arg)
                $corps = '{0}' -f (ConvertTo-Json @{ id = $id; ok = [bool]$res.ok; out = [string]$res.out; version = $VersionAgent; pid = $PID; sha256 = $EmpreinteAgent; path = $CheminAgent } -Compress)
                try {
                    Invoke-RestMethod -Method Post -Uri $UriAck -ContentType 'application/json' -Body $corps -TimeoutSec 10 -ErrorAction Stop | Out-Null
                } catch {
                    Note ('ack impossible: ' + $_.Exception.Message)
                }
            } else {
                Note ('ordre perime ignore: ' + [string]$brut.cmd + ' (' + $age + ' s)')
            }
            $dernier = $id
        }
        $miroir = [bool]$brut.miroir
        # fenetre designee depuis l'Echo (l'app envoie son handle) : on la prend pour cible
        $h = [int64]($brut.hwnd)
        if ($h -gt 0 -and $h -ne $script:HwndDemande) {
            $script:HwndDemande = $h
            $script:CibleHwnd = [IntPtr]$h
        }
    } catch {
        # reseau coupe ou PC en veille : on reessaie sans rien dire de plus
    }
    if ($miroir) {
        # mode second ecran : une capture par tour de la source choisie (tout/0/1/2/fenetre)
        $src = [string]$brut.src
        if ([string]::IsNullOrWhiteSpace($src)) { $src = 'tout' }
        if ($src -ne $srcAvant) {
            # changement de source : on oublie la fenetre, sauf si elle vient d'etre designee
            if ($src -ne 'fenetre') { $script:HwndDemande = 0 }
            $script:CibleHwnd = [IntPtr]::Zero
            $srcAvant = $src
        }
        if (-not $miroirAvant) { Note ('miroir actif - source ' + $src) }
        try { EnvoyerCapture $src | Out-Null } catch { }
    } elseif ($miroirAvant) {
        Note 'miroir arrete'
    }
    $miroirAvant = $miroir
    if ($miroir) { Start-Sleep -Milliseconds 300 } else { Start-Sleep -Seconds $Intervalle }
}
