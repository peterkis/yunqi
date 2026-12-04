$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'notch-care-geometry.ps1')
$inputJson=& node.exe (Join-Path $PSScriptRoot 'notch-care-test-shape.cjs')
if($LASTEXITCODE){throw 'Cannot read the production contour'}
$inputData=$inputJson | ConvertFrom-Json
$shape=$inputData.shape
$coordinates=[double[]]@($shape.points | ForEach-Object { $_[0]; $_[1] })
$inputData.sources | ConvertTo-Json
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NotchCareMutation {
 [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
 [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr dest,IntPtr first,IntPtr second,int mode);
 [DllImport("gdi32.dll")] static extern int OffsetRgn(IntPtr region,int x,int y);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr region);
 public static void Pixel(IntPtr region,int x,int y,bool add) {
   IntPtr pixel=CreateRectRgn(x,y,x+1,y+1);
   if(pixel==IntPtr.Zero)throw new Exception("Cannot allocate mutation pixel");
   try { if(CombineRgn(region,region,pixel,add?2:4)==0)throw new Exception("Cannot mutate pixel"); }
   finally { DeleteObject(pixel); }
 }
 public static void Shift(IntPtr region) {
   if(OffsetRgn(region,1,0)==0)throw new Exception("Cannot shift mutation region");
 }
}
'@
$passed=0
function Check([bool]$condition,[string]$message){
 if(!$condition){throw $message}
 $script:passed++
 Write-Output "PASS $message"
}
# Independently measured from the original contour using GetRgnBox and full
# PtInRegion scans: the geometric 386-DIP top edge is not the raster width.
foreach($case in @(@(96,386,38),@(120,482,47),@(144,576,56),@(168,674,65),@(192,770,74))){
 $dpi=$case[0]
 $width=[int][Math]::Floor((416*$dpi+48)/96)
 $height=[int][Math]::Floor((184*$dpi+48)/96)
 $region=[NotchCareRaster]::Expected($coordinates,$shape.width,$width,$height,$dpi)
 try {
   $bounds=[NotchCareRaster]::ReadBounds($region)
   Check ($bounds.Width -eq $case[1] -and $bounds.Height -eq $case[2]) "known native raster extent at DPI $dpi is $($case[1]) x $($case[2])"
   Check ([NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "the complete terminal region matches at DPI $dpi"
   $x=[int]($width/2); $y=[int][Math]::Round(18*$dpi/96)
   [NotchCareMutation]::Pixel($region,$x,$y,$false)
   $hole=[NotchCareRaster]::ReadBounds($region)
   Check ($hole.L -eq $bounds.L -and $hole.T -eq $bounds.T -and $hole.R -eq $bounds.R -and $hole.B -eq $bounds.B) "a missing interior pixel preserves the bounding box at DPI $dpi"
   Check (![NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "the same bounding box cannot hide a missing pixel at DPI $dpi"
   [NotchCareMutation]::Pixel($region,$x,$y,$true)
   Check ([NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "restoring the removed pixel restores the exact region at DPI $dpi"
   [NotchCareMutation]::Pixel($region,0,0,$true)
   Check (![NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "an extra outside pixel fails at DPI $dpi"
   [NotchCareMutation]::Pixel($region,0,0,$false)
   [NotchCareMutation]::Shift($region)
   Check (![NotchCareRaster]::Matches($region,$coordinates,$shape.width,$width,$height,$dpi)) "a one-pixel offset fails at DPI $dpi"
 } finally { [NotchCareRaster]::Release($region) }
}
Write-Output "$passed native raster assertions passed."
& node.exe --test (Join-Path $PSScriptRoot 'verify-window-geometry.test.cjs')
if($LASTEXITCODE){throw 'Native terminal-evidence protocol tests failed'}
