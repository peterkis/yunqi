# Validate each sampled input region against the compact notch dimensions.
function Assert-NotchCareSample($Sample,$Initial,[int]$CanvasWidth) {
 if($Sample.top -ne $Initial.T -or [Math]::Abs($Sample.height-$Initial.H) -gt 1 -or
   [Math]::Abs($Sample.left+$Sample.right-$CanvasWidth) -gt 2){
   throw ('A care frame changed height, top or center at {0} ms (width={1}, height={2}, top={3}, left={4}, right={5})' -f
     $Sample.milliseconds,$Sample.width,$Sample.height,$Sample.top,$Sample.left,$Sample.right)
 }
}

# Both readings come from the same monotonic acceptance stopwatch.
function Get-NotchCareGeometryTimeout([long]$TerminalAtMs,[long]$NowMs,[int]$LimitMs=[int]::MaxValue) {
 $elapsed=$NowMs-$TerminalAtMs
 $remaining=15000-$elapsed
 if($elapsed -lt 0 -or $remaining -le 0){throw 'The care geometry verification deadline elapsed'}
 [int][Math]::Min([long]$LimitMs,$remaining)
}

# Reject incomplete or stale IPC evidence before using any raster coordinates.
function Test-NotchCareTerminal($Snapshot,[int]$ProcessId,[long]$BaselineEpoch) {
 function IsFiniteNumber($value) {
   return (($value -is [int] -or $value -is [long] -or $value -is [double] -or $value -is [decimal]) -and
     ![double]::IsNaN([double]$value) -and ![double]::IsInfinity([double]$value))
 }
 function IsSafeInteger($value) {
   return ((IsFiniteNumber $value) -and $value -ge 0 -and $value -le 9007199254740991 -and [Math]::Truncate([double]$value) -eq $value)
 }
 if($Snapshot -isnot [pscustomobject] -or !(IsSafeInteger $Snapshot.processId) -or $Snapshot.processId -ne $ProcessId -or
   $Snapshot.claimed -isnot [bool] -or !$Snapshot.claimed -or $Snapshot.enabledHour -isnot [string]){return $false}
 $enabled=[datetime]::MinValue
 if(![datetime]::TryParseExact($Snapshot.enabledHour,"yyyy-MM-dd'T'HH",[Globalization.CultureInfo]::InvariantCulture,
   [Globalization.DateTimeStyles]::None,[ref]$enabled)){return $false}
 $frame=$Snapshot.frame
 if($frame -isnot [pscustomobject] -or !(IsSafeInteger $frame.epoch) -or $frame.epoch -le $BaselineEpoch -or
   !(IsSafeInteger $frame.sequence) -or $frame.sequence -le 0 -or $frame.commit -isnot [bool] -or !$frame.commit -or
   $frame.settledCompact -isnot [bool] -or $frame.settledCompact){return $false}
 $shape=$frame.shape
 if($shape -isnot [pscustomobject] -or !(IsFiniteNumber $shape.width) -or $shape.width -ne 372 -or
   !(IsFiniteNumber $shape.height) -or $shape.height -ne 36 -or !(IsFiniteNumber $shape.radius) -or $shape.radius -ne 18 -or
   $shape.points -isnot [array] -or $shape.points.Count -lt 3 -or $shape.points.Count -gt 256){return $false}
 foreach($point in $shape.points) {
   if($point -isnot [array] -or $point.Count -ne 2 -or !(IsFiniteNumber $point[0]) -or !(IsFiniteNumber $point[1]) -or
     $point[0] -lt -10.01 -or $point[0] -gt 382.01 -or $point[1] -lt -0.01 -or $point[1] -gt 36.01){return $false}
 }
 return $true
}

# Exact raster oracle for an owner-confirmed terminal notch frame.
# Use 25 independent polygon translations, unlike the host's separable dilation.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NotchCareRaster {
 [StructLayout(LayoutKind.Sequential)] public struct Point { public int X,Y; }
 [StructLayout(LayoutKind.Sequential)] public struct Bounds {
   public int L,T,R,B;
   public int Width { get { return R-L; } }
   public int Height { get { return B-T; } }
 }
 [DllImport("gdi32.dll")] static extern IntPtr CreatePolygonRgn(Point[] points,int count,int mode);
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr dest,IntPtr first,IntPtr second,int mode);
 [DllImport("gdi32.dll")] static extern int OffsetRgn(IntPtr region,int x,int y);
 [DllImport("gdi32.dll")] static extern int EqualRgn(IntPtr first,IntPtr second);
 [DllImport("gdi32.dll")] static extern int GetRgnBox(IntPtr region,out Bounds bounds);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr region);
 [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr hwnd,IntPtr region);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd,out Bounds bounds);
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
 static IntPtr Own(IntPtr value) { if(value==IntPtr.Zero)throw new Exception("Cannot allocate raster oracle"); return value; }
 static void Combine(IntPtr result,IntPtr a,IntPtr b,int mode) {
   if(CombineRgn(result,a,b,mode)==0)throw new Exception("Cannot combine raster oracle");
 }
 public static void Release(IntPtr value) { if(value!=IntPtr.Zero)DeleteObject(value); }
 public static Bounds ReadBounds(IntPtr region) {
   Bounds bounds;
   if(GetRgnBox(region,out bounds)<=1)throw new Exception("Expected a nonempty notch region");
   return bounds;
 }
 // The caller owns the returned HRGN. Every temporary polygon is released here.
 public static IntPtr Expected(double[] coordinates,double bodyWidth,int width,int height,int dpi) {
   if(coordinates.Length<6 || coordinates.Length>512 || coordinates.Length%2!=0 ||
      dpi<=0 || width<=0 || height<=0)throw new ArgumentException("Invalid raster oracle input");
   double scale=dpi/96.0;
   double left=(width-bodyWidth*scale)/2.0;
   Point[] points=new Point[coordinates.Length/2];
   for(int i=0;i<points.Length;i++) {
     points[i]=new Point {
       X=checked((int)Math.Round(left+coordinates[i*2]*scale,MidpointRounding.AwayFromZero)),
       Y=checked((int)Math.Round(coordinates[i*2+1]*scale,MidpointRounding.AwayFromZero))
     };
   }
   IntPtr result=Own(CreateRectRgn(0,0,0,0));
   try {
     // The antialias fringe is two physical pixels at every DPI.
     for(int dx=-2;dx<=2;dx++)for(int dy=-2;dy<=2;dy++) {
       IntPtr copy=Own(CreatePolygonRgn(points,points.Length,2));
       try {
         if(OffsetRgn(copy,dx,dy)==0)throw new Exception("Cannot translate raster oracle");
         Combine(result,result,copy,2);
       } finally { Release(copy); }
     }
     IntPtr clip=Own(CreateRectRgn(0,0,width,height));
     try { Combine(result,result,clip,1); } finally { Release(clip); }
     return result;
   } catch { Release(result); throw; }
 }
 public static bool Matches(IntPtr actual,double[] coordinates,double bodyWidth,int width,int height,int dpi) {
   IntPtr expected=Expected(coordinates,bodyWidth,width,height,dpi);
   try { return EqualRgn(actual,expected)!=0; } finally { Release(expected); }
 }
 public static Bounds VerifyWindow(IntPtr hwnd,double[] coordinates,double bodyWidth) {
   Bounds canvas;
   uint dpi=GetDpiForWindow(hwnd);
   if(dpi==0 || !GetClientRect(hwnd,out canvas))throw new Exception("Cannot read the native notch canvas");
   IntPtr actual=Own(CreateRectRgn(0,0,0,0));
   try {
     if(GetWindowRgn(hwnd,actual)<=1 || !Matches(actual,coordinates,bodyWidth,canvas.Width,canvas.Height,checked((int)dpi)))
       throw new Exception("Native hit region differs from the accepted terminal contour");
     return ReadBounds(actual);
   } finally { Release(actual); }
 }
}
'@
