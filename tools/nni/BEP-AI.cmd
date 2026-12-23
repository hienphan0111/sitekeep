@echo off
setlocal DisableDelayedExpansion
if /i not "%~x1"==".json" goto usage
if not "%~3"=="" goto usage
if /i "%~2"=="-DryRun" goto preview
if not "%~2"=="" goto usage
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -File "%~dp0BEP-AI.ps1" -JobPath "%~f1"
set "code=%errorlevel%"
pause
exit /b %code%

:preview
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -File "%~dp0BEP-AI.ps1" -JobPath "%~f1" -DryRun
exit /b %errorlevel%

:usage
echo Keo mot tep JSON da xuat tu NNI-CDE vao BEP-AI.cmd
echo BEP-AI.cmd "C:\Downloads\job.json" [-DryRun]
pause
exit /b 1
