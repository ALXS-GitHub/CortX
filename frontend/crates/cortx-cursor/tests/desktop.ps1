# Runs the companion on this computer's desktop: moves the pointer, clicks,
# takes pictures, checks that clicks go through it, and that it leaves when told.
param([string]$Exe, [string]$Pictures)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class U {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int x, y; }
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][U]::SetProcessDPIAware()
$folder = Join-Path $env:TEMP "cursor-$(Get-Random)"
New-Item -ItemType Directory $folder, $Pictures -Force | Out-Null
$copy = Join-Path $folder 'cortx-cursor.exe'
Copy-Item $Exe $copy
function Settings($c) { $c.app = $copy; $c | ConvertTo-Json | Set-Content (Join-Path $folder 'companion.json') -Encoding utf8 }
function Shot($name) {
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($i)
  $g.CopyFromScreen($b.X, $b.Y, 0, 0, $i.Size)
  $script:last = $i
  $i.Save((Join-Path (Resolve-Path $Pictures) "$name.png"))
}
Shot 'desktop-before'
# A plain background, for the pictures to say something.
$back = Start-Process powershell -PassThru -ArgumentList '-NoProfile', '-Command', @'
Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form; $f.BackColor = 'DarkCyan'; $f.Text = 'back'; $f.StartPosition = 'Manual'; $f.SetBounds(20, 20, 960, 680); [void]$f.ShowDialog()
'@
Start-Sleep 4
Settings @{ enabled = $true; bunny = $true; ribbon = $true; sparks = $true; waves = $true; elastic = $true; pauseFullscreen = $false }
$p = Start-Process $copy -PassThru -RedirectStandardError (Join-Path $folder 'err.txt')
Start-Sleep 6
if ($p.HasExited) { throw "It left by itself: $($p.ExitCode)" }
$w = [U]::FindWindow('CortXCursorCompanion', [NullString]::Value)
"window $w, visible $([U]::IsWindowVisible($w))"
for ($t = 0; $t -lt 90; $t++) { [void][U]::SetCursorPos(500 + 260 * [Math]::Cos($t / 9), 400 + 200 * [Math]::Sin($t / 9)); Start-Sleep -Milliseconds 15 }
Shot 'moving'
"said: $(Get-Content (Join-Path $folder 'err.txt'))"
[U]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
[U]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [U]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 180
Shot 'clicked'
Start-Sleep 2
Shot 'sitting'
# Is the rabbit really there? Its fur, near where it sits.
$fur = 0
for ($y = 0; $y -lt $last.Height; $y += 3) { for ($x = 0; $x -lt $last.Width; $x += 3) { $c = $last.GetPixel($x, $y); if ($c.R -gt 235 -and $c.G -gt 205 -and $c.B -gt 170 -and $c.B -lt 235) { $fur++ } } }
"fur seen: $fur points"
$q = New-Object U+P; $q.x = 500; $q.y = 400
$under = [U]::WindowFromPoint($q); $n = New-Object System.Text.StringBuilder 200; [void][U]::GetClassName($under, $n, 200)
"under the pointer: $n"
if ($under -eq $w) { throw 'Clicks stop on the companion' }
$p.Refresh(); $c0 = $p.TotalProcessorTime.TotalSeconds; Start-Sleep 12; $p.Refresh()
"asleep: {0:N1} s of processor in 12 s, {1:N0} MB" -f ($p.TotalProcessorTime.TotalSeconds - $c0), ($p.WorkingSet64 / 1MB)
Shot 'asleep'
Settings @{ enabled = $true; bunny = $false; waves = $true; pauseFullscreen = $false }
Start-Sleep 1; $p.Refresh(); $c0 = $p.TotalProcessorTime.TotalSeconds; Start-Sleep 5; $p.Refresh()
"effects only, at rest: {0:N2} s of processor in 5 s" -f ($p.TotalProcessorTime.TotalSeconds - $c0)
$second = Start-Process $copy -PassThru; Start-Sleep 2
if (!$second.HasExited) { throw 'Two of them' }
Settings @{ enabled = $false }
if (!$p.WaitForExit(4000)) { $p.Kill(); throw 'It did not leave' }
'left when told'
# No mouse here, so Windows shows no pointer: with Mouse Keys on, it does.
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class K {
  [StructLayout(LayoutKind.Sequential)] public struct MK { public uint size, flags, max, time, ctrl, r1, r2; }
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref MK c, uint d);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  public static bool On() { var m = new MK { size = 28, flags = 3, max = 40, time = 3000 }; return SystemParametersInfo(0x25, 28, ref m, 2); }
}
'@
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
"mouse keys: $([K]::On())"; for ($t = 0; $t -lt 20; $t++) { [K]::mouse_event(1, 3, 2, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 20 }
# The elastic pointer hides Windows' own: a crash must give it back.
$say = Join-Path $folder 'say.txt'
Start-Process $copy -Wait -NoNewWindow -ArgumentList '--hidetest' -RedirectStandardOutput $say; Get-Content $say | ForEach-Object { "hide: $_" }
if (!(Select-String -Quiet 'hidden true' $say)) { throw 'The pointer cannot be hidden' }
Start-Process $copy -Wait -NoNewWindow -ArgumentList '--pointer' -RedirectStandardOutput $say; Get-Content $say | ForEach-Object { "after a crash: $_" }
if (Select-String -Quiet 'Some\(false\)' $say) { throw 'The pointer did not come back' }
# The elastic one, on its way.
Settings @{ enabled = $true; bunny = $false; elastic = $true; pauseFullscreen = $false }
$env:CORTX_CURSOR_PRETEND = '1'
$p = Start-Process $copy -PassThru; Start-Sleep 5
for ($n = 0; $n -lt 3; $n++) {
  for ($t = 0; $t -lt 24; $t++) { [void][U]::SetCursorPos(150 + $t * 26, 250 + $n * 90); Start-Sleep -Milliseconds 12 }
  if ($n -eq 1) { Shot 'elastic' }
}
Settings @{ enabled = $false }
if (!$p.WaitForExit(4000)) { $p.Kill(); throw 'It did not leave' }
$back.Kill()
if ($fur -lt 40) { throw 'The rabbit is not on the desktop' }
