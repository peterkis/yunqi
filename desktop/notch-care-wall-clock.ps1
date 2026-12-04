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
 $inWindow=$oddHour -and $beijing.Minute -lt 6
 $startedEarlier=$StartedAt -lt $hour
 $run=$inWindow -and $startedEarlier
 $next=$hour.AddHours($(if($oddHour){2}else{1}))
 $eligible=$hour.AddMinutes(2)
 $reason=if(!$inWindow){
  'Run during minutes 00 through 05 of an odd Beijing hour; the reminder window is minutes 02 through 07.'
 }elseif(!$startedEarlier){
  'The isolated process must start before this Beijing hour, with care enabled continuously; startup skips its current shichen.'
 }else{
  'Sample the upcoming or current eligible reminder window.'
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
