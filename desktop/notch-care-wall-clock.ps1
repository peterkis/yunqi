# Pure admission policy for the ordinary Release wall-clock acceptance.
# All civil fields here belong to the test harness, using fixed UTC+08.
function Get-NotchCareWallClockPlan {
 param(
  [Parameter(Mandatory)][DateTimeOffset]$Now,
  [Parameter(Mandatory)][DateTimeOffset]$StartedAt
 )
 $offset=[TimeSpan]::FromHours(8)
 $beijing=$Now.ToOffset($offset)
 $hour=[DateTimeOffset]::new($beijing.Year,$beijing.Month,$beijing.Day,$beijing.Hour,0,0,$offset)
 $oddHour=$beijing.Hour % 2 -eq 1
 # Before minute two no ordinary clock run can have claimed this slot yet.
 # Later admission cannot tell a missed offer from this process's earlier claim.
 $inWindow=$oddHour -and $beijing.Minute -lt 2
 $startedEarlier=$StartedAt -lt $hour
 $run=$inWindow -and $startedEarlier
 $next=$hour.AddHours($(if($oddHour){2}else{1}))
 $eligible=$hour.AddMinutes(2)
 $reason=if(!$inWindow){
  'Start sampling during minutes 00 through 01 of an odd Beijing hour, before any claim is possible at minute 02; later runs may refer to an already claimed slot.'
 }elseif(!$startedEarlier){
  'The isolated process must start before this Beijing hour, with care enabled continuously; startup skips its current shichen.'
 }else{
  'Begin sampling before the upcoming eligible reminder window.'
 }
 [pscustomobject]@{
  status=$(if($run){'RUN'}else{'NOT_RUN'})
  now=$beijing.ToString('o')
  startedAt=$StartedAt.ToOffset($offset).ToString('o')
  eligibleAt=$(if($run){$eligible.ToString('o')}else{$next.AddMinutes(2).ToString('o')})
  nextRunAt=$(if($run){$beijing.ToString('o')}else{$next.ToString('o')})
  # Two native 15-second polls plus presentation slack after eligibility.
  timeoutMs=$(if($run){[int][Math]::Ceiling([Math]::Max(0,($eligible-$beijing).TotalMilliseconds)+45000)}else{0})
  reason=$reason
 }
}
