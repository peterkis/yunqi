using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;
public sealed class InputBackdrop : Form
{
    [StructLayout(LayoutKind.Sequential)]
    private struct MessageSource { public int Device, Origin; }
    [DllImport("user32.dll")] private static extern UIntPtr GetMessageExtraInfo();
    [DllImport("user32.dll")] private static extern uint GetMessagePos();
    [DllImport("user32.dll")] private static extern bool GetCurrentInputMessageSource(out MessageSource source);

    private BackdropClickReceipt pending;
    public BackdropClickReceipt LastReceipt { get; private set; }
    protected override bool ShowWithoutActivation { get { return true; } }

    internal BackdropClickReceipt BeginReceipt(int x, int y)
    {
        if (pending != null) throw new InvalidOperationException("A backdrop click is still pending");
        var screen = new Point(x, y);
        LastReceipt = pending = new BackdropClickReceipt(Handle, screen, PointToClient(screen));
        return pending;
    }

    internal void EndReceipt() { pending = null; }

    private static Point MessagePoint(uint packed)
    {
        return new Point(unchecked((short)packed), unchecked((short)(packed >> 16)));
    }

    protected override void WndProc(ref Message message)
    {
        if (pending != null && (message.Msg == 0x201 || message.Msg == 0x202 || message.Msg == 0x203))
        {
            MessageSource source;
            bool injectedMouse = GetCurrentInputMessageSource(out source) && source.Device == 2 && source.Origin == 2;
            pending.Observe(message.Msg != 0x202, message.HWnd, GetMessageExtraInfo(),
                MessagePoint(GetMessagePos()), MessagePoint(unchecked((uint)message.LParam.ToInt64())), injectedMouse);
        }
        base.WndProc(ref message);
    }
}
public static partial class Probe {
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
   const int SimpleRegion=2, ComplexRegion=3;
   var region=CreateRectRgn(0,0,0,0);
   if(region==IntPtr.Zero)throw new InvalidOperationException("Cannot allocate a region probe for HWND "+hwnd);
   try{
     Rect bounds;
     int kind=GetWindowRgn(hwnd,region);
     if(kind!=SimpleRegion && kind!=ComplexRegion)
       throw new InvalidOperationException(String.Format("GetWindowRgn returned {0} for HWND {1} (expected a nonempty region)",kind,hwnd));
     kind=GetRgnBox(region,out bounds);
     if((kind!=SimpleRegion && kind!=ComplexRegion) || bounds.W<=0 || bounds.H<=0)
       throw new InvalidOperationException(String.Format("GetRgnBox returned {0} for HWND {1} with bounds ({2},{3},{4},{5})",kind,hwnd,bounds.L,bounds.T,bounds.R,bounds.B));
     return bounds;
   }finally{DeleteObject(region);}
 }
 public struct RegionSample { public Rect Region; public DateTimeOffset SampledAt; }
 public static RegionSample ReadTimedRegion(IntPtr hwnd){
   try{
     var region=RegionBounds(hwnd);
     return new RegionSample { Region=region, SampledAt=DateTimeOffset.UtcNow };
   }catch(Exception error){
     error.Data["NotchCareFailedAt"]=DateTimeOffset.UtcNow;
     throw;
   }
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
 [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
 public static IntPtr Hit(int x,int y){return GetAncestor(WindowFromPoint(new Pt(x,y)),2);}
 public static bool SetCursorPos(int x,int y){return YunQiVerification.IsolatedTestInput.Move(x,y);}
 [DllImport("user32.dll")] static extern bool GetCursorPos(out Pt point);
 public static Pt Cursor(){Pt p;if(!GetCursorPos(out p))throw new Exception("Cannot read pointer");return p;}
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 public static Rect Bounds(IntPtr h){Rect r;if(!GetWindowRect(h,out r))throw new Exception("No window");return r;}
 public static Rect Work(){Rect r;if(!SystemParametersInfo(48,0,out r,0))throw new Exception("No work area");return r;}
 public static void Drag(int x,int y,int endX,int endY){
   SetCursorPos(x,y);Thread.Sleep(120);YunQiVerification.IsolatedTestInput.Button(2);
   try{Thread.Sleep(250);for(int i=1;i<=18;i++){SetCursorPos(x+(endX-x)*i/18,y+(endY-y)*i/18);Thread.Sleep(16);}}finally{YunQiVerification.IsolatedTestInput.Button(4);}
   Thread.Sleep(220);
 }
 public static double Sample(IntPtr hwnd,int outsideX,int outsideY,int strip,bool click){
   var sw=Stopwatch.StartNew();
   SetCursorPos(outsideX,outsideY);
   if(click)YunQiVerification.IsolatedTestInput.Button(2);
   try {
     while(sw.ElapsedMilliseconds<1600){if(Bounds(hwnd).H==strip)return sw.Elapsed.TotalMilliseconds;Application.DoEvents();Thread.Sleep(1);}
     throw new Exception("Fold deadline missed");
   }finally{if(click)YunQiVerification.IsolatedTestInput.Button(4);}
 }
}
