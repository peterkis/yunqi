# All geometry phases use the same lease for a given host, independent of worktree,
# clock mode and evidence directory. Windows retains the name until the last reader closes.
function Get-WindowVerificationLeaseDirectory {
 [IO.Path]::Combine([Environment]::GetFolderPath('LocalApplicationData'),'YunQi','window-verification')
}

function Get-WindowVerificationLeaseArguments {
 "--host-pid=$($windowWatchRun.processId)"
 "--watch-run=$($windowWatchRun.id)"
}

function Invoke-WithWindowVerificationLease([int]$ProcessId,[scriptblock]$Verify,[string]$EvidenceDirectory,[string]$ParentRunId) {
 if($ProcessId -le 0){throw 'A positive verification host PID is required'}
 $directory=Get-WindowVerificationLeaseDirectory
 $path=[IO.Path]::Combine($directory,"$ProcessId.lease")
 if($ParentRunId){
  # A delegated native child pins its parent's delete-on-close file as long as it can act.
  $reader=[IO.StreamReader]::new([IO.File]::Open($path,'Open','Read',([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)))
  try{
   $ticket=$reader.ReadToEnd() | ConvertFrom-Json
   if($ticket.processId -ne $ProcessId -or $ticket.runId -cne $ParentRunId -or $ticket.generation -cnotmatch '^[0-9a-f]{16}$'){
    throw "This verification run does not own PID $ProcessId."
   }
   $windowWatchRun=@{processId=$ProcessId;id=$ParentRunId}
   & $Verify
  }finally{$reader.Dispose()}
  return
 }
 $id=[guid]::NewGuid().ToString('N')
 $openingSlot=$false
 try{
  $null=[IO.Directory]::CreateDirectory($directory)
  $openingSlot=$true
  $handle=[IO.FileStream]::new($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,
   [IO.FileShare]::Read,4096,[IO.FileOptions]::DeleteOnClose)
 }catch{
  $cause=$_.Exception.GetBaseException()
  $code=$cause.HResult -band 0xffff
  # Windows can return access denied for an existing delete-pending file while
  # an admitted reader drains. A directory/permission error creating a new slot is a failure.
  $busy=$openingSlot -and ($code -in @(32,80,183,303) -or ($code -eq 5 -and [IO.File]::Exists($path)))
  $reason=if($busy){"The window verification slot for PID $ProcessId is occupied or closing. Concurrent admission refused."}
   else{"Could not acquire the window verification lease for PID $ProcessId. No verification started. $($cause.Message)"}
  $status=if($busy){'NOT_RUN'}else{'FAIL'}
  if($EvidenceDirectory){
   $receipt=[ordered]@{status=$status;processId=$ProcessId;runId=$id;reason=$reason;nativeError=$cause.Message}
   $file=Join-Path $EvidenceDirectory "window-verification-admission-$id.json"
   try{[IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($file),($receipt | ConvertTo-Json))}
   catch{throw [IO.IOException]::new("$reason Failed to record the refusal: $($_.Exception.Message)",$cause)}
  }
  throw [IO.IOException]::new("${status}: $reason",$cause)
 }
 try{
  $windowWatchRun=@{processId=$ProcessId;id=$id}
  # The counter is shared across processes on this boot. Issue it under exclusive
  # admission, before any asynchronous page work; a retained page cannot span a reboot.
  $ticket=[ordered]@{processId=$ProcessId;runId=$windowWatchRun.id;generation=[Diagnostics.Stopwatch]::GetTimestamp().ToString('x16')}
  $bytes=[Text.Encoding]::UTF8.GetBytes(($ticket | ConvertTo-Json -Compress))
  $handle.Write($bytes,0,$bytes.Length)
  $handle.Flush()
  & $Verify
 }finally{$handle.Dispose()}
}

function Write-WindowInputAdmission($Decision,[string]$EvidenceDirectory,$Run) {
 if(!$EvidenceDirectory){return}
 # Only an admitted holder publishes the shared receipt. Every pre-lease decision gets its own file.
 if($Run -and $Decision.status -eq 'ADMITTED'){
  $name='physical-input-isolation.json'
  $record=$Decision + @{processId=$Run.processId;runId=$Run.id}
 }else{
  $name='physical-input-isolation-'+[guid]::NewGuid().ToString('N')+'.json'
  $record=$Decision
 }
 $file=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath((Join-Path $EvidenceDirectory $name))
 [IO.File]::WriteAllText($file,($record | ConvertTo-Json))
}

function Complete-WindowInputPreflight($Decision,[string]$EvidenceDirectory,[switch]$DeferAdmittedEvidence) {
 if($DeferAdmittedEvidence -and $Decision.status -eq 'ADMITTED'){return $Decision}
 try{Write-WindowInputAdmission $Decision $EvidenceDirectory}catch{
  if($Decision.status -eq 'NOT_RUN'){throw "$($Decision.reason) Could not save the refusal. $($_.Exception.Message)"}
  throw
 }
 if($Decision.status -ne 'ADMITTED'){throw $Decision.reason}
}

function Get-WindowVerificationHost([int]$ProcessId,[string]$Executable,[int]$WaitMs=0,[switch]$SingleInstance) {
 if($Executable){$Executable=(Resolve-Path -LiteralPath $Executable -ErrorAction Stop).Path}
 $wait=[Diagnostics.Stopwatch]::StartNew()
 do{
  $targets=@(Get-Process -Name yunqi-sidebar -ErrorAction SilentlyContinue)
  if($SingleInstance -and $targets.Count -gt 1){throw 'This check requires a single sidebar in the isolated desktop'}
  if($ProcessId){$targets=@($targets | Where-Object Id -eq $ProcessId)}
  if($Executable){$targets=@($targets | Where-Object Path -eq $Executable)}
  if($targets.Count -or $wait.ElapsedMilliseconds -ge $WaitMs){break}
  Start-Sleep -Milliseconds 100
 }while($true)
 if($targets.Count -ne 1){throw 'Window verification requires one matching YunQi process'}
 $null=$targets[0].Handle
 $targets[0]
}

function Invoke-IsolatedWindowVerification([scriptblock]$Verify,[int]$ProcessId,[string]$ParentRunId,[string]$Executable,
 [int]$WaitMs=0,[switch]$SingleInstance) {
 if($ParentRunId -and $ProcessId -le 0){throw 'A delegated verification requires its selected PID'}
 $admission=& (Join-Path $PSScriptRoot 'require-isolated-input.ps1') -DeferAdmittedEvidence
 $target=Get-WindowVerificationHost $ProcessId $Executable $WaitMs -SingleInstance:$SingleInstance
 $checkWindow=$Verify
 try{
  Invoke-WithWindowVerificationLease $target.Id -ParentRunId $ParentRunId -EvidenceDirectory $env:YUNQI_TEST_EVIDENCE -Verify {
   if($target.HasExited){throw 'The selected verification host exited'}
   Write-WindowInputAdmission $admission $env:YUNQI_TEST_EVIDENCE $windowWatchRun
   & $checkWindow $target
  }
 }finally{$target.Dispose()}
}
