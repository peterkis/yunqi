# A public installed-WebView check owns the host until its native helpers, page and cleanup finish.
param([Parameter(Mandatory)][ValidateSet('verify-installed','verify-pin','verify-pin-return','verify-update-installed')][string]$Entry,
 [Parameter(Mandatory)][string]$EntryArgument,[int]$ProcessId,[switch]$Restored)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'window-verification-lease.ps1')
$holdExpanded=$Entry -eq 'verify-installed' -and $ProcessId -gt 0
$driveEntry={
 $node=(Get-Command node.exe -ErrorAction Stop).Source
 $ticket=@(Get-WindowVerificationLeaseArguments)
 $arguments=@((Join-Path $PSScriptRoot "$Entry.cjs"),$EntryArgument)
 if($Restored){$arguments+='--restored'}
 $arguments+=$ticket
 if($holdExpanded){
  # Confirm the exact page before the helper holds the selected window open.
  $env:YUNQI_TEST_DEBUG_ENDPOINT=$EntryArgument
  & $node (Join-Path $PSScriptRoot 'verify-window-geometry.cjs') check-owner @ticket
  if($LASTEXITCODE){throw "Could not verify the installed WebView for PID $ProcessId (exit $LASTEXITCODE)"}
  $helper=Join-Path (Split-Path $PSScriptRoot -Parent) 'native/verification/windows-normal-start.py'
  & python -u $helper --with-expanded-window $ProcessId $windowWatchRun.id $node @arguments
 }else{& $node @arguments}
 if($LASTEXITCODE){throw "$Entry failed (exit $LASTEXITCODE)"}
}
if($holdExpanded -or $Entry -in @('verify-pin','verify-pin-return')){
 Invoke-IsolatedWindowVerification -Verify $driveEntry -ProcessId $ProcessId -Executable $env:YUNQI_TEST_EXE -WaitMs 20000 -SingleInstance:($Entry -like 'verify-pin*')
}else{
 $application=Get-WindowVerificationHost $ProcessId $env:YUNQI_TEST_EXE 20000
 try{Invoke-WithWindowVerificationLease $application.Id $driveEntry -EvidenceDirectory $env:YUNQI_TEST_EVIDENCE}
 finally{$application.Dispose()}
}
