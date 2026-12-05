param([string]$Case,[string]$Evidence)
$ErrorActionPreference='Stop'
if(!$Case){
 $root=Join-Path (Split-Path $PSScriptRoot -Parent) ('.artifacts/care-phase-'+[guid]::NewGuid().ToString('N'))
 $cases=@(
  'collapse-owner','collapse-foreign','after-owner','after-superseded',
  'late-pass','late-unwatch','late-restore','late-both','late-foreign','late-end'
 )
 foreach($caseName in $cases){
  $dir=(New-Item -ItemType Directory -Force -Path (Join-Path $root $caseName)).FullName
  $argsLine='-NoProfile -File "{0}" -Case {1} -Evidence "{2}"' -f $PSCommandPath,$caseName,$dir
  $child=Start-Process powershell.exe -ArgumentList $argsLine -WindowStyle Hidden -PassThru `
   -RedirectStandardError (Join-Path $dir 'child.err.log') -RedirectStandardOutput (Join-Path $dir 'child.log')
  try{
   $null=$child.Handle
   if(!$child.WaitForExit(20000)){$child.Kill();throw "Phase fixture timed out: $caseName"}
   $code=$child.ExitCode
  }finally{$child.Dispose()}
  $record=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $dir 'care-wall-clock-plan.json') | ConvertFrom-Json
  $trace=@(Get-Content -Encoding UTF8 -LiteralPath (Join-Path $dir 'operations.ndjson') | ForEach-Object {$_ | ConvertFrom-Json})
  $late=$caseName -like 'late-*'
  $after=$caseName -like 'after-*'
  $foreign=$caseName -match 'foreign|superseded'
  $cleanupFails=$caseName -in @('late-unwatch','late-both','late-end')
  $restoreFails=$caseName -in @('late-both','late-restore')
  $status=if($late){'NOT_RUN'}elseif($after){'RUN'}else{'FAIL'}
  $cleanup=if($cleanupFails){'FAIL'}else{'PASS'}
  $restore=if($foreign){'NOT_RUN'}elseif($restoreFails){'FAIL'}else{'PASS'}
  $expectedExit=[int](!$late -or $cleanupFails -or $restoreFails)
  $errorText=if($after){'post-sample settlement failed'}else{'collapse acknowledgement timed out'}
  $restoring=@($trace | Where-Object op -eq 'expand')
  $unwatch=@($trace | Where-Object op -eq 'care-unwatch')
  $operations=@($trace.op)
  if($record.slotId -cne '2026-12-06T13' -or $record.captureDeadlineMs -ne [DateTimeOffset]::Parse('2026-12-06T13:08:05+08:00').ToUnixTimeMilliseconds() -or
   $code -ne $expectedExit -or $record.status -cne $status -or $record.cleanupStatus -cne $cleanup -or $record.restoreStatus -cne $restore -or
   $operations[-1] -ne 'end-run' -or $restoring.Count -ne 1 -or $restoring[0].restore -cne 'PENDING' -or
   ($operations -contains 'restored') -ne (!$foreign -and !$restoreFails) -or
   ($after -and [DateTimeOffset]$record.firstSampleAt -ne [DateTimeOffset]::Parse('2026-12-06T13:01:56+08:00')) -or
   (!$after -and $null -ne $record.firstSampleAt) -or (!$late -and (!$record.verificationFailedAt -or $record.verificationError -notmatch $errorText)) -or
   ($late -and ($record.verificationError -or $record.reason -notmatch 'minutes 00 through 01' -or $record.timeoutMs -ne 0)) -or
   ($foreign -and $record.restoreError -notmatch 'PID 99|superseded') -or ($restoreFails -and $record.restoreError -notmatch 'restoration failed') -or
   ($cleanupFails -and $record.cleanupError -notmatch 'detach failed|finish failed')){
   throw "Incorrect process result for $caseName (exit $code). Evidence: $dir"
  }
  if($late -or $after){
   $beforeRestore=if($caseName -in @('late-unwatch','late-both')){'FAIL'}else{'PASS'}
   if($unwatch.Count -ne 1 -or $unwatch[0].sample -cne $status -or $unwatch[0].cleanup -cne 'PENDING' -or
    $unwatch[0].restore -cne 'PENDING' -or $restoring[0].cleanup -cne $beforeRestore -or
    [Array]::IndexOf($operations,'care-unwatch') -gt [Array]::IndexOf($operations,'expand') -or
    ($after -and $unwatch[0].error -notmatch $errorText)){throw "Incorrect cleanup order for $caseName. Evidence: $dir"}
  }
  Write-Output "PASS $caseName exit=$code sampling=$status cleanup=$cleanup restore=$restore"
 }
 return
}

# Use the production phase and sampler with an in-memory backdrop, owner and clock.
# This child has no native input entry points.
. (Join-Path $PSScriptRoot 'notch-care-wall-clock.ps1')
. (Join-Path $PSScriptRoot 'notch-care-frames.ps1')
. (Join-Path $PSScriptRoot 'notch-care-phase.ps1')
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
public class InputBackdrop {
 public string FormBorderStyle, StartPosition; public bool ShowInTaskbar; public Color BackColor; public Rectangle Bounds; public IntPtr Handle;
 public void Show(){} public void Close(){} public void Dispose(){}
}
public static class Probe {
 public static void PlaceBeneath(IntPtr backdrop,IntPtr target){} public static IntPtr Hit(int x,int y){return IntPtr.Zero;}
 public static IntPtr GetForegroundWindow(){return IntPtr.Zero;} public static Rectangle RegionBounds(IntPtr hwnd){return Rectangle.FromLTRB(107,0,309,38);}
}
'@
$out=$Evidence
$UseWallClock=$true; $careProcessId=42; $proc=@{Id=42}; $hwnd=[IntPtr]::Zero; $selectGeometryWindow={}
$windowWatchRun=@{id='this-run'}; $careWallClockRun=@{}; $carePlanPath=Join-Path $out 'care-wall-clock-plan.json'
$brightBg=[Drawing.Color]::White
$now=[DateTimeOffset]::Parse('2026-12-06T13:01:55+08:00')
$update=(Get-Command Update-NotchCareWallClockPreparation).ScriptBlock
function Update-NotchCareWallClockPreparation($Run,$ProcessId,$SnapshotPath,$ReadSnapshot,$OwnerError){
 & $update @PSBoundParameters -ReadTime {$now}
}
function ReadCareSnapshot($path){
 @{processId=42;clockSource='system';enabledHour='2026-12-06T12';currentSlot=@{id='2026-12-06T13';claimed=$false};claimed=$false;frame=@{epoch=1;commit=$true;settledCompact=$true}}
}
function Trace($op){
 $p=Get-Content -Raw -Encoding UTF8 -LiteralPath $carePlanPath | ConvertFrom-Json
 $entry=@{op=$op;sample=$p.status;cleanup=$p.cleanupStatus;restore=$p.restoreStatus;error=$p.verificationError}
 [IO.File]::AppendAllText((Join-Path $out 'operations.ndjson'),($entry|ConvertTo-Json -Compress)+[Environment]::NewLine)
}
function Bounds {@{L=0;T=0;R=416;B=184;W=416;H=184}}
function Px($n){$n}
function MovePointer {}
function RequirePassThrough {}
function RequireNotch {}
function Require($ok,$message){if(!$ok){throw $message}}
function Start-Process {throw 'Unexpected native watcher launch in an ineligible window'}
function Ui($op){InvokeCareUi $op}
function InvokeCareUi($op,$path,$limit){
 Trace $op
 if($op -eq 'collapse'){Trace 'collapsed';if($Case -like 'collapse-*'){throw 'collapse acknowledgement timed out'}}
 if($op -eq 'care-settled'){throw 'post-sample settlement failed'}
 if($op -eq 'care-unwatch' -and $Case -in @('late-unwatch','late-both')){throw 'observer detach failed'}
 if($op -eq 'end-run' -and $Case -eq 'late-end'){throw 'observer finish failed'}
 if($op -eq 'expand'){
  if($Case -like '*foreign'){throw (New-NotchCareUiException 86 'observed PID 99')}
  if($Case -like '*superseded'){throw (New-NotchCareUiException 86 'run superseded')}
  if($Case -in @('late-both','late-restore')){throw 'owned restoration failed'}
  Trace 'restored'
 }
}
if($Case -like 'after-*'){
 function NativeCareFrames($time){
  $sample=Read-NotchCareFirstWallClockSample $careWallClockRun.plan {
   [pscustomobject]@{Region=@{L=107;T=0;R=309;B=38;W=202;H=38};SampledAt=$now.AddSeconds(1)}
  } -Run $careWallClockRun
  $careWallClockRun.plan=$sample.Plan
  Write-NotchCarePendingCleanup $sample.Plan $carePlanPath
 }
}
SetCareWallClockBudget
Write-NotchCarePlanRecord $careWallClockRun.plan $carePlanPath -Preparation
if($Case -like 'late-*'){$now=$now.AddSeconds(5)}
Invoke-NotchCareRun {Invoke-NotchCarePhase}
