$ErrorActionPreference='Stop'
# Compile the production click method with substitutes for every cursor and input call.
$fixture=@'
using System;
using System.Diagnostics;
using System.Threading;
namespace BackdropClickTest {
public sealed class InputBackdrop {
    public IntPtr Handle = new IntPtr(42);
    public int Presses = 3;
}
public static partial class Probe {
    public struct Pt { public int X, Y; }
    public static InputBackdrop Back;
    public static int FirstHit, LastHit, CursorX, Deliveries, HitReads, Moves, Downs, Ups;
    public static bool Pending;
    public static void Reset(int first, int last, int cursorX, int deliveries) {
        Back = new InputBackdrop();
        FirstHit = first; LastHit = last; CursorX = cursorX; Deliveries = deliveries;
        HitReads = Moves = Downs = Ups = 0;
        Pending = false;
    }
    public static IntPtr Hit(int x, int y) {
        if (x != 100 || y != 200) throw new Exception("Wrong hit-test coordinates");
        return new IntPtr(++HitReads == 1 ? FirstHit : LastHit);
    }
    public static bool SetCursorPos(int x, int y) {
        if (x != 100 || y != 200) throw new Exception("Wrong pointer destination");
        Moves++; return true;
    }
    public static Pt Cursor() { return new Pt { X = HitReads >= 2 ? CursorX : 100, Y = 200 }; }
    public static void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra) {
        if (flags == 2) { Downs++; Pending = true; }
        else if (flags == 4) { Ups++; }
        else throw new Exception("Unexpected mouse event");
    }
}
public static class Application {
    public static void DoEvents() {
        if (Probe.Pending) { Probe.Back.Presses += Probe.Deliveries; Probe.Pending = false; }
    }
}
'@
$click=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'window-backdrop-click.cs'))
Add-Type -TypeDefinition ($fixture+[Environment]::NewLine+$click+[Environment]::NewLine+'}')

$cases=@(
 # Initial hit, send-time hit, cursor X, delivered presses, moves, button pairs, expected receipt.
 @('obscured before move',99,99,100,1,0,0,$false),
 @('obscured after move',42,99,100,1,1,0,$false),
 @('pointer drifted',42,42,101,1,1,0,$false),
 @('one delivered press',42,42,100,1,1,1,$true),
 @('no delivered press',42,42,100,0,1,1,$false),
 @('two delivered presses',42,42,100,2,1,1,$false)
)
foreach($case in $cases){
 $label,$before,$after,$cursorX,$deliveries,$moves,$pairs,$expected=$case
 [BackdropClickTest.Probe]::Reset($before,$after,$cursorX,$deliveries)
 $received=[BackdropClickTest.Probe]::ClickReaches([BackdropClickTest.Probe]::Back,100,200)
 if($received -ne $expected -or [BackdropClickTest.Probe]::Moves -ne $moves -or
    [BackdropClickTest.Probe]::Downs -ne $pairs -or [BackdropClickTest.Probe]::Ups -ne $pairs){
  throw "Unexpected cursor, input or delivery for $label"
 }
 Write-Output "PASS $label (moves=$moves, down/up pairs=$pairs, delivered exactly once=$received)"
}
