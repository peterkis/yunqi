$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'notch-care-wall-clock.ps1')
$passed=0
function Check([bool]$condition,[string]$message){
 if(!$condition){throw $message}
 $script:passed++
 Write-Output "PASS $message"
}
function Plan([string]$now,[AllowNull()][string]$enabledHour='2026-12-04T10',[bool]$claimed=$false,[AllowNull()][string]$clockSource='system'){
 $instant=[DateTimeOffset]::Parse($now)
 $id=$instant.ToOffset([TimeSpan]::FromHours(8)).ToString("yyyy-MM-dd'T'HH")
 Get-NotchCareWallClockPlan -Now $instant -EnabledHour $enabledHour -CurrentSlot @{id=$id; claimed=$claimed} -ClockSource $clockSource
}
function PrepareAt([hashtable]$run,[string]$when,[string]$path,[bool]$claimed=$false,[string]$source='system',[int]$owner=42,[string]$enabled='2026-12-03T10'){
 $fixtureTime=[DateTimeOffset]::Parse($when)
 $fixtureSlot=(Get-NotchCareHour $fixtureTime).claimWindow.slotId
 $fixtureSnapshot=@{processId=$owner;enabledHour=$enabled;clockSource=$source;currentSlot=@{id=$fixtureSlot;claimed=$claimed}}
 Update-NotchCareWallClockPreparation -Run $run -ProcessId 42 -SnapshotPath $path -ReadSnapshot { $fixtureSnapshot } -ReadTime { $fixtureTime }
 $run.plan
}
Check (Test-NotchCareSnapshotOwner @{processId=42} 42) 'the snapshot confirms the selected native process'
foreach($unowned in @($null,@{processId=99},@{processId='42'})){
 Check (!(Test-NotchCareSnapshotOwner $unowned 42)) 'unavailable, foreign or nonnumeric ownership cannot admit a window action'
}
$beforeEligibility=Plan '2026-12-04T13:00:00+08:00'
Check ($beforeEligibility.status -eq 'RUN') 'an initial sample starts before the process can claim this shichen'
$delayedPlan=Plan '2026-12-04T13:01:55+08:00'
$samplingEnd=[DateTimeOffset]::Parse($delayedPlan.now).AddMilliseconds($delayedPlan.timeoutMs)
$afterTwoDeviations=[DateTimeOffset]::Parse('2026-12-04T13:02:25+08:00').AddSeconds(30)
Check ($delayedPlan.status -eq 'RUN' -and $samplingEnd -gt $afterTwoDeviations) 'a fresh 30-second wait after the second clock deviation can finish before sampling ends'
Check ($samplingEnd -eq [DateTimeOffset]::Parse('2026-12-04T13:08:05+08:00') -and
 $delayedPlan.claimWindow.endsBeforeMs -eq [DateTimeOffset]::Parse('2026-12-04T13:08:00+08:00').ToUnixTimeMilliseconds()) 'a legal last-millisecond claim has time to settle without extending claim eligibility'
foreach($source in @('file',$null,'unknown')){
 $sourcePlan=Plan '2026-12-04T13:01:00+08:00' '2026-12-04T12' $false $source
 Check ($sourcePlan.status -eq 'NOT_RUN' -and $sourcePlan.timeoutMs -eq 0 -and $null -eq $sourcePlan.claimWindow) 'wall-clock admission requires the confirmed system source even for an otherwise eligible slot'
}
$eleven=Plan '2026-12-04T11:01:00+08:00'
$claimStart=[DateTimeOffset]::Parse('2026-12-04T11:02:00+08:00').ToUnixTimeMilliseconds()
$claimEnd=[DateTimeOffset]::Parse('2026-12-04T11:08:00+08:00').ToUnixTimeMilliseconds()
Check ($eleven.status -eq 'RUN' -and $eleven.claimWindow.slotId -eq '2026-12-04T11' -and
 $eleven.claimWindow.startsAtMs -eq $claimStart -and $eleven.claimWindow.endsBeforeMs -eq $claimEnd) 'the plan sends the exact Beijing claim interval with an inclusive start and exclusive end'
$fixtureTiming=Get-NotchCareHour ([DateTimeOffset]::Parse('2026-12-04T11:03:00+08:00'))
Check ($fixtureTiming.claimWindow.slotId -eq '2026-12-04T11' -and $fixtureTiming.claimWindow.startsAtMs -eq $claimStart -and
 $fixtureTiming.claimWindow.endsBeforeMs -eq $claimEnd) 'the deterministic acceptance uses the same window for its simulated clock'
$repeatAfterSuccess=Plan '2026-12-04T13:04:00+08:00' '2026-12-04T12' $true
Check ($repeatAfterSuccess.status -eq 'NOT_RUN' -and $repeatAfterSuccess.timeoutMs -eq 0) 'rerunning the same process after a successful 13:02 offer cannot wait for an already claimed slot'
$repeatAfterRollback=Plan '2026-12-04T13:01:00+08:00' '2026-12-04T12' $true
Check ($repeatAfterRollback.status -eq 'NOT_RUN' -and $repeatAfterRollback.timeoutMs -eq 0 -and
 $repeatAfterRollback.slotClaimed -eq $true -and $repeatAfterRollback.nextRunAt.StartsWith('2026-12-04T15:00:00')) 'a 13:03 claim survives a rollback to 12:59 and blocks admission at 13:01'
Check ($null -eq $repeatAfterRollback.claimWindow) 'NOT_RUN carries no terminal acceptance window'
foreach($unconfirmed in @($null,@{id='2026-12-03T13'; claimed=$false},@{id='2026-12-04T12'; claimed=$false},
 @{id='2026-12-04T13'; claimed='false'},@{id=@('2026-12-04T13'); claimed=$false})){
 $unconfirmedPlan=Get-NotchCareWallClockPlan -Now ([DateTimeOffset]::Parse('2026-12-04T13:01:00+08:00')) `
  -EnabledHour '2026-12-04T12' -CurrentSlot $unconfirmed -ClockSource system
 Check ($unconfirmedPlan.status -eq 'NOT_RUN' -and $null -eq $unconfirmedPlan.slotClaimed) 'admission requires a boolean claim record for the exact Beijing date and hour'
}
$beforeSetup=Plan '2026-12-04T13:01:59+08:00'
$afterSetup=Plan '2026-12-04T13:02:00+08:00'
Check ($beforeSetup.status -eq 'RUN' -and $afterSetup.status -eq 'NOT_RUN') 'setup crossing first eligibility must stop rather than sample a potentially claimed slot'
$cutoff=[DateTimeOffset]::Parse('2026-12-04T13:08:05+08:00').ToUnixTimeMilliseconds()
$region=[pscustomobject]@{L=107;R=309;T=0;B=38;W=202;H=38}
$lostRun=@{}
$prepared=PrepareAt $lostRun '2026-12-04T13:01:55+08:00' 'first-owner.json'
$ownerDetail='The debug endpoint does not belong to the isolated process (expected PID 42, observed PID 99).'
$recordPath=[IO.Path]::GetTempFileName()
try{
 Write-NotchCarePlanRecord $prepared $recordPath -Preparation
 Check (!(Stop-NotchCareUnownedPreparation $lostRun 1 'care-watch' 'IPC timed out' $recordPath)) 'a general WebView failure remains a failed check'
 $firstRecord=Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json
 Check ($firstRecord.status -eq 'PREPARED' -and $null -eq $firstRecord.readinessError) 'the initial on-disk evidence is still a successful preparation'
 Check (Stop-NotchCareUnownedPreparation $lostRun 86 'care-watch' $ownerDetail $recordPath) 'a confirmed foreign page ends a prepared attempt before its first sample'
 $rejected=Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json
 Check ($rejected.status -eq 'NOT_RUN' -and $rejected.processId -eq 42 -and $rejected.slotId -ceq $prepared.slotId -and
  $rejected.captureDeadlineMs -eq $cutoff -and [DateTimeOffset]$rejected.preparedAt -eq [DateTimeOffset]$prepared.preparedAt -and
  $rejected.preparedWindow.startsAtMs -eq $prepared.claimWindow.startsAtMs -and $rejected.preparedHostSnapshot -ceq 'first-owner.json') 'owner loss keeps the original process, shichen, cutoff and first readiness evidence'
 Check ($rejected.reason.Contains('care-watch') -and $rejected.reason.Contains($ownerDetail) -and $rejected.recheckedAt -and
  $null -eq $rejected.firstSampleAt -and $null -eq $rejected.claimWindow -and $rejected.timeoutMs -eq 0) 'the rejection records the failing action and both PIDs without a fictitious first frame'
 Check (!$rejected.clockSource -and $null -eq $rejected.hostSnapshot -and $null -eq $lostRun.snapshot) 'earlier ownership evidence cannot authorize a restore on the foreign page'
 Check (!(Stop-NotchCareUnownedPreparation $lostRun 86 'expand' $ownerDetail $recordPath) -and $lostRun.plan.reason -ceq $rejected.reason) 'a rejected attempt keeps its first exit reason'
 $sampledRun=@{}
 $prepared=PrepareAt $sampledRun '2026-12-04T13:01:55+08:00' 'first-owner.json'
 $sampledRun.plan=(Read-NotchCareFirstWallClockSample $prepared {
  [pscustomobject]@{Region=$region;SampledAt=[DateTimeOffset]::Parse('2026-12-04T13:01:56+08:00')}
 } -Run $sampledRun).Plan
 Write-NotchCarePlanRecord $sampledRun.plan $recordPath
 Check (!(Stop-NotchCareUnownedPreparation $sampledRun 86 'care-hovered' $ownerDetail $recordPath) -and
  (Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json).status -eq 'RUN') 'owner loss after the first frame remains a failed check in an admitted run'
}finally{[IO.File]::Delete($recordPath)}
$recordPath=[IO.Path]::GetTempFileName()
try{
 $run=@{}
 $prepared=PrepareAt $run '2026-12-04T15:00:55+08:00' 'owner-42.json'
 $late=PrepareAt $run '2026-12-04T15:02:00+08:00' 'late-owner-42.json'
 foreach($fixtureKind in @('success','foreign','timeout','watchdog')){
  $failure=$null
  $restoreCalls=[Collections.Generic.List[string]]::new()
  try{
   Write-NotchCarePlanRecord $late $recordPath -RestorePanel {
    $pending=Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json
    $restoreCalls.Add("$($pending.status)/$($pending.restoreStatus)")
    if($fixtureKind -eq 'foreign'){throw (New-NotchCareUiException 86 'expected PID 42, observed PID 99')}
    if($fixtureKind -eq 'timeout'){throw (New-NotchCareUiException 1 'timed out waiting for the owned preview to expand')}
    if($fixtureKind -eq 'watchdog'){throw 'owned expand child timed out'}
   }
  }catch{$failure=$_.Exception.Message}
  $final=Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json
  Check ($restoreCalls.Count -eq 1 -and $restoreCalls[0] -ceq 'NOT_RUN/PENDING' -and $final.status -eq 'NOT_RUN' -and
   $final.reason -eq $late.reason -and $final.slotId -eq $prepared.slotId -and $final.captureDeadlineMs -eq $prepared.captureDeadlineMs) "sampling is durably skipped before the $fixtureKind restore and retains its original reason"
  if($fixtureKind -eq 'success'){
   Check (!$failure -and $final.restoreStatus -eq 'PASS' -and !$final.restoreError) 'an owned successful restore finishes the skipped run normally'
  }elseif($fixtureKind -eq 'foreign'){
   Check (!$failure -and $final.restoreStatus -eq 'NOT_RUN' -and $final.restoreError -match 'PID 99') 'a foreign cleanup remains a skip with the ownership evidence'
  }else{
   Check ($failure -match 'restoration FAIL' -and $final.restoreStatus -eq 'FAIL' -and $final.restoreError -match 'timed out') "a genuine $fixtureKind restore failure propagates after its evidence is saved"
  }
 }
 foreach($fixtureKind in @('unavailable','persistence')){
  $fixtureAt=[DateTimeOffset]::Parse('2026-12-04T15:01:56+08:00')
  Update-NotchCareWallClockPreparation -Run $run -ProcessId 42 -SnapshotPath 'second.json' -ReadTime {$fixtureAt} -ReadSnapshot {
   if($fixtureKind -eq 'unavailable'){throw (New-NotchCareUiException 87 'no host reply')}
   throw (New-NotchCareUiException 1 'EIO while saving the snapshot for PID 42')
  }
  $failure=$null
  try{Write-NotchCarePlanRecord $run.plan $recordPath -Preparation -RestorePanel {throw 'unexpected restore'}}catch{$failure=$_.Exception.Message}
  $final=Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json
  Check ($final.slotId -ceq $prepared.slotId -and $final.captureDeadlineMs -eq $prepared.captureDeadlineMs -and
   $final.preparedHostSnapshot -ceq 'owner-42.json' -and $null -eq $final.hostSnapshot -and $null -eq $final.firstSampleAt -and
   $final.timeoutMs -eq 0 -and $null -eq $final.claimWindow) "the $fixtureKind recheck preserves its first evidence and has no usable new snapshot"
  if($fixtureKind -eq 'unavailable'){
   Check (!$failure -and $final.status -eq 'NOT_RUN' -and $final.restoreStatus -eq 'NOT_RUN' -and $final.reason -match 'no host reply') 'missing host readiness remains a skip without restoring from stale evidence'
  }else{
   Check ($failure -match 'EIO' -and $final.status -eq 'FAIL' -and $final.reason -match 'PID 42' -and
    $final.failedSnapshotPath -ceq 'second.json') 'a local snapshot failure is recorded and fails the run'
  }
 }
 $newRun=@{}
 Update-NotchCareWallClockPreparation -Run $newRun -ProcessId 42 -SnapshotPath 'first-failed.json' -ReadTime {$fixtureAt} -ReadSnapshot {
  throw [IO.InvalidDataException]::new('Cannot read the published PID 42 snapshot')
 }
 $failure=$null
 try{Write-NotchCarePlanRecord $newRun.plan $recordPath -Preparation}catch{$failure=$_.Exception.Message}
 $final=Get-Content -Raw -LiteralPath $recordPath | ConvertFrom-Json
 Check ($failure -match 'published' -and $final.status -eq 'FAIL' -and $null -eq $newRun.initialPlan -and
  $null -eq $final.preparedAt -and $null -eq $final.hostSnapshot -and $final.failedSnapshotPath -ceq 'first-failed.json') 'a verifier failure before the first preparation cannot publish PREPARED or NOT_RUN'
}finally{[IO.File]::Delete($recordPath)}
foreach($otherTime in @('2026-12-04T15:01:55+08:00','2026-12-05T13:01:55+08:00','2026-12-04T11:01:55+08:00')){
 $run=@{}
 $original=PrepareAt $run '2026-12-04T13:01:59.900+08:00' 'initial.json'
 $watch=$run.stopwatch
 $other=PrepareAt $run $otherTime 'recheck.json'
 Check ($original.status -eq 'RUN' -and (Plan $otherTime '2026-12-03T10').status -eq 'RUN' -and $other.status -eq 'NOT_RUN') 'a fresh eligible snapshot from a different shichen cannot retarget an existing attempt'
 Check ($other.slotId -ceq '2026-12-04T13' -and $other.observedSlotId -cne $other.slotId -and
   $other.eligibleAt -eq $original.eligibleAt -and $other.nextEligibleAt -ne $other.eligibleAt -and
   $other.captureDeadlineMs -eq $cutoff -and $other.timeoutMs -eq 0 -and $null -eq $other.claimWindow -and
   $other.preparedWindow.startsAtMs -eq $original.claimWindow.startsAtMs -and $other.preparedWindow.endsBeforeMs -eq $original.claimWindow.endsBeforeMs) 'a skipped recheck retains the planned identity, interval and cutoff with no executable claim window'
 Check ($other.preparedAt -eq $original.now -and $other.recheckedAt -eq [DateTimeOffset]::Parse($otherTime).ToString('o') -and
   $null -eq $other.firstSampleAt -and $other.preparedHostSnapshot -eq 'initial.json' -and $other.hostSnapshot -eq 'recheck.json') 'the evidence keeps the original preparation and the fresh observation separately'
 Check ([object]::ReferenceEquals($run.initialPlan,$original) -and [object]::ReferenceEquals($run.stopwatch,$watch)) 'the second preparation keeps the original plan and monotonic budget'
 $blockedBeforeRead=$false
 try{Read-NotchCareFirstWallClockSample $other { throw 'Unexpected region read' }}catch{$blockedBeforeRead=$_.Exception.Message -eq 'A native sample requires an admitted preparation plan'}
 Check $blockedBeforeRead 'a rejected recheck cannot sample its replacement shichen'
}
$sameRun=@{}
$original=PrepareAt $sameRun '2026-12-04T13:00:30+08:00' 'initial.json'
$watch=$sameRun.stopwatch
$same=PrepareAt $sameRun '2026-12-04T13:01:55+08:00' 'recheck.json'
$first=Read-NotchCareFirstWallClockSample $same {
 [pscustomobject]@{Region=$region;SampledAt=[DateTimeOffset]::Parse('2026-12-04T13:01:55.250+08:00')}
} -Run $sameRun
Check ($same.status -eq 'RUN' -and $same.timeoutMs -eq 370000 -and [object]::ReferenceEquals($sameRun.stopwatch,$watch) -and
 $sameRun.initialPlan.timeoutMs -eq 455000) 'a same-slot recheck debits elapsed time once against the original budget'
Check ($first.Plan.status -eq 'RUN' -and $first.Plan.captureDeadlineMs -eq $cutoff -and $first.Plan.timeoutMs -eq 369750 -and
 $first.Plan.preparedAt -eq $original.now -and $first.Plan.recheckedAt -eq $same.now -and $first.Plan.firstSampleAt -eq $first.Plan.now -and
 $first.Plan.hostSnapshot -eq 'recheck.json' -and $first.Plan.preparedHostSnapshot -eq 'initial.json' -and
 [object]::ReferenceEquals($first.Plan.claimWindow,$original.claimWindow)) 'the accepted first frame belongs to the initial plan and preserves all three observation times'
foreach($case in @(@($true,'system',42,'2026-12-03T10'),@($false,'file',42,'2026-12-03T10'),@($false,'system',99,'2026-12-03T10'),@($false,'system',42,'2026-12-04T13'))){
 $run=@{}
 $initial=PrepareAt $run '2026-12-04T13:00:30+08:00' 'initial.json'
 $rejected=PrepareAt $run '2026-12-04T13:01:55+08:00' 'recheck.json' $case[0] $case[1] $case[2] $case[3]
 Check ($rejected.status -eq 'NOT_RUN' -and $rejected.timeoutMs -eq 0 -and $rejected.captureDeadlineMs -eq $initial.captureDeadlineMs -and
   $rejected.preparedHostSnapshot -eq 'initial.json' -and $rejected.hostSnapshot -eq 'recheck.json') 'fresh claim, source, owner and scheduler enablement are required even for the original slot'
 if($case[2] -ne 42){
  Check (!$rejected.clockSource -and $rejected.readinessError -match 'does not belong') 'a foreign recheck cannot authorize a restore action using earlier owner evidence'
 }
}
foreach($expireBeforeRecheck in @($true,$false)){
 $run=@{}
 $initial=PrepareAt $run '2026-12-04T13:00:30+08:00' 'initial.json'
 if($expireBeforeRecheck){$run.stopwatch=[pscustomobject]@{ElapsedMilliseconds=$initial.timeoutMs}}
 $decision=PrepareAt $run '2026-12-04T13:01:55+08:00' 'recheck.json'
 if(!$expireBeforeRecheck){
  $run.stopwatch=[pscustomobject]@{ElapsedMilliseconds=$initial.timeoutMs}
  $decision=(Read-NotchCareFirstWallClockSample $decision {
   [pscustomobject]@{Region=$region;SampledAt=[DateTimeOffset]::Parse('2026-12-04T13:01:55.250+08:00')}
  } -Run $run).Plan
 }
 Check ($decision.status -eq 'NOT_RUN' -and $decision.timeoutMs -eq 0 -and $decision.reason -match 'original capture budget') 'neither a recheck nor a first frame can reopen an expired monotonic budget'
}
foreach($case in @(
 @('13:01:59.900','13:02:00.150','NOT_RUN',0),
 @('13:01:59.900','13:02:00.000','NOT_RUN',0),
 @('13:01:59.700','13:01:59.950','RUN',365050),
 @('13:01:59.900','13:01:59.999','RUN',365001)
)){
 $prepared=Plan ("2026-12-04T"+$case[0]+"+08:00")
 $readAt=[DateTimeOffset]::Parse("2026-12-04T"+$case[1]+"+08:00")
 $reads=[Collections.Generic.List[int]]::new()
 $first=Read-NotchCareFirstWallClockSample $prepared {
   $reads.Add(1)
   [pscustomobject]@{Region=$region;SampledAt=$readAt}
 }
 Check ($reads.Count -eq 1 -and [object]::ReferenceEquals($first.Region,$region)) 'admission uses the region actually sampled and retains it as the first frame'
 Check ($prepared.status -eq 'RUN' -and $first.Plan.status -eq $case[2] -and
   $first.Plan.timeoutMs -eq $case[3] -and $first.Plan.firstSampleAt -eq $readAt.ToString('o') -and
   $first.Plan.preparedAt -eq $prepared.now -and $first.Plan.captureDeadlineMs -eq $cutoff) "the first completed sample determines admission and remaining time: $($case[1])"
 if($case[2] -eq 'NOT_RUN'){
   Check ($null -eq $first.Plan.claimWindow -and $first.Plan.nextRunAt.StartsWith('2026-12-04T15:00:00') -and
     $first.Plan.reason -match 'first native region sample') 'a late first read reports the next opportunity without qualifying a geometry run'
 }
}
$pinned=Plan '2026-12-04T13:01:59.900+08:00'
$otherSlot=Read-NotchCareFirstWallClockSample $pinned {
 [pscustomobject]@{Region=$region;SampledAt=[DateTimeOffset]::Parse('2026-12-04T15:01:59+08:00')}
}
Check ($otherSlot.Plan.status -eq 'NOT_RUN' -and $otherSlot.Plan.timeoutMs -eq 0 -and
 $otherSlot.Plan.slotId -ceq $pinned.slotId -and $otherSlot.Plan.observedSlotId -ceq '2026-12-04T15' -and
 $otherSlot.Plan.captureDeadlineMs -eq $pinned.captureDeadlineMs) 'an otherwise eligible different hour cannot reuse or replace the prepared target on the first frame'
$utcRead=Read-NotchCareFirstWallClockSample $pinned {
 [pscustomobject]@{Region=$region;SampledAt=[DateTimeOffset]::Parse('2026-12-04T05:01:59.950Z')}
}
Check ($utcRead.Plan.status -eq 'RUN' -and $utcRead.Plan.timeoutMs -eq 365050 -and
 $utcRead.Plan.firstSampleAt.StartsWith('2026-12-04T13:01:59.950')) 'the UTC native capture instant is recorded in fixed Beijing time'
$noon=Plan '2026-12-04T12:00:00+08:00'
Check ($noon.status -eq 'NOT_RUN' -and $noon.timeoutMs -eq 0) '12:00 does not fail a 210-second wait before the next legal slot'
Check ($noon.nextRunAt.StartsWith('2026-12-04T13:00:00') -and $noon.eligibleAt.StartsWith('2026-12-04T13:02:00')) '12:00 reports the next run and eligible times'
Check ((Plan '2026-12-04T12:59:59+08:00').status -eq 'NOT_RUN') 'the sampling admission window has an explicit lower bound'
foreach($case in @(
 @('2026-12-04T13:00:00+08:00',485000),
 @('2026-12-04T13:01:59+08:00',366000),
 @('2026-12-04T13:01:59.999+08:00',365001)
)){
 $plan=Plan $case[0]
 Check ($plan.status -eq 'RUN' -and $plan.timeoutMs -eq $case[1]) "admitted sample has a deadline after eligibility: $($case[0])"
}
foreach($time in @('2026-12-04T13:02:00+08:00','2026-12-04T13:04:00+08:00','2026-12-04T13:05:59+08:00','2026-12-04T13:06:00+08:00','2026-12-04T13:08:00+08:00')){
 $plan=Plan $time
 Check ($plan.status -eq 'NOT_RUN' -and $plan.nextRunAt.StartsWith('2026-12-04T15:00:00')) "late sampling is NOT_RUN: $time"
}
$startup=Plan '2026-12-04T13:01:00+08:00' '2026-12-04T13'
Check ($startup.status -eq 'NOT_RUN' -and $startup.nextRunAt.StartsWith('2026-12-04T15:00:00')) 'a process created at 12:59:59 but a scheduler enabled at 13:00:01 waits for the next shichen'
foreach($unknown in @($null,'','invalid','2026-12-04T25','2026-02-30T12')){
 $plan=Plan '2026-12-04T13:01:00+08:00' $unknown
 Check ($plan.status -eq 'NOT_RUN' -and $plan.timeoutMs -eq 0 -and $null -eq $plan.enabledHour) 'missing or invalid host enable evidence is NOT_RUN regardless of process creation'
}
Check ((Plan '2026-12-04T13:01:00+08:00' '2026-12-04T12').status -eq 'RUN') 'an owner-confirmed 12:59:59 enable boundary permits the 13:02 slot'
Check ((Plan '2026-12-04T13:01:00+08:00' '2026-12-05T12').status -eq 'NOT_RUN') 'a future enable boundary is not earlier readiness evidence'
$midnight=Plan '2026-12-04T23:06:00+08:00'
Check ($midnight.status -eq 'NOT_RUN' -and $midnight.nextRunAt.StartsWith('2026-12-05T01:00:00')) 'the next sampling window rolls across midnight'
$utc=Plan '2026-12-04T05:00:00Z'
$beijing=Plan '2026-12-04T13:00:00+08:00'
Check ($utc.now -eq $beijing.now -and $utc.timeoutMs -eq $beijing.timeoutMs) 'host offset does not alter fixed Beijing admission'
foreach($hour in (1..23 | Where-Object {$_ % 2 -eq 1})){
 $time='2026-12-04T{0:00}:00:00+08:00' -f $hour
 $plan=Plan $time '2026-12-03T22'
 Check ($plan.status -eq 'RUN' -and $plan.timeoutMs -eq 485000) "all twelve shichen use the same bounded admission: $hour"
}
Write-Output "$passed wall-clock policy assertions passed."
