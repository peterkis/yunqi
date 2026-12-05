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
  [AllowNull()][string]$ClockSource
 )
 $target=Get-NotchCareHour $Now
 $beijing=$target.beijing
 $hour=$target.hour
 $slotId=$target.claimWindow.slotId
 $slotKnown=$null -ne $CurrentSlot -and $CurrentSlot.id -is [string] -and
   $CurrentSlot.id -ceq $slotId -and $CurrentSlot.claimed -is [bool]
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
 $run=$systemClock -and $inWindow -and $enabledEarlier -and $slotKnown -and !$alreadyClaimed
 $next=$hour.AddHours($(if($oddHour){2}else{1}))
 $eligible=$target.eligible
 $captureDeadlineMs=$target.claimWindow.endsBeforeMs+5000
 $reason=if(!$systemClock){
  'Wall-clock acceptance requires the isolated host to confirm the system clock as its source.'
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
 }else{
  'The host confirmed earlier enablement and an unclaimed slot; begin sampling before the upcoming eligible window.'
 }
 [pscustomobject]@{
  status=$(if($run){'RUN'}else{'NOT_RUN'})
  now=$beijing.ToString('o')
  enabledHour=$(if($known){$EnabledHour}else{$null})
  clockSource=$ClockSource
  slotId=$slotId
  slotClaimed=$(if($slotKnown){$alreadyClaimed}else{$null})
  claimWindow=$(if($run){$target.claimWindow}else{$null})
  eligibleAt=$(if($run){$eligible.ToString('o')}else{$next.AddMinutes(2).ToString('o')})
  nextRunAt=$(if($run){$beijing.ToString('o')}else{$next.ToString('o')})
  # A claim can occur anywhere in the legal window. Allow five more seconds
  # for its committed frame to become visible; the claim timestamp is still checked.
  captureDeadlineMs=$(if($run){$captureDeadlineMs}else{$null})
  timeoutMs=$(if($run){[int]($captureDeadlineMs-$beijing.ToUnixTimeMilliseconds())}else{0})
  reason=$reason
 }
}

function Read-NotchCareFirstWallClockSample($PreparedPlan,[scriptblock]$ReadRegion) {
 if($PreparedPlan.status -ne 'RUN'){throw 'A native sample requires an admitted preparation plan'}
 $sample=& $ReadRegion
 if($null -eq $sample.Region -or $sample.SampledAt -isnot [DateTimeOffset]){throw 'Missing timestamped native region'}
 $slot=@{id=$PreparedPlan.slotId; claimed=$PreparedPlan.slotClaimed}
 $plan=Get-NotchCareWallClockPlan -Now $sample.SampledAt -EnabledHour $PreparedPlan.enabledHour -CurrentSlot $slot -ClockSource $PreparedPlan.clockSource
 $plan | Add-Member -NotePropertyMembers @{
  preparedAt=$PreparedPlan.now; firstSampleAt=$plan.now; processId=$PreparedPlan.processId
  hostSnapshot=$PreparedPlan.hostSnapshot; readinessError=$PreparedPlan.readinessError
 }
 if($plan.status -eq 'NOT_RUN'){
  $plan.reason="The first native region sample completed outside the prepared admission window. "+$plan.reason
  $plan.captureDeadlineMs=$PreparedPlan.captureDeadlineMs
 }
 [pscustomobject]@{Region=$sample.Region; Plan=$plan}
}
