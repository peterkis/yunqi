$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'notch-care-wall-clock.ps1')
$passed=0
function Check([bool]$condition,[string]$message){
 if(!$condition){throw $message}
 $script:passed++
 Write-Output "PASS $message"
}
function Plan([string]$now,[AllowNull()][string]$enabledHour='2026-12-04T10'){
 Get-NotchCareWallClockPlan -Now ([DateTimeOffset]::Parse($now)) -EnabledHour $enabledHour
}
$beforeEligibility=Plan '2026-12-04T13:00:00+08:00'
Check ($beforeEligibility.status -eq 'RUN') 'an initial sample starts before the process can claim this shichen'
$repeatAfterSuccess=Plan '2026-12-04T13:04:00+08:00'
Check ($repeatAfterSuccess.status -eq 'NOT_RUN' -and $repeatAfterSuccess.timeoutMs -eq 0) 'rerunning the same process after a successful 13:02 offer cannot wait for an already claimed slot'
$beforeSetup=Plan '2026-12-04T13:01:59+08:00'
$afterSetup=Plan '2026-12-04T13:02:00+08:00'
Check ($beforeSetup.status -eq 'RUN' -and $afterSetup.status -eq 'NOT_RUN') 'setup crossing first eligibility must stop rather than sample a potentially claimed slot'
$noon=Plan '2026-12-04T12:00:00+08:00'
Check ($noon.status -eq 'NOT_RUN' -and $noon.timeoutMs -eq 0) '12:00 does not fail a 210-second wait before the next legal slot'
Check ($noon.nextRunAt.StartsWith('2026-12-04T13:00:00') -and $noon.eligibleAt.StartsWith('2026-12-04T13:02:00')) '12:00 reports the next run and eligible times'
Check ((Plan '2026-12-04T12:59:59+08:00').status -eq 'NOT_RUN') 'the sampling admission window has an explicit lower bound'
foreach($case in @(
 @('2026-12-04T13:00:00+08:00',165000),
 @('2026-12-04T13:01:59+08:00',46000),
 @('2026-12-04T13:01:59.999+08:00',45001)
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
 Check ($plan.status -eq 'RUN' -and $plan.timeoutMs -eq 165000) "all twelve shichen use the same bounded admission: $hour"
}
Write-Output "$passed wall-clock policy assertions passed."
