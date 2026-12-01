' Pluie de code - lance la video en boucle sur tous les ecrans.
' Double-clic pour demarrer, bouge la souris pour arreter.
' Aucun navigateur, aucune fenetre YouTube : un lecteur portable joue un
' fichier video local en boucle, plein ecran, sur chaque ecran.
Option Explicit

Dim sh, fso, dir, mpv, video, ps1, code, f

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

dir = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\HermesMatrix"
mpv = dir & "\mpv\mpv.exe"
video = dir & "\pluie.mp4"

If Not fso.FileExists(mpv) Then
    MsgBox "Le lecteur n'est pas installe." & vbCrLf & vbCrLf & mpv, 16, "Pluie de code"
    WScript.Quit 1
End If
If Not fso.FileExists(video) Then
    MsgBox "La video n'est pas installee." & vbCrLf & vbCrLf & video, 16, "Pluie de code"
    WScript.Quit 1
End If

' On ecrit le script de pilotage a cote, puis on le lance en cachette.
ps1 = dir & "\surveille.ps1"

code = "Add-Type -AssemblyName System.Windows.Forms" & vbCrLf
code = code & "Get-Process -Name mpv -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue" & vbCrLf
code = code & "Start-Sleep -Milliseconds 300" & vbCrLf
code = code & "$mpv = '" & mpv & "'" & vbCrLf
code = code & "$video = '" & video & "'" & vbCrLf
code = code & "$ecrans = [System.Windows.Forms.Screen]::AllScreens" & vbCrLf
code = code & "$feuille = New-Object -ComObject WScript.Shell" & vbCrLf
code = code & "for ($i = 0; $i -lt $ecrans.Length; $i++) {" & vbCrLf
code = code & "  $proc = Start-Process -FilePath $mpv -ArgumentList @('--loop','--fullscreen','--ontop','--no-osc','--border=no','--panscan=1.0','--really-quiet','--no-terminal','--fs-screen=' + $i, $video) -WorkingDirectory (Split-Path $mpv) -PassThru" & vbCrLf
code = code & "  Start-Sleep -Milliseconds 900" & vbCrLf
code = code & "  try { $feuille.AppActivate($proc.Id) | Out-Null } catch { }" & vbCrLf
code = code & "}" & vbCrLf
code = code & "Start-Sleep -Milliseconds 1500" & vbCrLf
code = code & "$p0 = [System.Windows.Forms.Cursor]::Position" & vbCrLf
code = code & "while ($true) {" & vbCrLf
code = code & "  Start-Sleep -Milliseconds 150" & vbCrLf
code = code & "  $p = [System.Windows.Forms.Cursor]::Position" & vbCrLf
code = code & "  if ([math]::Abs($p.X - $p0.X) -gt 10 -or [math]::Abs($p.Y - $p0.Y) -gt 10) { break }" & vbCrLf
code = code & "  if (-not (Get-Process -Name mpv -ErrorAction SilentlyContinue)) { break }" & vbCrLf
code = code & "}" & vbCrLf
code = code & "Get-Process -Name mpv -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue" & vbCrLf

Set f = fso.CreateTextFile(ps1, True, False)
f.Write code
f.Close

sh.Run "powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File """ & ps1 & """", 0, False
