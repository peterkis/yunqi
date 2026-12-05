# Admission policy for the ordinary Release wall-clock acceptance.
# EnabledHour is the owner's actual Schedule.enable boundary, never process creation.
# All civil fields here belong to the test harness, using fixed UTC+08.
function Test-NotchCareSnapshotOwner($Snapshot,[int]$ProcessId) {
 $reported=$Snapshot.processId
 return ($ProcessId -gt 0 -and ($reported -is [int] -or $reported -is [long]) -and $reported -eq $ProcessId)
}

function Get-NotchCareHour([DateTimeOffset]$Time) {
 $offset=[TimeSpan]::FromHours(8)
 $beijing=$Time.ToOffset($offset)
 $hour=[DateTimeOffset]::new($beijing.Year,$beijing.Month,$beijing.Day,$beijing.Hour,0,0,$offset)
 $eligible=$hour.AddMinutes(2)
 [pscustomobject]@{
  beijing=$beijing
  hour=$hour
  eligible=$eligible
  claimWindow=[pscustomobject]@{
   slotId=$hour.ToString("yyyy-MM-dd'T'HH",[Globalization.CultureInfo]::InvariantCulture)
   startsAtMs=$eligible.ToUnixTimeMilliseconds()
   endsBeforeMs=$hour.AddMinutes(8).ToUnixTimeMilliseconds()
  }
 }
}

function Get-NotchCareWallClockPlan {
 param(
  [Parameter(Mandatory)][DateTimeOffset]$Now,
  [AllowNull()][string]$EnabledHour,
  [AllowNull()][object]$CurrentSlot,
  [AllowNull()][string]$ClockSource,
  [AllowNull()][object]$PreparedPlan,
  [long]$BudgetLimitMs=[int]::MaxValue
 )
 $observed=Get-NotchCareHour $Now
 $beijing=$observed.beijing
 $hour=$observed.hour
 $observedId=$observed.claimWindow.slotId
 if($null -ne $PreparedPlan){
  if($PreparedPlan.status -ne 'RUN'){throw 'A recheck requires an admitted preparation plan'}
  $window=$PreparedPlan.claimWindow
  $captureDeadlineMs=$PreparedPlan.captureDeadlineMs
  $preparedAt=$PreparedPlan.preparedAt
 }else{
  $window=$observed.claimWindow
  $captureDeadlineMs=$window.endsBeforeMs+5000
  $preparedAt=$beijing.ToString('o')
 }
 $sameSlot=$observedId -ceq $window.slotId
 $slotKnown=$null -ne $CurrentSlot -and $CurrentSlot.id -is [string] -and
   $CurrentSlot.id -ceq $observedId -and $CurrentSlot.claimed -is [bool]
 $alreadyClaimed=$slotKnown -and $CurrentSlot.claimed
 $systemClock=$ClockSource -ceq 'system'
 $enabled=[DateTimeOffset]::MinValue
 $known=[DateTimeOffset]::TryParseExact("${EnabledHour}:00:00+08:00", "yyyy-MM-dd'T'HH:mm:sszzz",
   [Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::None,[ref]$enabled)
 $oddHour=$beijing.Hour % 2 -eq 1
 # Sample before the normal offer window and check the host's claim ledger
 # too: an earlier visit to this hour may have already delivered its offer.
 $inWindow=$oddHour -and $beijing.Minute -lt 2
 $enabledEarlier=$known -and $enabled -lt $hour
 $canStartNow=$systemClock -and $inWindow -and $enabledEarlier -and $slotKnown -and !$alreadyClaimed
 $remaining=[Math]::Min($BudgetLimitMs,$captureDeadlineMs-$beijing.ToUnixTimeMilliseconds())
 $run=$sameSlot -and $canStartNow -and $remaining -gt 0
 $next=$hour.AddHours($(if($oddHour){2}else{1}))
 $nextEligibleAt=$(if($canStartNow){$observed.eligible}else{$next.AddMinutes(2)}).ToString('o')
 $reason=if(!$systemClock){
  'Wall-clock acceptance requires the isolated host to confirm the system clock as its source.'
 }elseif(!$sameSlot){
  "This attempt was prepared for Beijing shichen $($window.slotId). The observed shichen is $observedId."
 }elseif(!$known){
  'The host has not confirmed the scheduler enable boundary; process creation is not readiness evidence.'
 }elseif(!$inWindow){
  'Start sampling during minutes 00 through 01 of an odd Beijing hour, before the normal offer window.'
 }elseif(!$enabledEarlier){
  'The native scheduler must have been enabled before this Beijing hour; enabling or correcting the clock in this hour skips its current shichen.'
 }elseif(!$slotKnown){
  'The host snapshot must report whether this exact Beijing date and hour has already been claimed.'
 }elseif($alreadyClaimed){
  'The isolated process has already claimed this Beijing shichen. Wait for the next shichen.'
 }elseif($remaining -le 0){
  'The original capture budget has elapsed.'
 }else{
  'The host confirmed earlier enablement and an unclaimed slot; begin sampling before the upcoming eligible window.'
 }
 [pscustomobject]@{
  status=$(if($run){'RUN'}else{'NOT_RUN'})
  now=$beijing.ToString('o')
  preparedAt=$(if($run -or $null -ne $PreparedPlan){$preparedAt}else{$null})
  enabledHour=$(if($known){$EnabledHour}else{$null})
  clockSource=$ClockSource
  slotId=$window.slotId
  observedSlotId=$observedId
  slotClaimed=$(if($sameSlot -and $slotKnown){$alreadyClaimed}else{$null})
  preparedWindow=$(if($run -or $null -ne $PreparedPlan){$window}else{$null})
  claimWindow=$(if($run){$window}else{$null})
  eligibleAt=$(if($PreparedPlan){$PreparedPlan.eligibleAt}else{$nextEligibleAt})
  nextRunAt=$(if($canStartNow){$beijing.ToString('o')}else{$next.ToString('o')})
  nextEligibleAt=$nextEligibleAt
  # A claim can occur anywhere in the legal window. Allow five more seconds
  # for its committed frame to become visible; the claim timestamp is still checked.
  captureDeadlineMs=$(if($run -or $null -ne $PreparedPlan){$captureDeadlineMs}else{$null})
  timeoutMs=$(if($run){[int]$remaining}else{0})
  reason=$reason
 }
}

function Get-NotchCareRunBudget([hashtable]$Run) {
 if($null -eq $Run -or $null -eq $Run['initialPlan']){return [int]::MaxValue}
 [Math]::Max(0L,$Run.initialPlan.timeoutMs-$Run.stopwatch.ElapsedMilliseconds)
}

function Update-NotchCareWallClockPreparation {
 param([hashtable]$Run,[int]$ProcessId,[string]$SnapshotPath,[scriptblock]$ReadSnapshot,
  [scriptblock]$ReadTime={ [DateTimeOffset]::Now })
 $initial=$Run['initialPlan']
 $snapshot=$null; $readinessError=$null
 $readiness=@{EnabledHour=$null; CurrentSlot=$null; ClockSource=$null}
 try{
  $snapshot=& $ReadSnapshot $SnapshotPath
  if(($initial -and $initial.processId -ne $ProcessId) -or !(Test-NotchCareSnapshotOwner $snapshot $ProcessId)){
   throw 'The debug endpoint does not belong to the isolated process.'
  }
  $readiness=@{EnabledHour=$snapshot.enabledHour; CurrentSlot=$snapshot.currentSlot; ClockSource=$snapshot.clockSource}
 }catch{$readinessError=$_.Exception.Message; $snapshot=$null}
 if($null -eq $initial){$Run.stopwatch=[Diagnostics.Stopwatch]::StartNew()}
 $plan=Get-NotchCareWallClockPlan -Now (& $ReadTime) @readiness -PreparedPlan $initial -BudgetLimitMs (Get-NotchCareRunBudget $Run)
 $plan | Add-Member -NotePropertyMembers @{
  processId=$(if($initial){$initial.processId}else{$ProcessId}); hostSnapshot=$SnapshotPath; readinessError=$readinessError
  preparedHostSnapshot=$(if($initial){$initial.hostSnapshot}elseif($plan.status -eq 'RUN'){$SnapshotPath}else{$null})
  recheckedAt=$(if($initial){$plan.now}else{$null}); firstSampleAt=$null
 }
 if($null -eq $initial -and $plan.status -eq 'RUN'){$Run.initialPlan=$plan}
 $Run.plan=$plan
 $Run.snapshot=$snapshot
}

function Read-NotchCareFirstWallClockSample($PreparedPlan,[scriptblock]$ReadRegion,[hashtable]$Run) {
 if($PreparedPlan.status -ne 'RUN'){throw 'A native sample requires an admitted preparation plan'}
 $sample=& $ReadRegion
 if($null -eq $sample.Region -or $sample.SampledAt -isnot [DateTimeOffset]){throw 'Missing timestamped native region'}
 $slot=@{id=$PreparedPlan.slotId; claimed=$PreparedPlan.slotClaimed}
 $plan=Get-NotchCareWallClockPlan -Now $sample.SampledAt -EnabledHour $PreparedPlan.enabledHour -CurrentSlot $slot -ClockSource $PreparedPlan.clockSource -PreparedPlan $PreparedPlan -BudgetLimitMs (Get-NotchCareRunBudget $Run)
 $plan | Add-Member -NotePropertyMembers @{
  recheckedAt=$PreparedPlan.recheckedAt; firstSampleAt=$plan.now; processId=$PreparedPlan.processId
  preparedHostSnapshot=$PreparedPlan.preparedHostSnapshot
  hostSnapshot=$PreparedPlan.hostSnapshot; readinessError=$PreparedPlan.readinessError
 }
 if($plan.status -eq 'NOT_RUN'){
  $plan.reason="The first native region sample did not qualify for the prepared window. "+$plan.reason
 }
 [pscustomobject]@{Region=$sample.Region; Plan=$plan}
}
