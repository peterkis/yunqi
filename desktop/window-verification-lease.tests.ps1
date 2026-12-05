param([string]$RecorderDirectory,[ValidateSet('contend','exit-owner')][string]$RecorderMode)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'window-verification-lease.ps1')
if($RecorderMode){
 function Get-WindowVerificationLeaseDirectory {[IO.Path]::Combine($RecorderDirectory,'profile','YunQi','window-verification')}
 Invoke-WithWindowVerificationLease 42 -EvidenceDirectory $RecorderDirectory -Verify {
  [IO.File]::WriteAllText((Join-Path $RecorderDirectory "$RecorderMode.entered"),$windowWatchRun.id)
  if($RecorderMode -eq 'exit-owner'){[Environment]::Exit(29)}
 }
 return
}
. (Join-Path $PSScriptRoot 'notch-care-wall-clock.ps1')
. (Join-Path $PSScriptRoot 'notch-care-phase.ps1')
$root=(New-Item -ItemType Directory -Path (Join-Path (Split-Path $PSScriptRoot -Parent) ('.artifacts/window-lease-'+[guid]::NewGuid().ToString('N')))).FullName
function Get-WindowVerificationLeaseDirectory {[IO.Path]::Combine($root,'profile','YunQi','window-verification')}
function Check($ok,[string]$message){if(!$ok){throw $message}}
function RunRecorder([string]$mode){
 $argsLine='-NoProfile -File "{0}" -RecorderDirectory "{1}" -RecorderMode {2}' -f $PSCommandPath,$root,$mode
 $child=Start-Process -FilePath powershell.exe -ArgumentList $argsLine -WindowStyle Hidden -PassThru `
  -RedirectStandardError (Join-Path $root "$mode.err.log") -RedirectStandardOutput (Join-Path $root "$mode.log")
 try{
  $null=$child.Handle
  if(!$child.WaitForExit(15000)){$child.Kill();throw "Recording process timed out: $mode"}
  return $child.ExitCode
 }finally{$child.Dispose()}
}
$useWallClock=$true; $careProcessId=42
$time=[DateTimeOffset]::Parse('2026-12-06T13:01:55+08:00')
$cutoff=[DateTimeOffset]::Parse('2026-12-06T13:08:05+08:00').ToUnixTimeMilliseconds()
$state=@{competitorCalls=0;checks=0}

function Record([string]$step){
 # A second acceptance tries to enter exactly while the first is at this step.
 $before=if(Test-Path -LiteralPath $carePlanPath){[IO.File]::ReadAllText($carePlanPath)}
 $failure=$null
 try{Invoke-WithWindowVerificationLease 42 {$state.competitorCalls++} -EvidenceDirectory $out}catch{$failure=$_.Exception.Message}
 Check ($failure -like 'NOT_RUN:*PID 42*' -and $state.competitorCalls -eq 0) "Competing native or page work entered at $step"
 if($before){Check ($before -ceq [IO.File]::ReadAllText($carePlanPath)) "Contender replaced the owner's evidence at $step"}
 $state.checks++
 $events.Add($step)
}
function Close-NotchCareResources {
 Record 'cleanup'
 if($fault -in @('cleanup','late-cleanup')){throw 'fixture cleanup failure'}
}
function InvokeCareUi($op,$path,$timeout){
 Record $op
 if($fault -eq $op){throw "fixture $op failure"}
}
function SetCareWallClockBudget {
 Record 'before-preparation'
 Update-NotchCareWallClockPreparation -Run $careWallClockRun -ProcessId 42 -ReadTime {$time} -ReadSnapshot {
  @{processId=42;clockSource='system';enabledHour='2026-12-06T12';currentSlot=@{id='2026-12-06T13';claimed=$false}}
 }
}
function Invoke-NotchCarePhase {
 $windowWatchRun.begun=$true
 Record 'before-first-registration'
 $windowWatchRun.mayHaveChanged=$true
 Record 'collapse-request'
 if($fault -eq 'collapse'){throw 'missing collapse acknowledgement'}
 Record 'after-watch-before-native-geometry'
 if($fault -like 'late*'){
  Update-NotchCareWallClockPreparation -Run $careWallClockRun -ProcessId 42 -ReadTime {$time.AddSeconds(5)} -ReadSnapshot {
   @{processId=42;clockSource='system';enabledHour='2026-12-06T12';currentSlot=@{id='2026-12-06T13';claimed=$false}}
  }
  return
 }
 $sample=Read-NotchCareFirstWallClockSample $careWallClockRun.plan {
  [pscustomobject]@{Region=@{T=0;L=107;R=309;B=38;W=202;H=38};SampledAt=$time.AddSeconds(1)}
 } -Run $careWallClockRun
 $careWallClockRun.plan=$sample.Plan
 Write-NotchCarePendingCleanup $sample.Plan $carePlanPath -RestoreOnSuccess
 Record 'after-terminal-before-native-check'
 if($fault -eq 'post-sample'){throw 'fixture verification failure'}
}
# Only record the native boundary. No GUI library, native probe, debug client or real input.
foreach($fault in 'success','collapse','post-sample','late','late-cleanup','cleanup','expand','end-run'){
 $out=(New-Item -ItemType Directory -Path (Join-Path $root $fault)).FullName
 $carePlanPath=Join-Path $out 'care-wall-clock-plan.json'
 $careWallClockRun=@{}; $events=[Collections.Generic.List[string]]::new(); $failure=$null
 try{
  Invoke-WithWindowVerificationLease 42 -EvidenceDirectory $out -Verify {
   Invoke-NotchCareAcceptance
  }
 }catch{$failure=$_.Exception.Message}
 $record=Get-Content -Raw -Encoding UTF8 -LiteralPath $carePlanPath | ConvertFrom-Json
 $expected=if($fault -eq 'collapse'){'FAIL'}elseif($fault -like 'late*'){'NOT_RUN'}else{'RUN'}
 $cleanup=if($fault -in @('cleanup','late-cleanup','end-run')){'FAIL'}else{'PASS'}
 $restore=if($fault -eq 'expand'){'FAIL'}else{'PASS'}
 Check ($record.status -ceq $expected -and $record.slotId -ceq '2026-12-06T13' -and $record.captureDeadlineMs -eq $cutoff) "Lost sampling decision: $fault"
 Check (($null -ne $record.firstSampleAt) -eq ($expected -eq 'RUN')) "Lost first-sample boundary: $fault"
 Check ($record.cleanupStatus -ceq $cleanup -and $record.restoreStatus -ceq $restore) "Lost finalization status: $fault"
 Check ([bool]$failure -eq ($fault -notin @('success','late'))) "Wrong failure propagation: $fault"
 if($fault -in @('collapse','post-sample')){Check ($record.verificationError -and $record.verificationFailedAt) "Missing verification failure: $fault"}
 Check (($events | Select-Object -Last 3) -join ',' -ceq 'cleanup,expand,end-run') "Cleanup/restoration order changed: $fault"
 $receipts=@(Get-ChildItem -LiteralPath $out -Filter 'window-verification-admission-*.json')
 Check ($receipts.Count -eq $events.Count) "Missing separate contention receipts: $fault"
 foreach($file in $receipts){
  $refusal=Get-Content -Raw -Encoding UTF8 -LiteralPath $file.FullName | ConvertFrom-Json
  Check ($refusal.status -ceq 'NOT_RUN' -and $refusal.processId -eq 42 -and $refusal.runId) "Invalid competing admission: $fault"
 }
 Invoke-WithWindowVerificationLease 42 {Check ($windowWatchRun.processId -eq 42) 'Could not admit the successor'}
 Write-Output "PASS $fault sampling=$expected cleanup=$cleanup restore=$restore competitors=$($events.Count) competitor calls=0; successor admitted"
}

# A separate Node process takes a read-only ticket through the production command router.
# Keep it suspended in a recording callback even after the original PowerShell owner returns.
$directory=Get-WindowVerificationLeaseDirectory
$marker='pending-command'
$entered=Join-Path $directory ($marker+'.entered');$finish=Join-Path $directory ($marker+'.finish')
$pin=@{}
function ReadTicket {
 $sharing=[IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete
 $stream=[IO.File]::Open((Join-Path $directory '42.lease'),'Open','Read',$sharing)
 try{
  $reader=[IO.StreamReader]::new($stream)
  try{return ($reader.ReadToEnd() | ConvertFrom-Json)}finally{$reader.Dispose()}
 }finally{$stream.Dispose()}
}
function StartReader($label,$arguments){
 $argsLine='"{0}" "{1}" {2} {3}' -f (Join-Path $PSScriptRoot 'window-verification-lease.fixture.cjs'),(Join-Path $root 'profile'),$label,($arguments -join ' ')
 Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList $argsLine -WindowStyle Hidden -PassThru `
  -RedirectStandardError (Join-Path $root "$label.err.log")
}
try{
 Invoke-WithWindowVerificationLease 42 {
  $pin.run=$windowWatchRun.id
  $pin.generation=(ReadTicket).generation
  $pin.arguments=@(Get-WindowVerificationLeaseArguments)
  Invoke-WithWindowVerificationLease 99 {Check ($windowWatchRun.processId -eq 99) 'Independent host was blocked'}
  Check ($windowWatchRun.id -ceq $pin.run) 'Independent host replaced the original run'
  $pin.child=StartReader $marker $pin.arguments
  $null=$pin.child.Handle
  $wait=[Diagnostics.Stopwatch]::StartNew()
  while(!(Test-Path -LiteralPath $entered) -and !$pin.child.HasExited -and $wait.ElapsedMilliseconds -lt 10000){Start-Sleep -Milliseconds 10}
  Check ((Test-Path -LiteralPath $entered) -and [IO.File]::ReadAllText($entered) -ceq $pin.run) 'Reader did not pin the real Windows ticket'
 }
 $draining=$null
 try{Invoke-WithWindowVerificationLease 42 {$state.competitorCalls++}}catch{$draining=$_.Exception.Message}
 Check ($draining -like 'NOT_RUN:*PID 42*' -and $state.competitorCalls -eq 0) 'Native work entered while an old command still held the ticket'
}finally{
 [IO.File]::WriteAllText($finish,'finished')
 if($pin.child){try{
  if(!$pin.child.WaitForExit(10000)){$pin.child.Kill();throw 'Recorder did not finish'}
  Check ($pin.child.ExitCode -eq 0) 'Recorder failed'
 }finally{$pin.child.Dispose()}}
}
Invoke-WithWindowVerificationLease 42 {
 Check ($windowWatchRun.id -cne $pin.run -and [string]::CompareOrdinal((ReadTicket).generation,$pin.generation) -gt 0) 'Successor did not get a fresh ordered ticket'
 $late=StartReader 'stale-command' $pin.arguments
 try{
  $null=$late.Handle
  if(!$late.WaitForExit(10000)){$late.Kill();throw 'Stale recorder did not return'}
  Check ($late.ExitCode -eq 86 -and !(Test-Path -LiteralPath (Join-Path $directory 'stale-command.entered'))) 'Stale child reached page selection in the new run'
 }finally{$late.Dispose()}
}
Write-Output "PASS independent PID admitted; old command pinned exclusive lifetime; last handle closed; next native run admitted"
Invoke-WithWindowVerificationLease 42 {
 Check ((RunRecorder 'contend') -eq 1 -and !(Test-Path -LiteralPath (Join-Path $root 'contend.entered'))) 'A second native driver entered the same host'
 $receipt=@(Get-ChildItem -LiteralPath $root -Filter 'window-verification-admission-*.json')
 Check ($receipt.Count -eq 1 -and (Get-Content -Raw -Encoding UTF8 -LiteralPath $receipt[0].FullName | ConvertFrom-Json).status -ceq 'NOT_RUN') 'Missing competing process refusal'
}
Check ((RunRecorder 'exit-owner') -eq 29 -and (Test-Path -LiteralPath (Join-Path $root 'exit-owner.entered'))) 'The abruptly exiting recorder never acquired the host'
Invoke-WithWindowVerificationLease 42 {Check ($windowWatchRun.id -cne [IO.File]::ReadAllText((Join-Path $root 'exit-owner.entered'))) 'Abandoned host lease did not recover'}
Write-Output 'PASS second native driver refused with exit 1 and zero recorded work; owner process exit released its ticket'
Write-Output "$($state.checks) controlled same-host attempts made zero verification calls. Evidence: $root"
