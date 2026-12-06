# Read-only admission. Only a guest provisioned for this test can reach a physical input API.
param([switch]$DeferAdmittedEvidence)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'window-verification-lease.ps1')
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
Complete-WindowInputPreflight $decision $env:YUNQI_TEST_EVIDENCE -DeferAdmittedEvidence:$DeferAdmittedEvidence
