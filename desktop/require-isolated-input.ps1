# Read-only admission. Only a guest provisioned for this test can reach a physical input API.
param([switch]$DeferAdmittedEvidence)
$ErrorActionPreference='Stop'
if(!('YunQiVerification.IsolatedTestInput' -as [type])){
 Add-Type -Path (Join-Path $PSScriptRoot 'isolated-test-input.cs')
}
try{
 $container=[YunQiVerification.IsolatedTestInput]::Require()
 $decision=[ordered]@{status='ADMITTED';containerId=$container.ToString('D');sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId}
}catch{
 $reason=$_.Exception.GetBaseException().Message
 if(!$reason.StartsWith('NOT_RUN:')){$reason="NOT_RUN: cannot verify the input environment. $reason"}
 $decision=[ordered]@{status='NOT_RUN';reason=$reason}
}
if($DeferAdmittedEvidence -and $decision.status -eq 'ADMITTED'){return $decision}
if($env:YUNQI_TEST_EVIDENCE){
 $file=Join-Path $env:YUNQI_TEST_EVIDENCE 'physical-input-isolation.json'
 try{[IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($file),($decision|ConvertTo-Json))}catch{
  if($decision.status -eq 'NOT_RUN'){throw "$($decision.reason) Could not save the refusal. $($_.Exception.Message)"}
  throw
 }
}
if($decision.status -ne 'ADMITTED'){throw $decision.reason}
