# All geometry phases use the same lease for a given host, independent of worktree,
# clock mode and evidence directory. Windows retains the name until the last reader closes.
function Get-WindowVerificationLeaseDirectory {
 [IO.Path]::Combine([Environment]::GetFolderPath('LocalApplicationData'),'YunQi','window-verification')
}

function Get-WindowVerificationLeaseArguments {
 "--host-pid=$($windowWatchRun.processId)"
 "--watch-run=$($windowWatchRun.id)"
}

function Invoke-WithWindowVerificationLease([int]$ProcessId,[scriptblock]$Verify,[string]$EvidenceDirectory) {
 if($ProcessId -le 0){throw 'A positive verification host PID is required'}
 $directory=Get-WindowVerificationLeaseDirectory
 $path=[IO.Path]::Combine($directory,"$ProcessId.lease")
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
