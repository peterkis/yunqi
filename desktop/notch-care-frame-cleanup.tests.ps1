$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'notch-care-wall-clock.ps1')
. (Join-Path $PSScriptRoot 'notch-care-frames.ps1')
Add-Type -AssemblyName System.Drawing
# This child has no input API. The production sampler gets a timestamped region and an owned watcher double.
Add-Type -TypeDefinition @'
using System;
public static class Probe {
 public struct Rect { public int L,R,T,B; public int W {get{return R-L;}} public int H {get{return B-T;}} }
 public struct Sample { public Rect Region; public DateTimeOffset SampledAt; }
 public static DateTimeOffset At;
 public static Rect RegionBounds(IntPtr hwnd){return new Rect{L=107,R=309,T=0,B=38};}
 public static Sample ReadTimedRegion(IntPtr hwnd){return new Sample{Region=RegionBounds(hwnd),SampledAt=At};}
}
'@
$root=Join-Path (Split-Path $PSScriptRoot -Parent) ('.artifacts/care-frame-cleanup-'+[guid]::NewGuid().ToString('N'))
$UseWallClock=$true; $careProcessId=42; $proc=@{Id=42}; $hwnd=[IntPtr]42; $canvas=@{L=0;T=0;W=416;H=184}
$preparedAt=[DateTimeOffset]::Parse('2026-12-06T13:01:56+08:00')
$cutoff=[DateTimeOffset]::Parse('2026-12-06T13:08:05+08:00').ToUnixTimeMilliseconds()
function Px($dip){$dip}
function Require($ok,$message){if(!$ok){throw $message}}
function SetCareWallClockBudget([switch]$RestorePanel){
 Update-NotchCareWallClockPreparation -Run $careWallClockRun -ProcessId 42 -SnapshotPath 'fixture-owner.json' -ReadTime {$preparedAt} -ReadSnapshot {
  @{processId=42;clockSource='system';enabledHour='2026-12-06T12';currentSlot=@{id='2026-12-06T13';claimed=$false};
    claimed=$false;frame=@{epoch=7;commit=$true;settledCompact=$true}}
 }
 WriteCareWallClockPlan $careWallClockRun.plan -Preparation -RestorePanel:$RestorePanel
}
function DiskPlan {Get-Content -Raw -LiteralPath $carePlanPath | ConvertFrom-Json}
function Start-Process {
 $watch=[pscustomobject]@{HasExited=$false}
 $watch | Add-Member ScriptMethod WaitForExit {param($ms)
  $state.waits.Add($ms)
  $during=DiskPlan
  if($during.cleanupStatus -cne 'PENDING' -or $during.status -cne $sampleStatus -or
     [DateTimeOffset]$during.firstSampleAt -ne [Probe]::At){throw 'First sample was not on disk before watcher cleanup'}
  $state.sawSample=$true
  return !$timeout
 }
 $watch | Add-Member ScriptMethod Kill {$state.kills++}
 $watch | Add-Member ScriptMethod Dispose {$state.disposals++}
 $watch
}
function InvokeCareUi($op,$path,$limit){
 if($op -eq 'care-watch'){return}
 if($op -ne 'expand'){throw "Unexpected WebView action $op"}
 $state.ownerChecks++
 $during=DiskPlan
 if($during.cleanupStatus -cne $cleanupStatus -or $during.restoreStatus -cne 'PENDING'){throw 'Cleanup result was not published before recovery'}
 if(!(Test-NotchCareSnapshotOwner @{processId=$reportedPid} $careProcessId)){throw (New-NotchCareUiException 86 'expected PID 42, observed PID 99')}
 $state.windowActions++
 if($restoreFails){throw 'owned restore timed out'}
}
function Assert-NotchCareSample {throw 'geometry failed after an admitted first sample'}

foreach($case in @(
 @('13:02:00.000',$true,42,$false), @('13:02:00.000',$true,99,$false),
 @('13:02:00.000',$true,42,$true), @('13:02:00.000',$false,42,$false),
 @('13:02:00.001',$false,99,$false), @('13:01:59.999',$true,99,$false),
 @('13:01:59.999',$false,42,$false)
)){
 $time,$timeout,$reportedPid,$restoreFails=$case
 $out=(New-Item -ItemType Directory -Force -Path (Join-Path $root ([guid]::NewGuid().ToString('N')))).FullName
 $carePlanPath=Join-Path $out 'care-wall-clock-plan.json'; $careWallClockRun=@{}
 [Probe]::At=[DateTimeOffset]::Parse("2026-12-06T$time+08:00")
 $sampleStatus=if($time -eq '13:01:59.999'){'RUN'}else{'NOT_RUN'}
 $cleanupStatus=if($timeout){'FAIL'}else{'PASS'}
 $restoreStatus=if($reportedPid -ne 42){'NOT_RUN'}elseif($restoreFails){'FAIL'}else{'PASS'}
 $state=@{waits=[Collections.Generic.List[int]]::new();kills=0;disposals=0;sawSample=$false;ownerChecks=0;windowActions=0}
 SetCareWallClockBudget
 $failure=$null
 try{NativeCareFrames '2026-12-06T13:03:00+08:00'}catch{$failure=$_.Exception.Message}
 $r=DiskPlan
 $mustFail=$timeout -or $restoreFails -or $sampleStatus -eq 'RUN'
 $grace=if($sampleStatus -eq 'RUN'){2000}else{0}
 if(!$state.sawSample -or $r.status -cne $sampleStatus -or [DateTimeOffset]$r.firstSampleAt -ne [Probe]::At -or
    $r.slotId -cne '2026-12-06T13' -or $r.captureDeadlineMs -ne $cutoff -or
    $r.cleanupStatus -cne $cleanupStatus -or $r.restoreStatus -cne $restoreStatus -or
    $state.kills -ne [int]$timeout -or $state.disposals -ne 1 -or $state.waits[0] -ne $grace -or
    ($timeout -and ($state.waits.Count -ne 2 -or $state.waits[1] -ne 2000 -or $r.cleanupError -notmatch 'did not exit')) -or
    $state.ownerChecks -ne 1 -or $state.windowActions -ne [int]($reportedPid -eq 42) -or [bool]$failure -ne $mustFail -or
    ($reportedPid -ne 42 -and $r.restoreError -notmatch 'PID 99') -or ($restoreFails -and $r.restoreError -notmatch 'timed out') -or
    ($sampleStatus -eq 'RUN' -and $r.verificationError -notmatch 'geometry failed')){
   throw "Unexpected frame finalization ($time, watcher timeout=$timeout, PID=$reportedPid, $failure). Evidence: $out"
 }
 Write-Output "PASS $time sampling=$sampleStatus cleanup=$cleanupStatus restore=$restoreStatus windowActions=$($state.windowActions) failure=$mustFail"
}
