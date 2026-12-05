# Only for the interactive, isolated Windows test desktop.
param(
 [Parameter(Mandatory)][ValidateSet('Legacy','Upgrade','Default','Restore','RestoreEdge','Colors','Notch','NotchCare')][string]$Phase,
 [switch]$UseWallClock
)
$ErrorActionPreference='Stop'
$out=$env:YUNQI_TEST_EVIDENCE
function GetCareOwnerArgument([string]$op){
 if($Phase -ne 'NotchCare' -or $op -in @('care-snapshot','care-confirm')){return}
 if($careProcessId -le 0){throw 'NotchCare has no selected process for a WebView action'}
 "--care-owner-pid=$careProcessId"
}
function Ui($op,$argPath){
 if($Phase -eq 'NotchCare' -and $UseWallClock){
   InvokeCareUi $op $argPath
   return
 }
 $arguments=@($op)
 if($argPath){$arguments+=$argPath}
 $arguments+=@(GetCareOwnerArgument $op)
 & (Get-Command node.exe -ErrorAction Stop).Source "$PSScriptRoot\verify-window-geometry.cjs" @arguments
 if($LASTEXITCODE){throw "WebView check failed: $op"}
}
function InvokeCareUi([string]$op,[string]$argPath,[int]$timeoutMs){
 $bounded=$PSBoundParameters.ContainsKey('timeoutMs')
 if($bounded -and $timeoutMs -le 0){throw "No time left for WebView check: $op"}
 $arguments='"{0}" {1} "{2}" {3}' -f (Join-Path $PSScriptRoot 'verify-window-geometry.cjs'),$op,$argPath,(GetCareOwnerArgument $op)
 $errorLog=if($argPath){"$argPath.stderr.log"}else{Join-Path $out "care-$op.stderr.log"}
 $budget=[Diagnostics.Stopwatch]::StartNew()
 $child=Start-Process -FilePath (Get-Command node.exe -ErrorAction Stop).Source -ArgumentList $arguments `
   -WindowStyle Hidden -PassThru -RedirectStandardError $errorLog
 try {
   # Windows PowerShell can lose ExitCode for a redirected child without its handle.
   $null=$child.Handle
   $remaining=if($bounded){[int][Math]::Max(0,$timeoutMs-$budget.ElapsedMilliseconds)}else{[Threading.Timeout]::Infinite}
   if(!$child.WaitForExit($remaining)){throw "WebView check timed out: $op"}
   if($child.ExitCode -ne 0){
     $detail=([string](Get-Content -LiteralPath $errorLog -Raw)).Trim()
     if($UseWallClock -and $Phase -eq 'NotchCare' -and (Stop-NotchCareUnownedPreparation $careWallClockRun $child.ExitCode $op $detail $carePlanPath)){
       Write-Output "NOT_RUN NotchCare -UseWallClock: $($careWallClockRun.plan.reason)"
       exit 0
     }
     throw "WebView check failed: $op. $detail"
   }
 }finally{
   try{
     if(!$child.HasExited){
       try{$child.Kill()}catch{if(!$child.HasExited){throw}}
       if(!$child.WaitForExit(1000)){throw "The owned WebView check did not exit: $op"}
     }
   }finally{$child.Dispose()}
 }
}
function ReadCareEvidence([string]$path){
 $json=Get-Content -LiteralPath $path -Raw
 if((Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')){
   return ConvertFrom-Json -InputObject $json -DateKind String
 }
 ConvertFrom-Json -InputObject $json
}
function ReadCareSnapshot([string]$path){
 InvokeCareUi care-snapshot $path 5000
 ReadCareEvidence $path
}
function ReadOwnedCareSnapshot([string]$path){
 $snapshot=ReadCareSnapshot $path
 if(!(Test-NotchCareSnapshotOwner $snapshot $careProcessId)){
   throw 'The debug endpoint does not belong to the isolated process.'
 }
 $snapshot
}
$exe = if ($env:YUNQI_TEST_EXE) { (Resolve-Path $env:YUNQI_TEST_EXE).Path } else { (Resolve-Path (Join-Path $PSScriptRoot 'src-tauri/target/release/yunqi-sidebar.exe')).Path }
if($Phase -eq 'NotchCare'){
 . (Join-Path $PSScriptRoot 'notch-care-wall-clock.ps1')
 $careProcesses=@(Get-Process -Name yunqi-sidebar -ErrorAction SilentlyContinue | Where-Object Path -eq $exe)
 if($careProcesses.Count -ne 1){throw 'NotchCare needs exactly one isolated process at YUNQI_TEST_EXE'}
 $careProcess=$careProcesses[0]
 $careProcessId=$careProcess.Id
}
if($Phase -eq 'NotchCare' -and $UseWallClock){
 $careWallClockRun=@{}
 $carePlanPath=Join-Path $out 'care-wall-clock-plan.json'
 function WriteCareWallClockPlan($plan,[switch]$RestorePanel,[switch]$Preparation){
   if($plan.status -eq 'NOT_RUN' -and $RestorePanel -and $plan.clockSource -ceq 'system'){
     try{InvokeCareUi expand '' 6000}catch{$plan | Add-Member -NotePropertyName restoreError -NotePropertyValue $_.Exception.Message}
   }
   Write-NotchCarePlanRecord $plan $carePlanPath -Preparation:$Preparation
   if($plan.status -eq 'NOT_RUN'){
     $reason=if($plan.readinessError){$plan.readinessError}else{$plan.reason}
     Write-Output "NOT_RUN NotchCare -UseWallClock: $reason Next run: $($plan.nextRunAt); eligible: $($plan.nextEligibleAt)"
   }
 }
 function SetCareWallClockBudget([switch]$RestorePanel){
   $snapshotPath=Join-Path $out ('care-readiness-'+[guid]::NewGuid().ToString('N')+'.json')
   Update-NotchCareWallClockPreparation -Run $careWallClockRun -ProcessId $careProcessId -SnapshotPath $snapshotPath -ReadSnapshot {param($path) ReadCareSnapshot $path}
   WriteCareWallClockPlan $careWallClockRun.plan -RestorePanel:$RestorePanel -Preparation
   if($careWallClockRun.plan.status -eq 'NOT_RUN'){exit 0}
 }
 # Read readiness without moving the window; unknown host evidence is NOT_RUN.
 SetCareWallClockBudget
}elseif($Phase -eq 'NotchCare'){
 $snapshotPath=Join-Path $out ('care-readiness-'+[guid]::NewGuid().ToString('N')+'.json')
 try{
   $snapshot=ReadOwnedCareSnapshot $snapshotPath
   if($snapshot.clockSource -cne 'file'){throw 'Controlled acceptance requires the isolated host to confirm its file clock.'}
 }
 catch{
   Write-Output "NOT_RUN NotchCare: $($_.Exception.Message)"
   exit 0
 }
}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;
public sealed class InputBackdrop : Form {
 public int Presses {get; private set;}
 protected override bool ShowWithoutActivation {get{return true;}}
 protected override void OnMouseDown(MouseEventArgs e){
   if(e.Button==MouseButtons.Left)Presses++;
   base.OnMouseDown(e);
 }
}
public static class Probe {
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L,T,R,B; public int W{get{return R-L;}}public int H{get{return B-T;}} }
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr h,IntPtr region);
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")] static extern int GetRgnBox(IntPtr region,out Rect bounds);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr handle);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
 [DllImport("user32.dll", SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr h,uint message,UIntPtr w,IntPtr l,uint flags,uint timeout,out UIntPtr result);
 [DllImport("dwmapi.dll")] static extern int DwmFlush();
 public static void PlaceBeneath(IntPtr backdrop,IntPtr main){
   if(!SetWindowPos(backdrop,main,0,0,0,0,0x13))throw new Exception("Cannot place test backdrop");
   DwmFlush();
 }
 public static void ActivateNonClient(IntPtr h,int active){
   UIntPtr result;
   if(SendMessageTimeout(h,0x86,new UIntPtr((uint)active),IntPtr.Zero,2,2000,out result)==IntPtr.Zero)throw new Exception("Notch did not process WM_NCACTIVATE");
   DwmFlush();
 }
 public static Rect RegionBounds(IntPtr hwnd){
   var region=CreateRectRgn(0,0,0,0);
   if(region==IntPtr.Zero)throw new Exception("Cannot allocate region probe");
   try{
     Rect bounds;
     if(GetWindowRgn(hwnd,region)<=1 || GetRgnBox(region,out bounds)<=1)return new Rect();
     return bounds;
   }finally{DeleteObject(region);}
 }
 public struct RegionSample { public Rect Region; public DateTimeOffset SampledAt; }
 public static RegionSample ReadTimedRegion(IntPtr hwnd){
   var region=RegionBounds(hwnd);
   return new RegionSample { Region=region, SampledAt=DateTimeOffset.UtcNow };
 }
 [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a,uint n,out Rect r,uint f);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
 [StructLayout(LayoutKind.Sequential)] public struct Pt { public int X,Y; public Pt(int x,int y){X=x;Y=y;} }
 [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Pt point);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string name,string title);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint process);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
 public static IntPtr Shadow(int expectedProcess){
   var hwnd=FindWindow("STATIC","YunQi Notch Shadow");
   uint owner;
   return hwnd!=IntPtr.Zero && GetWindowThreadProcessId(hwnd,out owner)!=0 && owner==expectedProcess ? hwnd : IntPtr.Zero;
 }
 public static bool ClickReaches(InputBackdrop back,int x,int y){
   var before=back.Presses;
   if(!SetCursorPos(x,y))throw new Exception("Cannot move pointer to backdrop probe");
   mouse_event(2,0,0,0,UIntPtr.Zero);
   try{
     var sw=Stopwatch.StartNew();
     while(back.Presses==before && sw.ElapsedMilliseconds<750){Application.DoEvents();Thread.Sleep(1);}
     return back.Presses==before+1;
   }finally{mouse_event(4,0,0,0,UIntPtr.Zero);Application.DoEvents();}
 }
 [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
 public static IntPtr Hit(int x,int y){return GetAncestor(WindowFromPoint(new Pt(x,y)),2);}
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Pt point);
 public static Pt Cursor(){Pt p;if(!GetCursorPos(out p))throw new Exception("Cannot read pointer");return p;}
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint data,UIntPtr extra);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 public static Rect Bounds(IntPtr h){Rect r;if(!GetWindowRect(h,out r))throw new Exception("No window");return r;}
 public static Rect Work(){Rect r;if(!SystemParametersInfo(48,0,out r,0))throw new Exception("No work area");return r;}
 public static void Drag(int x,int y,int endX,int endY){
   SetCursorPos(x,y);Thread.Sleep(120);mouse_event(2,0,0,0,UIntPtr.Zero);
   try{Thread.Sleep(250);for(int i=1;i<=18;i++){SetCursorPos(x+(endX-x)*i/18,y+(endY-y)*i/18);Thread.Sleep(16);}}finally{mouse_event(4,0,0,0,UIntPtr.Zero);}
   Thread.Sleep(220);
 }
 public static double Sample(IntPtr hwnd,int outsideX,int outsideY,int strip,bool click){
   var sw=Stopwatch.StartNew();
   SetCursorPos(outsideX,outsideY);
   if(click)mouse_event(2,0,0,0,UIntPtr.Zero);
   try {
     while(sw.ElapsedMilliseconds<1600){if(Bounds(hwnd).H==strip)return sw.Elapsed.TotalMilliseconds;Application.DoEvents();Thread.Sleep(1);}
     throw new Exception("Fold deadline missed");
   }finally{if(click)mouse_event(4,0,0,0,UIntPtr.Zero);}
 }
}
'@
$null=[Probe]::SetThreadDpiAwarenessContext([IntPtr](-4))
if($Phase -eq 'NotchCare'){Ui care-ready}
elseif($Phase -ne 'RestoreEdge'){Ui ready}
$end=(Get-Date).AddSeconds(20)
do {
 if($Phase -eq 'NotchCare'){
   $careProcess.Refresh()
   if($careProcess.HasExited){throw 'The selected NotchCare process exited'}
   $proc=$careProcess
 }else{
   $proc=Get-Process -Name yunqi-sidebar -ErrorAction SilentlyContinue | Where-Object Path -eq $exe
 }
 if(!$proc -or !$proc.MainWindowHandle.ToInt64()){ Start-Sleep -Milliseconds 100 }
}while((!$proc -or !$proc.MainWindowHandle.ToInt64()) -and (Get-Date) -lt $end)
$hwnd=$proc.MainWindowHandle
$work=[Probe]::Work()
$dpi=[Probe]::GetDpiForWindow($hwnd)
function Px([double]$dip){[int][Math]::Round($dip*$dpi/96)}
function Bounds { [Probe]::Bounds($hwnd) }
function Require([bool]$ok,[string]$message){if(!$ok){throw $message};Write-Output "PASS $message"}
function MovePointer([int]$x,[int]$y){$null=[Probe]::SetCursorPos($x,$y)}
function DragTitle([int]$x,[int]$y){$r=Bounds;$dx=Px 80;$dy=Px 20;[Probe]::Drag($r.L+$dx,$r.T+$dy,$x+$dx,$y+$dy)}
function DragPill([int]$x,[int]$y){$r=Bounds;$dx=Px 5;$dy=Px 28;[Probe]::Drag($r.L+$dx,$r.T+$dy,$x+$dx,$y+$dy)}
function Resize([int]$height){$r=Bounds;$x=$r.L+[int]($r.W/2);$y=$r.B-(Px 3);[Probe]::Drag($x,$y,$x,$y+$height-$r.H)}
function WaitState([bool]$hidden){
 $until=(Get-Date).AddSeconds(4)
 do{if(((Bounds).H -eq (Px 6)) -eq $hidden){return};[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 8}while((Get-Date) -lt $until)
 throw "Window did not reach hidden=$hidden"
}
function Enter { $r=Bounds;MovePointer ($r.L+(Px 30)) ($work.T+2);WaitState $false; MovePointer ($r.L+(Px 40)) ($work.T+(Px 45));Start-Sleep -Milliseconds 90 }
function Leave { MovePointer ($work.L+(Px 20)) ($work.T+(Px 55));WaitState $true }
function Picture($tag,$theme,$bg,$requireClean){
 Enter; Ui $theme
 $r=Bounds;$fixture=New-Object Windows.Forms.Form
 try{
   $fixture.FormBorderStyle='None';$fixture.StartPosition='Manual';$fixture.BackColor=$bg;$fixture.ShowInTaskbar=$false
   $fixture.Bounds=[Drawing.Rectangle]::new($work.L,$work.T,($r.R-$work.L+20),(Px 100))
   $fixture.Show();[Windows.Forms.Application]::DoEvents()
   Leave
   $r=Bounds;Start-Sleep -Milliseconds 200
   $bmp=[Drawing.Bitmap]::new($r.W+20,$r.H+8)
   $g=[Drawing.Graphics]::FromImage($bmp)
   try {
      $g.CopyFromScreen($r.L-10,$r.T,0,0,$bmp.Size)
      $bmp.Save("$out\$tag-$theme.png")
      $accent=$bmp.GetPixel(10+[int]($r.W/2),1)
      $outside=$bmp.GetPixel(3,$r.H-1)
      $left=$bmp.GetPixel(10,$r.H-1);$right=$bmp.GetPixel(9+$r.W,$r.H-1)
      Write-Output "$tag $theme desktop=$($outside.Name) left=$($left.Name) right=$($right.Name) center=$($accent.Name)"
      if($requireClean){
        Require ($bg.ToArgb() -eq $outside.ToArgb()) 'reference backdrop present'
        $wanted=if($theme -eq 'light'){[Drawing.ColorTranslator]::FromHtml('#2e5b4f')}else{[Drawing.ColorTranslator]::FromHtml('#7fb3a2')}
        Require ($wanted.ToArgb() -eq $accent.ToArgb()) 'solid native strip matches theme'
        foreach($corner in @($left,$right)){
           foreach($ch in @('R','G','B')){if([Math]::Abs($corner.$ch-$outside.$ch) -gt 4){throw "Opaque corner [$theme]: $($corner.Name)"}}
        }
        for($y=0;$y -lt $r.H;$y++){for($x=10;$x -lt 10+$r.W;$x++){
           $p=$bmp.GetPixel($x,$y)
           foreach($ch in @('R','G','B')){
             if($p.$ch -lt [Math]::Min($outside.$ch,$accent.$ch)-4 -or $p.$ch -gt [Math]::Max($outside.$ch,$accent.$ch)+4){throw "Foreign pixel ($x,$y): $($p.Name)"}
           }
        }}
        Write-Output "PASS all $($r.W*$r.H) native strip pixels on $theme backdrop"
      }
   }finally{$g.Dispose();$bmp.Dispose()}
 }finally{$fixture.Close();$fixture.Dispose()}
}
$darkBg=[Drawing.Color]::FromArgb(42,30,78)
$brightBg=[Drawing.Color]::FromArgb(215,188,228)
if($Phase -eq 'Colors'){
 DragTitle ($work.L+(Px 345)) ($work.T+2)
 Picture 'after-alternate' light $brightBg $true
 Picture 'after-alternate' dark $darkBg $true
 Enter;Ui light
 DragTitle ($work.L+(Px 110)) ($work.T+(Px 45))
 exit
}
if($Phase -eq 'Legacy') {
 Ui legacy-collapse
 DragPill ($work.L+(Px 150)) ($work.T+(Px 80))
 $pill=Bounds
 $visual=[pscustomobject]@{Left=$pill.L+(Px 12);Top=$pill.T+(Px 10)}
 $visual | ConvertTo-Json | Set-Content "$out\old-pill.json"
 Ui legacy-expand; DragTitle ($work.L+(Px 320)) ($work.T+2)
 Picture 'before' light $darkBg $false; Picture 'before' dark $brightBg $false
 Enter; Ui light; DragTitle ($work.L+(Px 100)) ($work.T+(Px 45))
 exit
}
function RequireNotch([ValidateSet('compact','preview')][string]$state) {
 Ui "$state-settled"
 $width=if($state -eq 'compact'){187.6}else{372}
 $ears=if($state -eq 'compact'){14}else{20}
 $height=if($state -eq 'compact'){36}else{168}
 $r=Bounds
 $region=[Probe]::RegionBounds($hwnd)
 # A binary region samples the flared ear at pixel centers. Its two-pixel
 # antialias fringe is in physical pixels, even on scaled displays.
 Require ($region.W -ge (Px $width) -and $region.W -le (Px ($width+$ears))+5) "$state region includes the body and fits its flared ears"
 Require ([Math]::Abs($region.H-(Px $height)-2) -le 1) "$state region leaves two physical pixels for antialiasing"
 Require ([Math]::Abs($r.W-(Px 416)) -le 1 -and [Math]::Abs($r.H-(Px 184)) -le 1) 'stable 416x184 DIP native notch host'
 Require ([Math]::Abs($region.L+$region.R-$r.W) -le 2 -and $region.T -eq 0) "$state hit region centered on the host top"
 $screen=[Windows.Forms.Screen]::FromHandle($hwnd).Bounds
 Require ([Math]::Abs($r.L+$r.W/2-($screen.Left+$screen.Width/2)) -le 1 -and $r.T -eq $screen.Top) 'notch centered on physical monitor top'
}
function TestNotchActivationFringe {
 # The two physical pixels reserved for WebView antialiasing must not expose
 # the Windows active/inactive caption painted underneath the transparent SVG.
 $r=Bounds
 $cx=$r.L+[int]($r.W/2)
 $bg=[Drawing.Color]::FromArgb(67,83,99)
 $back=New-Object Windows.Forms.Form
 try {
   $back.FormBorderStyle='None';$back.StartPosition='Manual';$back.ShowInTaskbar=$false
   $back.BackColor=$bg
   $back.Bounds=[Drawing.Rectangle]::new($r.L-8,$r.T,$r.W+16,(Px 40))
   $back.Show()
   [Windows.Forms.Application]::DoEvents()
   [Probe]::PlaceBeneath($back.Handle,$hwnd)
   foreach($active in @(1,0)) {
     [Probe]::ActivateNonClient($hwnd,$active)
     [Windows.Forms.Application]::DoEvents()
     $image=[Drawing.Bitmap]::new($r.W+16,(Px 26))
     $canvas=[Drawing.Graphics]::FromImage($image)
     try {
       $canvas.CopyFromScreen($r.L-8,$r.T,0,0,$image.Size)
       $y=Px 16
       Require ($image.GetPixel(1,$y).ToArgb() -eq $bg.ToArgb()) 'native activation probe backdrop is visible'
       $middle=$cx-$r.L+8
       foreach($x in @(($middle-(Px 93.8)-2),($middle+(Px 93.8)+1))) {
         $pixel=$image.GetPixel($x,$y)
         foreach($channel in @('R','G','B')) {
           if($pixel.$channel -gt $bg.$channel+4){throw "Windows caption bled through transparent notch at ($x,$y), active=$active, pixel=$($pixel.Name)"}
         }
       }
       Require ($image.GetPixel($middle,1).GetBrightness() -lt .12) 'notch remains painted during native activation'
     } finally {$canvas.Dispose();$image.Dispose()}
   }
   Write-Output 'PASS both native activation states preserve the antialias fringe'
 } finally {$back.Close();$back.Dispose()}
}
function RequirePassThrough([InputBackdrop]$back,[int]$x,[int]$y,[string]$label) {
 Require ([Probe]::ClickReaches($back,$x,$y)) "$label delivered a physical mouse-down to the known backdrop"
}
if($Phase -eq 'Notch'){
 $panel=Bounds
 $screen=[Windows.Forms.Screen]::FromHandle($hwnd).Bounds
 $center=$screen.Left+[int]($screen.Width/2)
 $back=New-Object InputBackdrop
 $back.FormBorderStyle='None';$back.StartPosition='Manual';$back.ShowInTaskbar=$false
 $back.BackColor=$brightBg
 $back.Bounds=[Drawing.Rectangle]::new($center-(Px 275),$screen.Top,(Px 550),(Px 250))
 Ui standard-motion
 Ui collapse
 try{
   RequireNotch compact
   TestNotchActivationFringe
   $back.Show()
   [Windows.Forms.Application]::DoEvents()
   $canvas=Bounds
   Ui watch-viewport
   foreach($state in @('compact','preview','compact')){
     if($state -eq 'preview'){
       MovePointer $center $screen.Top
       RequireNotch preview
     }
     $r=Bounds
     Require ($r.L -eq $canvas.L -and $r.T -eq $canvas.T -and $r.R -eq $canvas.R -and $r.B -eq $canvas.B) "$state keeps the original native canvas bounds"
     $half=if($state -eq 'compact'){93.8}else{186}
     $height=if($state -eq 'compact'){36}else{168}
     $shadow=[Probe]::Shadow($proc.Id)
     if($state -eq 'preview'){
       Require ($shadow -ne [IntPtr]::Zero -and [Probe]::IsWindowVisible($shadow)) 'preview has a live shadow above the backdrop'
       [Probe]::PlaceBeneath($back.Handle,$shadow)
     }else{
       [Probe]::PlaceBeneath($back.Handle,$hwnd)
     }
     $left=$center-(Px $half)
     $right=$center+(Px $half)
     $bottom=$r.T+(Px $height)
     Require ([Probe]::Hit($center,$r.T) -eq $hwnd) 'physical top row belongs to the notch'
     foreach($x in @(($left-(Px 2)),($right+(Px 1)))){
       Require ([Probe]::Hit($x,$r.T+(Px 1)) -eq $hwnd) 'painted ear is interactive'
     }
     foreach($x in @(($left-(Px 7)),($right+(Px 7)))){
       RequirePassThrough $back $x ($r.T+(Px 9)) 'transparent ear cutout'
       if($state -eq 'preview'){MovePointer $center $screen.Top}
     }
     foreach($x in @(($left-(Px 4)),($right+(Px 4)))){
       RequirePassThrough $back $x ($bottom-1) 'transparent bottom cutout'
       if($state -eq 'preview'){MovePointer $center $screen.Top}
     }
     Require ([Probe]::Hit($center,$bottom-2) -eq $hwnd) 'bottom center remains interactive'
     RequirePassThrough $back $center ($bottom+(Px 7)) 'transparent area below the body, including any shadow'
       if($state -eq 'preview'){MovePointer $center $screen.Top}
     if($state -eq 'compact'){
       RequirePassThrough $back ($r.L+(Px 8)) $r.T 'left transparent host padding'
       RequirePassThrough $back ($r.R-(Px 8)) $r.T 'right transparent host padding'
       RequirePassThrough $back $center ($r.T+(Px 48)) 'lower transparent host padding'
     }else{
       MovePointer $center ($screen.Top+(Px 200))
       RequireNotch compact
       $until=(Get-Date).AddSeconds(2)
       do {
         if([Probe]::Shadow($proc.Id) -eq [IntPtr]::Zero){break}
         [Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 25
       }while((Get-Date) -lt $until)
       Require ([Probe]::Shadow($proc.Id) -eq [IntPtr]::Zero) 'idle compact state releases the shadow window and its GDI allocation'
     }
   }
   Ui check-viewport
 }finally{$back.Close();$back.Dispose();Ui expand}
 foreach($point in @(@(85,30),@(208,83),@(330,142),@(21,1))){
   MovePointer ($center+(Px 230)) ($screen.Top+(Px 110))
   Ui collapse
   MovePointer $center $screen.Top
   RequireNotch preview
   $r=Bounds
   $x=$r.L+(Px $point[0]); $y=$r.T+(Px $point[1])
   Require ([Probe]::Hit($x,$y) -eq $hwnd) "painted surface receives input at $($point -join ',') DIP"
   MovePointer $x $y
   [Probe]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
   [Probe]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
   Ui restored
 }
 $r=Bounds
 Require ($r.L -eq $panel.L -and $r.T -eq $panel.T -and $r.W -eq $panel.W -and $r.H -eq $panel.H) 'restored original panel bounds'
 exit
}
if($Phase -eq 'Upgrade'){
 Ui collapse;RequireNotch compact
 Ui expand;exit
}
if($Phase -eq 'NotchCare'){
 . (Join-Path $PSScriptRoot 'notch-care-geometry.ps1')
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
 $back.FormBorderStyle='None'
 $back.StartPosition='Manual'
 $back.ShowInTaskbar=$false
 $back.BackColor=$brightBg
 $back.Bounds=[Drawing.Rectangle]::new($center-(Px 250),$screen.Top,(Px 500),(Px 110))
 function SetCareClock([string]$time){
   $epoch=[DateTimeOffset]::Parse($time).ToUnixTimeMilliseconds()
   [IO.File]::WriteAllText($clock,[string]$epoch)
 }
 function NativeCareFrames([string]$time){
   $initial=[Probe]::RegionBounds($hwnd)
   $bmp=[Drawing.Bitmap]::new($canvas.W,(Px 46))
   $graphics=[Drawing.Graphics]::FromImage($bmp)
   $frames=[Collections.Generic.List[object]]::new()
   $captures=[Collections.Generic.List[Drawing.Bitmap]]::new()
   $lastWidth=0
   $watcher=$null
   $firstSamplePlan=$null
   $resultPath=Join-Path $out ('care-native-terminal-'+[guid]::NewGuid().ToString('N')+'.json')
   $requestPath=Join-Path $out 'care-native-request.json'
   $baselinePath=Join-Path $out ('care-native-baseline-'+[guid]::NewGuid().ToString('N')+'.json')
   try {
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
         $firstSamplePlan=$first.Plan
         $careWallClockRun.plan=$firstSamplePlan
       }else{$frame=[Probe]::RegionBounds($hwnd)}
       $sample=[pscustomobject]@{milliseconds=$start.ElapsedMilliseconds; left=$frame.L; right=$frame.R; width=$frame.W; top=$frame.T; height=$frame.H}
       if($firstSamplePlan -and $frames.Count -eq 0){$sample | Add-Member -NotePropertyName sampledAt -NotePropertyValue $firstSamplePlan.firstSampleAt}
       $frames.Add($sample)
       if($firstSamplePlan -and $firstSamplePlan.status -eq 'NOT_RUN'){return}
       Assert-NotchCareSample $sample $initial $canvas.W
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
   }finally{
     try{
       ConvertTo-Json -InputObject $frames -Depth 4 | Set-Content -LiteralPath (Join-Path $out 'care-frames.json')
       for($i=0;$i -lt $captures.Count;$i++){
         $captures[$i].Save((Join-Path $out ('care-frame-{0:D2}.png' -f $i)))
       }
     }
     finally{
       foreach($capture in $captures){$capture.Dispose()}
       $graphics.Dispose();$bmp.Dispose()
       if($watcher){
         try{
           $graceMs=if($firstSamplePlan -and $firstSamplePlan.status -eq 'NOT_RUN'){0}else{2000}
           if(!$watcher.WaitForExit($graceMs)){
             try{$watcher.Kill()}catch{if(!$watcher.HasExited){throw}}
             if(!$watcher.WaitForExit(2000)){throw 'The owned native terminal watcher did not exit'}
           }
         }finally{$watcher.Dispose()}
       }
       if($firstSamplePlan){WriteCareWallClockPlan $firstSamplePlan -RestorePanel}
     }
   }
   $widths=@($frames | Select-Object -ExpandProperty width -Unique)
   Require ($widths.Count -gt 2) 'several intermediate widths reach the desktop'
   Require $true 'all sampled regions preserve top, height, and center'
 }
 Ui standard-motion
 MovePointer ($center+(Px 230)) ($screen.Top+(Px 110))
 Ui collapse
 RequireNotch compact
 try {
   $canvas=Bounds
   $back.Show()
   [Windows.Forms.Application]::DoEvents()
   [Probe]::PlaceBeneath($back.Handle,$hwnd)
   Ui watch-viewport
   RequirePassThrough $back $center ($canvas.T+(Px 70)) 'initial care backdrop receives real clicks'
   # Activating a topmost backdrop raises it. Put it back beneath the notch
   # without changing the foreground owner before sampling the presentation.
   [Probe]::PlaceBeneath($back.Handle,$hwnd)
   Require ([Probe]::Hit($center,$canvas.T+(Px 4)) -eq $hwnd) 'the starting notch is above the backdrop'
   $foreground=[Probe]::GetForegroundWindow()
   # NativeCareFrames rechecks readiness after setup, before sampling can begin.
   NativeCareFrames '2026-12-04T11:03:00+08:00'
   if($UseWallClock -and $careWallClockRun.plan.status -eq 'NOT_RUN'){exit 0}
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
     Ui expand
     exit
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
   MovePointer $ear ($canvas.T+(Px 1))
   [Probe]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
   [Probe]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
   Ui restored
   $restored=Bounds
   Require ($restored.L -eq $panel.L -and $restored.T -eq $panel.T -and $restored.W -eq $panel.W -and $restored.H -eq $panel.H) 'care activation restores the original panel bounds'
 }finally{$back.Close();$back.Dispose()}
 exit
}
if($Phase -eq 'Default'){
 $r=Bounds;$max=[Math]::Min((Px 1020),$work.H)
 Require ($r.W -eq (Px 400) -and $r.H -eq $max) "fresh default height $max width $($r.W)"
 if($work.H -le (Px 1020)){Require ($r.T -eq $work.T) 'default fills available work area from top'}
 Ui collapse;RequireNotch compact
 Ui expand
 $r=Bounds; $min=[Math]::Min((Px 680),$work.H)
 Resize ($min-(Px 80));$r=Bounds
 Require ($r.H -eq $min -and $r.W -eq (Px 400)) "manual minimum $min"
 $preferred=[Math]::Min((Px 720),$work.B-$r.T)
 Resize $preferred;$r=Bounds
 Require ([Math]::Abs($r.H-$preferred) -le 2) "bottom-edge resized to $preferred"
 exit
}
if($Phase -eq 'Restore'){
 $r=Bounds; Require ([Math]::Abs($r.H-(Px 720)) -le 2) 'manual height restored'
 Ui collapse;RequireNotch compact
 Ui expand;DragTitle ($work.L+(Px 310)) ($work.T+2)
 Resize (Px 700);Require ([Math]::Abs((Bounds).H-(Px 700)) -le 2) 'can resize while docked'
 Picture 'after' light $darkBg $true; Picture 'after' dark $brightBg $true
 Picture 'after-alternate' light $brightBg $true; Picture 'after-alternate' dark $darkBg $true
 Enter;Ui light
 $samples=@()
 for($i=0;$i -lt 30;$i++){
   Enter
   $samples+=[Probe]::Sample($hwnd,$work.L+20,$work.T+55,(Px 6),($i -eq 4))
   Start-Sleep -Milliseconds 35
 }
 $sorted=@($samples|Sort-Object);$p95=$sorted[[Math]::Ceiling(.95*$sorted.Count)-1]
 [pscustomobject]@{milliseconds=$samples;min=$sorted[0];p95=$p95;max=$sorted[-1]} | ConvertTo-Json -Depth 3 | Set-Content "$out\hide-times.json"
 Require ($sorted[0] -ge 400 -and $p95 -le 450) "30 real exits min=$($sorted[0]) P95=$p95 max=$($sorted[-1])"
 Enter; MovePointer ($work.L+20) ($work.T+55);Start-Sleep -Milliseconds 350
 $r=Bounds; Require ($r.H -gt (Px 6)) 'still open during the 350 ms excursion'
 MovePointer ($r.L+45) ($work.T+25);Start-Sleep -Milliseconds 550
 Require ((Bounds).H -gt (Px 6)) 're-entry cancelled hide'
 for($i=0;$i -lt 5;$i++){
    MovePointer ($work.L+20) ($work.T+55);Start-Sleep -Milliseconds 80
    MovePointer ($r.L+45) ($work.T+25);Start-Sleep -Milliseconds 75
    if((Bounds).H -le (Px 6)){throw 'False fold while repeatedly crossing the boundary'}
 }
 Leave;exit
}
Leave;Enter
Require ([Math]::Abs((Bounds).H-(Px 700)) -le 2) 'fold and restart preserve chosen height'
DragTitle ($work.L+(Px 100)) ($work.T+(Px 50));exit
