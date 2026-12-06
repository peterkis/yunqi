$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'notch-care-geometry.ps1')
$inputJson=& node.exe (Join-Path $PSScriptRoot 'notch-care-test-shape.cjs')
if($LASTEXITCODE){throw 'Cannot read the production contour'}
$inputData=$inputJson | ConvertFrom-Json
$shape=$inputData.shape
$coordinates=[double[]]@($shape.points | ForEach-Object { $_[0]; $_[1] })
$inputData.sources | ConvertTo-Json
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NotchCareMutation {
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr dest,IntPtr first,IntPtr second,int mode);
 [DllImport("gdi32.dll")] static extern int OffsetRgn(IntPtr region,int x,int y);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr region);
 public static void Pixel(IntPtr region,int x,int y,bool add) {
   IntPtr pixel=CreateRectRgn(x,y,x+1,y+1);
   if(pixel==IntPtr.Zero)throw new Exception("Cannot allocate mutation pixel");
   try { if(CombineRgn(region,region,pixel,add?2:4)==0)throw new Exception("Cannot mutate pixel"); }
   finally { DeleteObject(pixel); }
 }
 public static void Shift(IntPtr region) {
   if(OffsetRgn(region,1,0)==0)throw new Exception("Cannot shift mutation region");
 }
}
'@
$passed=0
function Check([bool]$condition,[string]$message){
 if(!$condition){throw $message}
 $script:passed++
 Write-Output "PASS $message"
}
$initial=[pscustomobject]@{T=0;H=38}
$stableSample=@{milliseconds=8;left=107;right=309;width=202;top=0;height=38}
Assert-NotchCareSample ([pscustomobject]$stableSample) $initial 416
Check $true 'a repeated width with stable geometry remains valid'
foreach($mutation in @(@{height=42},@{top=4},@{left=112;right=314})){
 $sample=$stableSample.Clone()
 foreach($key in $mutation.Keys){$sample[$key]=$mutation[$key]}
 $failure=$null
 try{Assert-NotchCareSample ([pscustomobject]$sample) $initial 416}catch{$failure=$_.Exception.Message}
 Check ($failure -like 'A care frame changed height, top or center*') ('a same-width anomaly is rejected: '+($mutation.Keys -join ', '))
}
Write-Output "$passed native sampling assertions passed."
$passed=0
foreach($terminalAt in @(2000,369999)){
 Check ((Get-NotchCareGeometryTimeout $terminalAt $terminalAt) -eq 15000) 'early and last-moment terminal evidence each start a fresh geometry budget'
 Check ((Get-NotchCareGeometryTimeout $terminalAt ($terminalAt+1000) 2500) -eq 2500) 'the individual snapshot retains its shorter deadline'
 Check ((Get-NotchCareGeometryTimeout $terminalAt ($terminalAt+14999) 5000) -eq 1) 'child processes cannot outlive the remaining geometry budget'
 $expired=$false
 try{$null=Get-NotchCareGeometryTimeout $terminalAt ($terminalAt+15000)}catch{$expired=$_.Exception.Message -eq 'The care geometry verification deadline elapsed'}
 Check $expired 'a stalled verification still expires at its own deadline'
}
Write-Output "$passed geometry budget assertions passed."
$passed=0
$terminalJson=@{processId=42; enabledHour='2026-12-04T09'; claimed=$true;
 frame=@{epoch=8; sequence=3; commit=$true; settledCompact=$false; shape=$shape}} | ConvertTo-Json -Depth 10
Check (Test-NotchCareTerminal ($terminalJson | ConvertFrom-Json) 42 7) 'complete fresh native terminal evidence is accepted'
$invalid=[ordered]@{
 'false terminal signal'={param($v) $false}
 'null terminal signal'={param($v) $null}
 'true terminal signal'={param($v) $true}
 'scalar terminal signal'={param($v) 'ready'}
 'another process'={param($v) $v.processId=99; $v}
 'string process id'={param($v) $v.processId='42'; $v}
 'dismissed native claim'={param($v) $v.claimed=$false; $v}
 'string native claim'={param($v) $v.claimed='true'; $v}
 'unknown scheduler boundary'={param($v) $v.enabledHour=$null; $v}
 'invalid scheduler boundary'={param($v) $v.enabledHour='2026-13-04T09'; $v}
 'missing frame'={param($v) $v.frame=$null; $v}
 'old epoch'={param($v) $v.frame.epoch=7; $v}
 'fractional epoch'={param($v) $v.frame.epoch=8.5; $v}
 'unacknowledged sequence'={param($v) $v.frame.sequence=0; $v}
 'string sequence'={param($v) $v.frame.sequence='3'; $v}
 'prepare frame'={param($v) $v.frame.commit=$false; $v}
 'string commit'={param($v) $v.frame.commit='true'; $v}
 'compact frame'={param($v) $v.frame.settledCompact=$true; $v}
 'missing compact state'={param($v) $v.frame.settledCompact=$null; $v}
 'wrong care dimensions'={param($v) $v.frame.shape.width=370; $v}
 'string care dimensions'={param($v) $v.frame.shape.width='372'; $v}
 'missing coordinates'={param($v) $v.frame.shape.points=$null; $v}
 'too few polygon points'={param($v) $v.frame.shape.points=@(@(0,0),@(1,0)); $v}
 'invalid coordinate pair'={param($v) $v.frame.shape.points[0]=@(0); $v}
 'string coordinate'={param($v) $v.frame.shape.points[0][0]='0'; $v}
 'non-finite coordinate'={param($v) $v.frame.shape.points[0][0]=[double]::NaN; $v}
 'infinite coordinate'={param($v) $v.frame.shape.points[0][0]=[double]::PositiveInfinity; $v}
 'out-of-bounds coordinate'={param($v) $v.frame.shape.points[0][0]=383; $v}
}
foreach($case in $invalid.GetEnumerator()) {
 $candidate=& $case.Value ($terminalJson | ConvertFrom-Json)
 Check (!(Test-NotchCareTerminal $candidate 42 7)) ("invalid terminal evidence is rejected: "+$case.Key)
}
Write-Output "$passed native terminal-schema assertions passed."
$passed=0
# Independently measured from the original contour using GetRgnBox and full
# PtInRegion scans: the geometric 386-DIP top edge is not the raster width.
foreach($case in @(@(96,386,38),@(120,482,47),@(144,576,56),@(168,674,65),@(192,770,74))){
 $dpi=$case[0]
 $width=[int][Math]::Floor((416*$dpi+48)/96)
 $height=[int][Math]::Floor((184*$dpi+48)/96)
 $region=[NotchCareRaster]::Expected($coordinates,$shape.width,$width,$height,$dpi)
 try {
   $bounds=[NotchCareRaster]::ReadBounds($region)
   Check ($bounds.Width -eq $case[1] -and $bounds.Height -eq $case[2]) "known native raster extent at DPI $dpi is $($case[1]) x $($case[2])"
   Check ([NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "the complete terminal region matches at DPI $dpi"
   $x=[int]($width/2); $y=[int][Math]::Round(18*$dpi/96)
   [NotchCareMutation]::Pixel($region,$x,$y,$false)
   $hole=[NotchCareRaster]::ReadBounds($region)
   Check ($hole.L -eq $bounds.L -and $hole.T -eq $bounds.T -and $hole.R -eq $bounds.R -and $hole.B -eq $bounds.B) "a missing interior pixel preserves the bounding box at DPI $dpi"
   Check (![NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "the same bounding box cannot hide a missing pixel at DPI $dpi"
   [NotchCareMutation]::Pixel($region,$x,$y,$true)
   Check ([NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "restoring the removed pixel restores the exact region at DPI $dpi"
   [NotchCareMutation]::Pixel($region,0,0,$true)
   Check (![NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "an extra outside pixel fails at DPI $dpi"
   [NotchCareMutation]::Pixel($region,0,0,$false)
   [NotchCareMutation]::Shift($region)
   Check (![NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "a one-pixel offset fails at DPI $dpi"
 } finally { [NotchCareRaster]::Release($region) }
}
Write-Output "$passed native raster assertions passed."
# Only read our own hidden HWND and its regions. No input or desktop interaction is needed.
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$sources=foreach($file in 'isolated-test-input.cs','window-geometry-probe.cs','window-click-receipt.cs','window-backdrop-click.cs'){
 Join-Path $PSScriptRoot $file
}
Add-Type -Path $sources -ReferencedAssemblies System.Windows.Forms,System.Drawing
$passed=0
$form=New-Object Windows.Forms.Form
$empty=New-Object Drawing.Region
$empty.MakeEmpty()
$rect=[Drawing.Rectangle]::new(4,6,120,30)
$simple=[Drawing.Region]::new($rect)
$complex=$simple.Clone()
$complex.Exclude([Drawing.Rectangle]::new(7,9,10,10))
function CheckInvalidRegion([IntPtr]$handle,[string]$label){
 $failure=$null
 $before=[DateTimeOffset]::UtcNow
 try{$null=[Probe]::ReadTimedRegion($handle)}catch{$failure=$_.Exception.GetBaseException()}
 $failedAt=if($failure){$failure.Data['NotchCareFailedAt']}
 Check ($failure.Message -match 'GetWindowRgn returned [01]|GetRgnBox returned' -and $failedAt -is [DateTimeOffset] -and
  $failedAt -ge $before -and $failedAt -le [DateTimeOffset]::UtcNow) "$label reports its GDI error and failure time without a frame"
}
try{
 $hwnd=$form.Handle
 CheckInvalidRegion ([IntPtr]::Zero) 'an invalid HWND'
 CheckInvalidRegion $hwnd 'a window without an assigned region'
 $form.Region=$empty
 CheckInvalidRegion $hwnd 'an explicitly empty region'
 foreach($shape in $simple,$complex){
  $form.Region=$shape
  $before=[DateTimeOffset]::UtcNow
  $frame=[Probe]::ReadTimedRegion($hwnd)
  Check ($frame.Region.W -eq 120 -and $frame.Region.H -eq 30 -and $frame.SampledAt -ge $before -and
   $frame.SampledAt -le [DateTimeOffset]::UtcNow) 'a nonempty native region yields its bounds and completion time'
 }
}finally{$form.Dispose();$empty.Dispose();$simple.Dispose();$complex.Dispose()}
CheckInvalidRegion $hwnd 'a destroyed test HWND'
Write-Output "$passed native region-read assertions passed."
& (Join-Path $PSScriptRoot 'window-backdrop-click.tests.ps1')
& powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'notch-care-frame-cleanup.tests.ps1')
if($LASTEXITCODE){throw 'Native first-frame cleanup regressions failed'}
& powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'notch-care-phase.tests.ps1')
if($LASTEXITCODE){throw 'NotchCare phase finalization regressions failed'}
& powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'window-verification-lease.tests.ps1')
if($LASTEXITCODE){throw 'Per-host window verification lifecycle regressions failed'}
& powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'window-verification-entries.tests.ps1')
if($LASTEXITCODE){throw 'Installed and native verification admission regressions failed'}
& node.exe --test (Join-Path $PSScriptRoot 'verify-window-geometry.test.cjs') (Join-Path $PSScriptRoot 'verify-window-observers.test.cjs') (Join-Path $PSScriptRoot 'window-verification-lease.test.cjs')
if($LASTEXITCODE){throw 'Native terminal-evidence protocol tests failed'}
