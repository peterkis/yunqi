$ErrorActionPreference='Stop'
# Exercise the production sender and receipt with a substitute input stream. No User32 input API is linked.
$fixture=@'
using System;
using System.Drawing;
namespace YunQiClickTests {
namespace YunQiVerification {
    public static class IsolatedTestInput {
        public static void Require() { if (!Probe.Isolated) throw new InvalidOperationException("NOT_RUN: ordinary desktop"); }
        public static bool Move(int x, int y) { Require(); Probe.Moves++; return true; }
        public static void Click(uint down, uint up, UIntPtr tag) { Require(); Probe.Deliver(tag); }
    }
}
public sealed class InputBackdrop {
    public IntPtr Handle = new IntPtr(42);
    public BackdropClickReceipt LastReceipt;
    public BackdropClickReceipt BeginReceipt(int x,int y) {
        return LastReceipt = new BackdropClickReceipt(Handle,new Point(x,y),new Point(10,20));
    }
    public void EndReceipt() {}
}
public static partial class Probe {
    public struct Pt { public int X,Y; }
    public static InputBackdrop Back;
    public static string Scenario;
    public static int Hits,Moves,Downs,Ups,ForeignEvents;
    public static bool Isolated;
    public static void Reset(string scenario) {
        Back=new InputBackdrop(); Scenario=scenario; Isolated=scenario!="ordinary";
        Hits=Moves=Downs=Ups=ForeignEvents=0;
    }
    public static IntPtr Hit(int x,int y) {
        if(x!=100 || y!=200) throw new Exception("Unexpected preflight coordinates");
        Hits++;
        return Scenario=="covered" || (Hits==2 && Scenario=="late-cover") ? new IntPtr(99) : Back.Handle;
    }
    public static Pt Cursor() {return new Pt { X=Scenario=="cursor-drift"?104:100,Y=200 };}
    public static void Deliver(UIntPtr tag) {
        Downs++; Ups++;
        if(Scenario=="late-retarget") {ForeignEvents+=2;return;}
        // Match the actual Win32 queue observed in the sandbox, including its DWORD-sized extra info.
        tag=new UIntPtr(unchecked((uint)tag.ToUInt64()));
        var oldTag=new UIntPtr(tag.ToUInt64() ^ 2UL);
        var screen=new Point(Scenario=="delivery-drift"?104:100,200);
        var client=new Point(Scenario=="client-drift"?14:10,20);
        var hwnd=Scenario=="wrong-recipient"?new IntPtr(99):Back.Handle;
        var receipt=Back.LastReceipt;
        bool injected=Scenario!="direct-message";
        if(Scenario=="unrelated-before") {receipt.Observe(true,hwnd,oldTag,screen,client,injected);receipt.Observe(false,hwnd,oldTag,screen,client,injected);}
        if(Scenario=="only-unrelated")tag=oldTag;
        if(Scenario=="up-first")receipt.Observe(false,hwnd,tag,screen,client,injected);
        receipt.Observe(true,hwnd,tag,screen,client,injected);
        if(Scenario=="duplicate-down")receipt.Observe(true,hwnd,tag,screen,client,injected);
        if(Scenario!="missing-up")receipt.Observe(false,hwnd,Scenario=="mixed-tags"?oldTag:tag,screen,client,injected);
        if(Scenario=="duplicate-up")receipt.Observe(false,hwnd,tag,screen,client,injected);
    }
}
}
'@
$units=foreach($name in 'window-click-receipt.cs','window-backdrop-click.cs'){
 $code=[IO.File]::ReadAllText((Join-Path $PSScriptRoot $name))
 "namespace YunQiClickTests {`n"+$code+"`n}"
}
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition ($fixture+[Environment]::NewLine+($units -join [Environment]::NewLine))
$previousMarker=$null
foreach($scenario in @('ordinary','covered','late-cover','cursor-drift','late-retarget','delivery-drift','client-drift','wrong-recipient',
 'missing-up','up-first','duplicate-down','duplicate-up','only-unrelated','mixed-tags','direct-message','unrelated-before','exact-pair')){
 [YunQiClickTests.Probe]::Reset($scenario)
 $failure=$null;$passed=$false
 try{$passed=[YunQiClickTests.Probe]::ClickReaches([YunQiClickTests.Probe]::Back,100,200)}catch{$failure=$_.Exception.GetBaseException().Message}
 $expectedPass=$scenario -in @('exact-pair','unrelated-before')
 $pairs=if($scenario -in @('ordinary','covered','late-cover','cursor-drift')){0}else{1}
 $moves=if($scenario -in @('ordinary','covered')){0}else{1}
 if($passed -ne $expectedPass -or [YunQiClickTests.Probe]::Moves -ne $moves -or
    [YunQiClickTests.Probe]::Downs -ne $pairs -or [YunQiClickTests.Probe]::Ups -ne $pairs -or
    (($scenario -eq 'ordinary') -ne ($failure -like 'NOT_RUN*'))){throw "Incorrect input admission or receipt for $scenario ($failure)"}
 $receipt=[YunQiClickTests.Probe]::Back.LastReceipt
 if($receipt.Marker -ceq $previousMarker -or [Convert]::ToUInt32($receipt.Marker,16) -eq 0){throw 'Missing or reused click marker'}
 $previousMarker=$receipt.Marker
 if($expectedPass -and ($receipt.Down.Marker -cne $receipt.Marker -or $receipt.Up.Marker -cne $receipt.Marker -or
     $receipt.Down.Hwnd -ne 42 -or $receipt.Up.Screen.X -ne 100 -or !$receipt.Up.InjectedMouse)){throw 'Incomplete receipt'}
 if($scenario -eq 'late-retarget' -and [YunQiClickTests.Probe]::ForeignEvents -ne 2){throw 'Delivery-time HWND mutation was not exercised'}
 Write-Output "PASS $scenario (substitute moves=$moves, button pairs=$pairs, accepted=$passed)"
}

# Exercise the real verifier entry as well. An empty run ID can never authorize OS input.
$beforeId=$env:YUNQI_TEST_INPUT_CONTAINER_ID
$beforeOut=$env:YUNQI_TEST_EVIDENCE
$beforeExe=$env:YUNQI_TEST_EXE
try{
 $env:YUNQI_TEST_INPUT_CONTAINER_ID=[guid]::Empty.ToString('D')
 $env:YUNQI_TEST_EVIDENCE=(New-Item -ItemType Directory -Force -Path (Join-Path (Split-Path $PSScriptRoot -Parent) ('.artifacts/input-refusal-'+[guid]::NewGuid().ToString('N')))).FullName
 $env:YUNQI_TEST_EXE=Join-Path $env:YUNQI_TEST_EVIDENCE 'no-target.exe'
 $active=Join-Path $env:YUNQI_TEST_EVIDENCE 'physical-input-isolation.json'
 $original='{"status":"ADMITTED","runId":"already-active"}'
 [IO.File]::WriteAllText($active,$original)
 $proc=Start-Process -WindowStyle Hidden -FilePath (Get-Command powershell.exe).Source -ArgumentList ('-NoProfile -File "{0}" -Phase NotchCare -UseWallClock' -f (Join-Path $PSScriptRoot 'verify-window-geometry.ps1')) -PassThru -RedirectStandardError (Join-Path $env:YUNQI_TEST_EVIDENCE 'refusal.log')
 try{
  $null=$proc.Handle
  if(!$proc.WaitForExit(15000)){$proc.Kill();throw 'Input admission did not return'}
  $refusals=@(Get-ChildItem -LiteralPath $env:YUNQI_TEST_EVIDENCE -Filter 'physical-input-isolation-*.json')
  if($refusals.Count -ne 1 -or [IO.File]::ReadAllText($active) -cne $original){throw 'Refusal replaced active isolation evidence or lacks its own receipt'}
  $decision=Get-Content -Raw -LiteralPath $refusals[0].FullName | ConvertFrom-Json
  if($proc.ExitCode -eq 0 -or $decision.status -ne 'NOT_RUN' -or
     (Test-Path -LiteralPath (Join-Path $env:YUNQI_TEST_EVIDENCE 'care-wall-clock-plan.json'))){throw 'An unbound session reached physical acceptance'}
  Write-Output 'PASS unbound worker reports NOT_RUN and exits nonzero before preparing a run'
 }finally{$proc.Dispose()}
}finally{
 $env:YUNQI_TEST_INPUT_CONTAINER_ID=$beforeId
 $env:YUNQI_TEST_EVIDENCE=$beforeOut
 $env:YUNQI_TEST_EXE=$beforeExe
}
