# Exercise only the admission, ticket and evidence paths. The three OS-facing
# phase bodies are never loaded or executed; the installed-page children are recorders.
$ErrorActionPreference='Stop'
$root=(New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('yunqi-verification-entries-'+[guid]::NewGuid().ToString('N')))).FullName
$fixture=(New-Item -ItemType Directory -Path (Join-Path $root 'fixture')).FullName
$previousEvidence=$env:YUNQI_TEST_EVIDENCE
$previousProfile=$env:LOCALAPPDATA
$oldExe=$env:YUNQI_TEST_EXE
$oldEndpoint=$env:YUNQI_TEST_DEBUG_ENDPOINT
function Check($ok,$message){if(!$ok){throw $message}}

# Same issuer and helpers; only the physical input environment and OS process
# lookup are substituted. All file sharing and delete-on-close behavior is real.
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'window-verification-lease.ps1') -Destination $fixture
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'window-verification-entry.ps1') -Destination $fixture
$fixtureLease=Join-Path $fixture 'window-verification-lease.ps1'
Add-Content -LiteralPath $fixtureLease -Value @'
function Get-WindowVerificationLeaseDirectory {Join-Path $env:LOCALAPPDATA 'YunQi/window-verification'}
function Get-WindowVerificationHost([int]$ProcessId){
 if($ProcessId -and $ProcessId -ne 42){throw 'Recorder cannot supply this PID'}
 $target=[pscustomobject]@{Id=42;HasExited=$false}
 $target | Add-Member ScriptMethod Dispose {}
 return $target
}
'@
[IO.File]::WriteAllText((Join-Path $fixture 'require-isolated-input.ps1'), @'
param([switch]$DeferAdmittedEvidence)
Complete-WindowInputPreflight $inputDecision $env:YUNQI_TEST_EVIDENCE -DeferAdmittedEvidence:$DeferAdmittedEvidence
'@)
. $fixtureLease
$inputDecision=[ordered]@{status='ADMITTED';containerId='recording';sessionId=7}
$actions=[Collections.Generic.List[string]]::new()

function Record-NativeEntry($selected){
 Check ($selected.Id -eq 42 -and $windowWatchRun.processId -eq 42) 'Native entry used the wrong host'
 $actions.Add($nativeEntry)
}
function Read-NativeEntry($name){
 $ast=[Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot "$name.ps1"),[ref]$null,[ref]$null)
 $call=$ast.EndBlock.Statements[-1].PipelineElements[0]
 Check ($call.GetCommandName() -ceq 'Invoke-IsolatedWindowVerification') "$name has no guarded native entry"
 # Reject any executable command outside the guard other than its known imports and path selection.
 $prelude=$ast.EndBlock.Statements | Select-Object -SkipLast 1
 foreach($statement in $prelude){
  foreach($cmd in $statement.FindAll({param($n) $n -is [Management.Automation.Language.CommandAst]},$true)){
   Check ($cmd.GetCommandName() -eq 'Join-Path' -or ($cmd.InvocationOperator -eq 'Dot' -and $cmd.Extent.Text -like '*window-verification-lease.ps1*')) "$name has an unguarded command"
  }
  Check (!$statement.Find({param($n) $n -is [Management.Automation.Language.InvokeMemberExpressionAst]},$true)) "$name has an unguarded native call"
 }
 $work=$call.CommandElements[-1]
 Check ($work -is [Management.Automation.Language.ScriptBlockExpressionAst]) "$name missing phase"
 $prefix=$call.Extent.Text.Substring(0,$work.Extent.StartOffset-$call.Extent.StartOffset)
 [scriptblock]::Create($prefix+'{param($selected) Record-NativeEntry $selected}')
}
function Recorded-InstalledEntry($name,[int]$hostId=0){
 function Get-Command([string]$Name){
  Check ($Name -ceq 'node.exe') "Unexpected command lookup $Name"
  [pscustomobject]@{Source='Record-Node'}
 }
 function Record-Node {
  $actions.Add([IO.Path]::GetFileName($args[0])+':'+$args[1])
  Check ($args -contains '--host-pid=42' -and $args -ccontains ("--watch-run="+$windowWatchRun.id)) 'Missing child ticket'
  $global:LASTEXITCODE=if($rejectPage){86}else{0}
 }
 function python {
  Check ($args[2] -ceq '--with-expanded-window' -and $args[3] -eq 42 -and $args[4] -ceq $windowWatchRun.id) 'Expanded helper lost its host/run binding'
  $actions.Add('expanded-helper')
  $global:LASTEXITCODE=0
 }
 & (Join-Path $fixture 'window-verification-entry.ps1') -Entry $name -EntryArgument 'recorded' -ProcessId $hostId
}
function ExpectRejection([scriptblock]$work,[string]$pattern){
 $caught=$null
 try{& $work}catch{$caught=$_.Exception.Message}
 Check ($caught -like $pattern) "Expected '$pattern', received '$caught'"
}
try{
 $env:YUNQI_TEST_EVIDENCE=$root
 $env:LOCALAPPDATA=$root
 $env:YUNQI_TEST_EXE=$null
 $exe=$null
 $native=@{}
 foreach($name in 'verify-floating','verify-pin-z','verify-edge-menu'){$native[$name]=Read-NativeEntry $name}
 $installed=@('verify-installed','verify-pin','verify-pin-return','verify-update-installed')
 $receipt=Join-Path $root 'physical-input-isolation.json'
 $rejectPage=$false
 Invoke-WithWindowVerificationLease 42 -EvidenceDirectory $root -Verify {
  $owner=$windowWatchRun.id
  Write-WindowInputAdmission $inputDecision $root $windowWatchRun
  $original=[IO.File]::ReadAllText($receipt)
  $VerificationHostId=0; $VerificationRunId=$null
  foreach($nativeEntry in $native.Keys){ExpectRejection $native[$nativeEntry] 'NOT_RUN:*PID 42*'}
  foreach($entry in $installed){ExpectRejection {Recorded-InstalledEntry $entry} 'NOT_RUN:*PID 42*'}
  ExpectRejection {Recorded-InstalledEntry 'verify-installed' 42} 'NOT_RUN:*PID 42*'
  Check ($actions.Count -eq 0) 'Competing entry issued a page, native or helper action'
  Check (@(Get-ChildItem -LiteralPath $root -Filter 'window-verification-admission-*.json').Count -eq 8) 'A competing entry did not obtain its own receipt'

  foreach($defer in $true,$false){
   $refused=@{status='NOT_RUN';reason='NOT_RUN: recorded isolation decision'}
   ExpectRejection {Complete-WindowInputPreflight $refused $root -DeferAdmittedEvidence:$defer} 'NOT_RUN: recorded*'
  }
  $refusals=@(Get-ChildItem -LiteralPath $root -Filter 'physical-input-isolation-*.json')
  Check ($refusals.Count -eq 2) 'Pre-lock refusals lack independent receipts'
  foreach($item in $refusals){Check (([IO.File]::ReadAllText($item.FullName) | ConvertFrom-Json).reason -ceq $refused.reason) 'Missing pre-lock refusal reason'}
  Check ([IO.File]::ReadAllText($receipt) -ceq $original) 'An independent preflight changed the live admission receipt'
  $VerificationHostId=42
  foreach($nativeEntry in $native.Keys){
   $VerificationRunId='stale'
   ExpectRejection $native[$nativeEntry] '*does not own PID 42*'
   $VerificationRunId=$owner
   & $native[$nativeEntry]
  }
  Check ($actions.Count -eq 3) 'Delegated native work did not run exactly once per matching ticket'
 }
 foreach($entry in $installed){Recorded-InstalledEntry $entry}
 $rejectPage=$true
 ExpectRejection {Recorded-InstalledEntry 'verify-installed' 42} '*Could not verify*'
 Check (!$actions.Contains('expanded-helper')) 'The expanded helper ran before confirming the page owner'
 $rejectPage=$false
 Recorded-InstalledEntry 'verify-installed' 42
 Check (($actions | Select-Object -Last 2) -join ',' -ceq 'verify-window-geometry.cjs:check-owner,expanded-helper') 'Owned expansion did not run after the page check'
 Check ($actions.Count -eq 10) 'Unexpected number of recorded actions'
 # Exercise the actual phase dispatcher with a page result and a native call counter.
 $geometry=[Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'verify-window-geometry.ps1'),[ref]$null,[ref]$null)
 $geometryCall=$geometry.EndBlock.Statements[-1].PipelineElements[0]
 Check ($geometryCall.GetCommandName() -ceq 'Invoke-WithWindowVerificationLease') 'Geometry phases must acquire a host lease'
 $body=$geometryCall.CommandElements[-1].ScriptBlock
 $allowed=@('Write-WindowInputAdmission','Invoke-NotchCareAcceptance','Ui','Invoke-GeometryPhase','InvokeCareUi')
 foreach($c in $body.FindAll({param($n) $n -is [Management.Automation.Language.CommandAst]},$true)){
  Check ($allowed -contains $c.GetCommandName()) 'Unexpected operation in recording dispatcher'
 }
 Check (!$body.Find({param($n) $n -is [Management.Automation.Language.InvokeMemberExpressionAst]},$true)) 'Unexpected native call in recording dispatcher'
 $dispatch=$body.GetScriptBlock()
 $out=$root; $inputAdmission=$inputDecision
 $phases=[Collections.Generic.List[string]]::new()
 function Ui($op){Check ($op -in @('check-owner','begin-run')) 'Expected page proof or registration'; if(!$matched){throw 'Recorded page PID differs'}}
 function Invoke-GeometryPhase {$phases.Add($Phase)}
 function InvokeCareUi($op){Check ($op -ceq 'end-run') 'Expected guarded cleanup'}
 function Invoke-NotchCareAcceptance {throw 'Unexpected care phase'}
 foreach($Phase in 'Legacy','Upgrade','Default','Restore','RestoreEdge','Colors','Notch'){
  $matched=$false
  ExpectRejection {Invoke-WithWindowVerificationLease 42 $dispatch} '*Recorded page PID differs*'
  Check (!$phases.Contains($Phase)) "Native phase entered after a mismatched page: $Phase"
  $matched=$true
  Invoke-WithWindowVerificationLease 42 $dispatch
  Check ($phases.Contains($Phase)) "Owned native phase did not enter: $Phase"
 }
 Check ($phases.Count -eq 7) 'Native phase crossed its ownership boundary'
 Write-Output 'PASS 7 non-care geometry phases each rejected a foreign page before native work and entered once on a matching page'
 # The optional expanded-window helper uses a real read handle, even if the issuer exits.
 # Its test process imports only the ticket reader and exchanges temporary marker files.
 $source=Join-Path (Split-Path $PSScriptRoot -Parent) 'native/verification'
 $pyRecorder=Join-Path $root 'record_ticket.py'
 [IO.File]::WriteAllText($pyRecorder,@'
import sys
import time
from pathlib import Path

source, folder, run_id = sys.argv[1:]
sys.path.insert(0, source)
from windows_verification_ticket import hold_window_ticket

root = Path(folder)
try:
    with hold_window_ticket(42, run_id):
        with (root / "python-entered").open("x") as receipt:
            receipt.write(run_id)
        end = time.monotonic() + 15
        while not (root / "python-finish").exists():
            if time.monotonic() >= end:
                raise TimeoutError("recording deadline")
            time.sleep(0.01)
except ValueError as error:
    print(error)
    sys.exit(86)
'@)
 $pythonPin=@{}
 $entered=Join-Path $root 'python-entered'
 try{
  Invoke-WithWindowVerificationLease 42 -Verify {
   $pythonPin.id=$windowWatchRun.id
   $argsLine='-B "{0}" "{1}" "{2}" {3}' -f $pyRecorder,$source,$root,$windowWatchRun.id
   $pythonPin.child=Start-Process -FilePath (Get-Command python.exe).Source -ArgumentList $argsLine -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $root 'python-reader.log')
   $null=$pythonPin.child.Handle
   $wait=[Diagnostics.Stopwatch]::StartNew()
   while(!(Test-Path -LiteralPath $entered) -and !$pythonPin.child.HasExited -and $wait.ElapsedMilliseconds -lt 12000){Start-Sleep -Milliseconds 20}
   Check ((Test-Path -LiteralPath $entered) -and [IO.File]::ReadAllText($entered) -ceq $windowWatchRun.id) 'Python did not enter the matching host ticket'
  }
  ExpectRejection {Invoke-WithWindowVerificationLease 42 {throw 'Competitor entered'}} 'NOT_RUN:*42*'
 }finally{
  [IO.File]::WriteAllText((Join-Path $root 'python-finish'),'done')
  if($pythonPin.child){
   try{
    if(!$pythonPin.child.WaitForExit(3000)){$pythonPin.child.Kill();throw 'Python ticket reader failed to exit'}
    Check ($pythonPin.child.ExitCode -eq 0) 'Python reader did not finish normally'
   }finally{$pythonPin.child.Dispose()}
  }
 }
 Invoke-WithWindowVerificationLease 42 {
  & python.exe -B $pyRecorder $source $root $pythonPin.id > (Join-Path $root 'python-stale.log')
  Check ($LASTEXITCODE -eq 86) 'A stale Python child reached its recorded action'
 }
 Write-Output 'PASS the expanded-window ticket reader held the host after issuer exit and refused an old run'
 Write-Output 'PASS 8 overlapping public entry calls performed zero actions; stale nested tickets refused; 3 matching native children entered'
 Write-Output 'PASS 2 independent pre-lock refusals preserved the active receipt byte-for-byte; PID-confirmed expansion and failure release passed'
 Write-Output "Recording evidence: $root"
}finally{
 $env:YUNQI_TEST_EVIDENCE=$previousEvidence; $env:LOCALAPPDATA=$previousProfile
 $env:YUNQI_TEST_EXE=$oldExe; $env:YUNQI_TEST_DEBUG_ENDPOINT=$oldEndpoint
}
