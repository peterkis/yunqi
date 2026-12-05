function WriteCareWallClockPlan($plan,[switch]$RestorePanel,[switch]$Preparation,[scriptblock]$Cleanup,[string]$VerificationError){
  $restore=$null
  if($RestorePanel){$restore={InvokeCareUi expand '' 6000}}
  Write-NotchCarePlanRecord $plan $carePlanPath -Preparation:$Preparation -RestorePanel $restore -Cleanup $Cleanup -VerificationError $VerificationError
  if($plan.status -eq 'NOT_RUN'){
    $reason=if($plan.readinessError){$plan.readinessError}else{$plan.reason}
    Write-Output "NOT_RUN NotchCare -UseWallClock: $reason Next run: $($plan.nextRunAt); eligible: $($plan.nextEligibleAt)"
  }
}

function NativeCareFrames([string]$time){
  $bmp=$null
  $graphics=$null
  $frames=[Collections.Generic.List[object]]::new()
  $captures=[Collections.Generic.List[Drawing.Bitmap]]::new()
  $lastWidth=0
  $watcher=$null
  $capturePlan=$null
  $verificationError=$null
  $watchAttempted=$false
  try {
    $resultPath=Join-Path $out ('care-native-terminal-'+[guid]::NewGuid().ToString('N')+'.json')
    $requestPath=Join-Path $out 'care-native-request.json'
    $baselinePath=Join-Path $out ('care-native-baseline-'+[guid]::NewGuid().ToString('N')+'.json')
    $initial=[Probe]::RegionBounds($hwnd)
    $bmp=[Drawing.Bitmap]::new($canvas.W,(Px 46))
    $graphics=[Drawing.Graphics]::FromImage($bmp)
    $watchAttempted=$true
    InvokeCareUi care-watch '' 5000
    # Recheck actual readiness and admission after all interactive preparation.
    if($UseWallClock){
      SetCareWallClockBudget -RestorePanel
      $baseline=$careWallClockRun.snapshot
      $targetPlan=$careWallClockRun.initialPlan
      $claimWindow=$targetPlan.claimWindow
      $clockSource=$careWallClockRun.plan.clockSource
      # This total budget and stopwatch both start at the initial preparation.
      $captureTimeout=$targetPlan.timeoutMs
      $captureDeadlineMs=$targetPlan.captureDeadlineMs
      $start=$careWallClockRun.stopwatch
      $baseline | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $baselinePath
    }else{
      $baseline=ReadOwnedCareSnapshot $baselinePath
      $claimWindow=(Get-NotchCareHour ([DateTimeOffset]::Parse($time))).claimWindow
      $clockSource='file'
      $captureTimeout=23000
    }
    Require ($baseline.processId -eq $proc.Id -and $baseline.clockSource -ceq $clockSource -and !$baseline.claimed -and $null -ne $baseline.frame -and
      $baseline.frame.commit -eq $true -and $baseline.frame.settledCompact -eq $true) 'sampling begins at the owner-confirmed compact frame'
    $request=@{baselineEpoch=$baseline.frame.epoch; baselineSnapshot=$baselinePath; processId=$proc.Id;
      claimWindow=$claimWindow; clockSource=$clockSource; timeoutMs=$captureTimeout; resultPath=$resultPath}
    if($UseWallClock){
      $request.captureDeadlineMs=$captureDeadlineMs
      $remaining=$captureDeadlineMs-[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      $request.timeoutMs=[Math]::Max(0L,[Math]::Min($captureTimeout-$start.ElapsedMilliseconds,$remaining))
    }
    $request | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $requestPath -Encoding UTF8
    $arguments='"{0}" care-native-settled "{1}"' -f (Join-Path $PSScriptRoot 'verify-window-geometry.cjs'),$requestPath
    $watcher=Start-Process -FilePath (Get-Command node.exe -ErrorAction Stop).Source -ArgumentList $arguments -PassThru -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $out 'care-native-watcher.log') -RedirectStandardError (Join-Path $out 'care-native-watcher.err.log')
    if($null -eq $watcher){throw 'The native terminal watcher did not start'}
    if(!$UseWallClock){
      $start=[Diagnostics.Stopwatch]::StartNew()
      SetCareClock $time
    }
    while($true){
      # Wall-clock runs must record their first real region even if the
      # watcher already published or exited while the observer was starting.
      if(!$UseWallClock -or $frames.Count -gt 0){
        $published=Test-Path -LiteralPath $resultPath
        $terminalAtMs=$start.ElapsedMilliseconds
        if($published -and !$UseWallClock){break}
        if($terminalAtMs -ge $captureTimeout -or ($UseWallClock -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $captureDeadlineMs)){
          throw 'No accepted native care terminal evidence arrived before the deadline'
        }
        if($published){break}
      }
      if($UseWallClock -and $frames.Count -eq 0){
        $first=Read-NotchCareFirstWallClockSample $careWallClockRun.plan { [Probe]::ReadTimedRegion($hwnd) } -Run $careWallClockRun
        $frame=$first.Region
        $capturePlan=$first.Plan
        $careWallClockRun.plan=$capturePlan
        Write-NotchCarePendingCleanup $capturePlan $carePlanPath
      }else{$frame=[Probe]::RegionBounds($hwnd)}
      $sample=[pscustomobject]@{milliseconds=$start.ElapsedMilliseconds; left=$frame.L; right=$frame.R; width=$frame.W; top=$frame.T; height=$frame.H}
      if($capturePlan -and $frames.Count -eq 0){$sample | Add-Member -NotePropertyName sampledAt -NotePropertyValue $capturePlan.firstSampleAt}
      $frames.Add($sample)
      Assert-NotchCareSample $sample $initial $canvas.W
      if($capturePlan -and $capturePlan.status -eq 'NOT_RUN'){return}
      $r=Bounds
      if($r.L -ne $canvas.L -or $r.T -ne $canvas.T -or $r.W -ne $canvas.W -or $r.H -ne $canvas.H){
        throw 'The native care canvas moved or resized'
      }
      if(Test-Path -LiteralPath $resultPath){continue}
      if($frame.W -ne $lastWidth){
        if($captures.Count -lt 75){
          # Saving PNGs can block past the live notice lifetime.
          $graphics.CopyFromScreen($canvas.L,$canvas.T,0,0,$bmp.Size)
          $captures.Add($bmp.Clone())
        }
        $lastWidth=$frame.W
      }
      if($watcher.HasExited){
        if(Test-Path -LiteralPath $resultPath){continue}
        throw 'The native terminal watcher ended without a fresh accepted care commit; see care-native-watcher.err.log'
      }
      if(Test-Path -LiteralPath $resultPath){continue}
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 8
    }
    $terminal=ReadCareEvidence $resultPath
    Require ((Test-NotchCareTerminal $terminal $proc.Id $baseline.frame.epoch) -and $terminal.clockSource -ceq $clockSource -and
      $terminal.activeClaim.slotId -ceq $claimWindow.slotId -and $terminal.activeClaim.localTime -is [string]) 'the host accepted a fresh terminal care frame'
    # Hold this offer before the exact raster check, CDP confirmation and PNG writes.
    $hoverY=$canvas.T+(Px 18)
    $hoverRequestedMs=$start.ElapsedMilliseconds
    MovePointer $center $hoverY
    $cursor=[Probe]::Cursor()
    Require ($cursor.X -eq $center -and $cursor.Y -eq $hoverY -and [Probe]::Hit($cursor.X,$cursor.Y) -eq $hwnd) 'real pointer is over the care body'
    InvokeCareUi care-hovered '' (Get-NotchCareGeometryTimeout $terminalAtMs $start.ElapsedMilliseconds 5000)
    $coordinates=[double[]]@($terminal.frame.shape.points | ForEach-Object {$_[0]; $_[1]})
    $raster=[NotchCareRaster]::VerifyWindow($hwnd,$coordinates,$terminal.frame.shape.width)
    $confirmationPath=Join-Path $out ('care-confirmed-'+[guid]::NewGuid().ToString('N')+'.json')
    $confirmationRequest=Join-Path $out 'care-confirm-request.json'
    $snapshotTimeout=Get-NotchCareGeometryTimeout $terminalAtMs $start.ElapsedMilliseconds 2500
    @{baselineEpoch=$baseline.frame.epoch; processId=$proc.Id; epoch=$terminal.frame.epoch;
      sequence=$terminal.frame.sequence; claimWindow=$claimWindow; clockSource=$clockSource; claimLocalTime=$terminal.activeClaim.localTime;
      resultPath=$confirmationPath; timeoutMs=$snapshotTimeout} | ConvertTo-Json -Depth 4 |
      Set-Content -LiteralPath $confirmationRequest -Encoding UTF8
    InvokeCareUi care-confirm $confirmationRequest (Get-NotchCareGeometryTimeout $terminalAtMs $start.ElapsedMilliseconds 5000)
    $confirmed=ReadCareEvidence $confirmationPath
    Require ((Test-NotchCareTerminal $confirmed $proc.Id $baseline.frame.epoch) -and $confirmed.clockSource -ceq $clockSource -and
      $confirmed.frame.epoch -eq $terminal.frame.epoch -and $confirmed.frame.sequence -eq $terminal.frame.sequence -and
      $confirmed.activeClaim.slotId -ceq $claimWindow.slotId -and
      $confirmed.activeClaim.localTime -ceq $terminal.activeClaim.localTime) 'the same accepted care frame is current after raster verification'
    $confirmedMs=$start.ElapsedMilliseconds
    $null=Get-NotchCareGeometryTimeout $terminalAtMs $confirmedMs
    @{host=$confirmed; signal=$resultPath; confirmation=$confirmationPath; claimWindow=$claimWindow; dpi=$dpi; raster=$raster;
      terminalAtMs=$terminalAtMs; hoverRequestedMs=$hoverRequestedMs; confirmedMs=$confirmedMs} | ConvertTo-Json -Depth 10 |
      Set-Content -LiteralPath (Join-Path $out 'care-terminal-geometry.json')
    Require $true 'the real native region exactly matches the accepted terminal raster'
    $widths=@($frames | Select-Object -ExpandProperty width -Unique)
    Require ($widths.Count -gt 2) 'several intermediate widths reach the desktop'
    Require $true 'all sampled regions preserve top, height, and center'
  }catch{
    $verificationError=$_.Exception.Message
    if($UseWallClock -and ($capturePlan -or $careWallClockRun.plan.status -eq 'RUN')){
      $capturePlan=New-NotchCareCaptureFailure $careWallClockRun.plan $_.Exception
      $careWallClockRun.plan=$capturePlan
      Write-NotchCarePendingCleanup $capturePlan $carePlanPath
    }
    throw
  }finally{
   $cleanup={
    $releaseErrors=[Collections.Generic.List[string]]::new()
    try{
      ConvertTo-Json -InputObject $frames -Depth 4 | Set-Content -LiteralPath (Join-Path $out 'care-frames.json')
      for($i=0;$i -lt $captures.Count;$i++){
        $captures[$i].Save((Join-Path $out ('care-frame-{0:D2}.png' -f $i)))
      }
    }catch{$releaseErrors.Add($_.Exception.Message)}
    foreach($resource in $captures){try{$resource.Dispose()}catch{$releaseErrors.Add($_.Exception.Message)}}
    foreach($resource in @($graphics,$bmp)){if($null -ne $resource){try{$resource.Dispose()}catch{$releaseErrors.Add($_.Exception.Message)}}}
    if($watcher){
      try{
        $graceMs=if($capturePlan -and $capturePlan.status -ne 'RUN'){0}else{2000}
        if(!$watcher.WaitForExit($graceMs)){
          try{$watcher.Kill()}catch{if(!$watcher.HasExited){throw}}
          if(!$watcher.WaitForExit(2000)){throw 'The owned native terminal watcher did not exit'}
        }
      }catch{$releaseErrors.Add($_.Exception.Message)}
      try{$watcher.Dispose()}catch{$releaseErrors.Add($_.Exception.Message)}
    }
    if($watchAttempted -or $windowWatchRun.viewportPending){
      $releaseWatch=if($verificationError -or $releaseErrors.Count -or ($UseWallClock -and $careWallClockRun.plan.status -ne 'RUN')){'care-unwatch'}else{'care-unwatch-input'}
      try{
        InvokeCareUi $releaseWatch '' 5000
        if($releaseWatch -eq 'care-unwatch' -and $windowWatchRun){$windowWatchRun.viewportPending=$false}
      }catch{$releaseErrors.Add($_.Exception.Message)}
    }
    if($releaseErrors.Count){throw ($releaseErrors -join ' | ')}
   }
   if($capturePlan){
    WriteCareWallClockPlan $capturePlan -RestorePanel -Cleanup $cleanup -VerificationError $verificationError
   }else{& $cleanup}
  }
}
