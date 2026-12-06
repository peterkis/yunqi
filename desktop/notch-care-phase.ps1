function SetCareWallClockBudget {
  $snapshotPath=Join-Path $out ('care-readiness-'+[guid]::NewGuid().ToString('N')+'.json')
  Update-NotchCareWallClockPreparation -Run $careWallClockRun -ProcessId $careProcessId -SnapshotPath $snapshotPath -ReadSnapshot {param($path) ReadCareSnapshot $path}
}

function Invoke-NotchCareAcceptance {
 if($UseWallClock){
  $careWallClockRun=@{}
  $carePlanPath=Join-Path $out 'care-wall-clock-plan.json'
  # Read readiness without moving the window; unknown host evidence is NOT_RUN.
  SetCareWallClockBudget
  Write-NotchCarePlanRecord $careWallClockRun.plan $carePlanPath -Preparation
  if($careWallClockRun.plan.status -eq 'NOT_RUN'){
    Write-Output "NOT_RUN NotchCare -UseWallClock: $($careWallClockRun.plan.reason) Next run: $($careWallClockRun.plan.nextRunAt)"
    return
  }
 }else{
  $snapshotPath=Join-Path $out ('care-readiness-'+[guid]::NewGuid().ToString('N')+'.json')
  try{
    $snapshot=ReadOwnedCareSnapshot $snapshotPath
  }
  catch{
    if($_.Exception.Data['NotchCareUiExitCode'] -notin @(86,87)){throw}
    Write-Output "NOT_RUN NotchCare: $($_.Exception.Message)"
    return
  }
  if($snapshot.clockSource -cne 'file'){
    Write-Output 'NOT_RUN NotchCare: controlled acceptance requires the isolated host to confirm its file clock.'
    return
  }
 }
 Invoke-NotchCareRun {Invoke-NotchCarePhase}
}

# One owner records the outcome, releases resources, restores the panel, then ends the run.
# Returning early from the phase or sampler still reaches the same finalization.
function Invoke-NotchCareRun([scriptblock]$Verify) {
 $verificationError=$null
 try{& $Verify}catch{
  $exception=$_.Exception
  if(!$UseWallClock -or !(Stop-NotchCareUnownedPreparation $careWallClockRun $exception.Data['NotchCareUiExitCode'] 'verification' $exception.Message)){
   $verificationError=$exception.Message
   if($UseWallClock){$careWallClockRun.plan=New-NotchCareCaptureFailure $careWallClockRun.plan $exception}
  }
 }finally{
  $restore=$null
  if($windowWatchRun.mayHaveChanged){$restore={InvokeCareUi expand '' 6000}}
  $finish=$null
  if($windowWatchRun.begun){$finish={InvokeCareUi end-run '' 5000}}
  if($UseWallClock){
   $plan=$careWallClockRun.plan
   Write-NotchCarePlanRecord $plan $carePlanPath -RestorePanel $restore -RestoreOnSuccess:([bool]$restore) `
    -Cleanup {Close-NotchCareResources} -Finish $finish -VerificationError $verificationError
   if($plan.status -eq 'NOT_RUN'){Write-Output "NOT_RUN NotchCare -UseWallClock: $($plan.reason) Next run: $($plan.nextRunAt)"}
  }else{
   $errors=[Collections.Generic.List[string]]::new()
   if($verificationError){$errors.Add($verificationError)}
   try{Close-NotchCareResources}catch{$errors.Add("cleanup FAIL. $($_.Exception.Message)")}
   if($errors.Count -and $restore){
    try{& $restore}catch{if($_.Exception.Data['NotchCareUiExitCode'] -ne 86){$errors.Add("restore FAIL. $($_.Exception.Message)")}}
   }
   if($finish){try{& $finish}catch{$errors.Add($_.Exception.Message)}}
   if($errors.Count){throw ($errors -join ' | ')}
  }
 }
}

function Invoke-NotchCarePhase {
  $windowWatchRun.begun=$true
  Ui begin-run
  # Readiness can reopen a collapsed panel. A missing acknowledgement can follow a real window change.
  $windowWatchRun.mayHaveChanged=$true
  Ui care-ready
  . $selectGeometryWindow
  $panel=Bounds
  $screen=[Windows.Forms.Screen]::FromHandle($hwnd).Bounds
  $center=$screen.Left+[int]($screen.Width/2)
  $evidence=(Resolve-Path -LiteralPath $out).Path
  if(!$UseWallClock){
    $clock=(Resolve-Path -LiteralPath $env:YUNQI_TEST_CARE_CLOCK).Path
    if([IO.Path]::GetDirectoryName($clock) -ne $evidence -or [IO.Path]::GetFileName($clock) -ne 'care-clock.txt'){
      throw 'The isolated care clock must be care-clock.txt in YUNQI_TEST_EVIDENCE'
    }
  }
  $back=New-Object InputBackdrop
  $windowWatchRun.backdrop=$back
  $back.FormBorderStyle='None'
  $back.StartPosition='Manual'
  $back.ShowInTaskbar=$false
  $back.BackColor=$brightBg
  $back.Bounds=[Drawing.Rectangle]::new($center-(Px 250),$screen.Top,(Px 500),(Px 110))
  function SetCareClock([string]$time){
    $epoch=[DateTimeOffset]::Parse($time).ToUnixTimeMilliseconds()
    [IO.File]::WriteAllText($clock,[string]$epoch)
  }
  Ui standard-motion
  MovePointer ($center+(Px 230)) ($screen.Top+(Px 110))
  Ui collapse
  RequireNotch compact
  $canvas=Bounds
  $back.Show()
  [Windows.Forms.Application]::DoEvents()
  [Probe]::PlaceBeneath($back.Handle,$hwnd)
  $windowWatchRun.observers=$true
  Ui watch-viewport
  RequirePassThrough $back $center ($canvas.T+(Px 70)) 'initial care backdrop receives real clicks'
  # Activating a topmost backdrop raises it. Put it back beneath the notch
  # without changing the foreground owner before sampling the presentation.
  [Probe]::PlaceBeneath($back.Handle,$hwnd)
  Require ([Probe]::Hit($center,$canvas.T+(Px 4)) -eq $hwnd) 'the starting notch is above the backdrop'
  $foreground=[Probe]::GetForegroundWindow()
  # NativeCareFrames rechecks readiness after setup, before sampling can begin.
  NativeCareFrames '2026-12-04T11:03:00+08:00'
  if($UseWallClock -and $careWallClockRun.plan.status -eq 'NOT_RUN'){return}
  Ui care-settled
  Require ([Probe]::GetForegroundWindow() -eq $foreground) 'automatic care does not activate the notch'
  Require ([Probe]::Hit($center+(Px 140),$canvas.T+(Px 18)) -eq $hwnd) 'the widened black body participates in hit testing'
  $bmp=[Drawing.Bitmap]::new($canvas.W,(Px 46))
  $graphics=[Drawing.Graphics]::FromImage($bmp)
  try {
    $graphics.CopyFromScreen($canvas.L,$canvas.T,0,0,$bmp.Size)
    $bmp.Save((Join-Path $out 'care-reading.png'))
  }finally{$graphics.Dispose();$bmp.Dispose()}
  $shadow=[Probe]::Shadow($proc.Id)
  Require ($shadow -eq [IntPtr]::Zero -or ![Probe]::IsWindowVisible($shadow)) 'care has no visible native shadow'
  Start-Sleep -Seconds 7
  Ui care-settled
  Require $true 'hover holds care beyond the automatic reading time'
  RequirePassThrough $back $center ($canvas.T+(Px 44)) 'transparent area beneath the care body passes real clicks'
  [Probe]::PlaceBeneath($back.Handle,$hwnd)
  MovePointer $center ($canvas.T+(Px 88))
  RequireNotch compact
  RequirePassThrough $back ($center+(Px 140)) ($canvas.T+(Px 18)) 'widened sides release hit testing after care'

  if($UseWallClock){
    Ui check-viewport
    return
  }
  [Probe]::PlaceBeneath($back.Handle,$hwnd)
  SetCareClock '2026-12-04T13:03:00+08:00'
  # The preceding click left the pointer inside the future widened row.
  Start-Sleep -Milliseconds 16000
  RequireNotch compact
  Require $true 'care waits while the pointer occupies the future widened row'
  MovePointer $center ($canvas.T+(Px 88))
  Ui care-settled
  Ui check-viewport
  $ear=$center+(Px 188)
  Require ([Probe]::Hit($ear,$canvas.T+(Px 1)) -eq $hwnd) 'the visible care ear receives input'
  Require ([Probe]::ClickWindow($hwnd,$ear,($canvas.T+(Px 1)))) 'the care ear still owns the click point'
  Ui restored
  $restored=Bounds
  Require ($restored.L -eq $panel.L -and $restored.T -eq $panel.T -and $restored.W -eq $panel.W -and $restored.H -eq $panel.H) 'care activation restores the original panel bounds'
}
