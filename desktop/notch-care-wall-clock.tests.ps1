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
$region=[pscustomobject]@{L=107;R=309;T=0;H=38}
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
Check ($otherSlot.Plan.status -eq 'NOT_RUN' -and $otherSlot.Plan.timeoutMs -eq 0) 'an otherwise eligible different hour cannot reuse the prepared claim ledger'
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
