# Test the NSIS preinstall policy using isolated registry and installer doubles.
# Run with PowerShell 7 and Tauri's cached makensis. No registry changes.
param([string]$MakeNsis = (Join-Path $env:LOCALAPPDATA 'tauri/NSIS/makensis.exe'))
$ErrorActionPreference = 'Stop'
$hook = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'src-tauri/offline-runtime.nsh') -Encoding utf8 -Raw
$policy = $hook.Substring(0, $hook.IndexOf('; Use a content-specific icon'))
$policy = [regex]::Replace($policy, '(?ms)(!macro YunQiReadWebView2Version\r?\n).*?(  \$\{VersionCompare\})', '$1  StrCpy $4 $TestVersion' + "`r`n" + '$2')
$policy = [regex]::Replace($policy, '(?ms)(!macro YunQiInstallWebView2 payload\r?\n).*?(!macroend)', '$1  IntOp $TestInstalls $TestInstalls + 1' + "`r`n" + '  StrCpy $TestVersion $TestAfter' + "`r`n" + '$2')
$stage = Join-Path ([IO.Path]::GetTempPath()) ('yunqi-webview-policy-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    foreach ($mode in @('pinned','offline','upgrade')) {
        $exe = Join-Path $stage "$mode.exe"
        $nsi = Join-Path $stage "$mode.nsi"
        $modeDefines = switch ($mode) {
            pinned { '!define YUNQI_VERIFIED_WEBVIEW2 "unused"' + "`r`n" + '!define INSTALLWEBVIEW2MODE ""' }
            offline { '!define INSTALLWEBVIEW2MODE "offlineInstaller"' + "`r`n" + '!define WEBVIEW2INSTALLERPATH "unused"' }
            upgrade { '!define INSTALLWEBVIEW2MODE ""' }
        }
        $header = @"
Unicode true
SilentInstall silent
RequestExecutionLevel user
Name "YunQi WebView2 policy test"
OutFile "$exe"
"@
        $body = @'
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
Var TestVersion
Var TestAfter
Var TestInstalls
Var TestExpected
'@
        $section = @'
Section
  ${GetParameters} $0
  ${GetOptions} $0 "/initial=" $TestVersion
  ${GetOptions} $0 "/after=" $TestAfter
  ${GetOptions} $0 "/installs=" $TestExpected
  StrCpy $TestInstalls 0
  !insertmacro NSIS_HOOK_PREINSTALL
  ${If} $TestInstalls != $TestExpected
    SetErrorLevel 2
    Abort
  ${EndIf}
  SetErrorLevel 0
SectionEnd
'@
        ($header + "`r`n" + $body + "`r`n" + $modeDefines + "`r`n" + $policy + "`r`n" + $section) | Set-Content -LiteralPath $nsi -Encoding utf8BOM
        & $MakeNsis /V2 $nsi
        if ($LASTEXITCODE -ne 0) { throw "NSIS fixture compilation failed ($mode)" }
        $cases = @(
            @{ initial='147.0.0.0'; after='158.0.4370.45'; installs=0; exit=0 },
            @{ initial='147.0.3912.50'; after='158.0.4370.45'; installs=0; exit=0 },
            @{ initial='158.0.4370.45'; after='158.0.4370.45'; installs=0; exit=0 }
        )
        if ($mode -eq 'upgrade') {
            $cases += @(
                @{ initial='146.0.9999.99'; after='158.0.4370.45'; installs=0; exit=1 },
                @{ initial=''; after='158.0.4370.45'; installs=0; exit=1 }
            )
        } else {
            $cases += @(
                @{ initial='146.0.9999.99'; after='158.0.4370.45'; installs=1; exit=0 },
                @{ initial=''; after='158.0.4370.45'; installs=1; exit=0 },
                @{ initial='145.0.0.0'; after='146.0.9999.99'; installs=1; exit=1 },
                @{ initial=''; after=''; installs=1; exit=1 }
            )
        }
        foreach ($case in $cases) {
            $arguments = @('/S', "/initial=$($case.initial)", "/after=$($case.after)", "/installs=$($case.installs)")
            $proc = Start-Process -FilePath $exe -ArgumentList $arguments -Wait -PassThru
            if ($proc.ExitCode -ne $case.exit) { throw "FAIL $mode initial=$($case.initial) after=$($case.after): expected $($case.exit), got $($proc.ExitCode)" }
            Write-Output "PASS $mode initial=$($case.initial) after=$($case.after) exit=$($proc.ExitCode)"
        }
    }
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
