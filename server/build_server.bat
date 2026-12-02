@echo off
rem Rebuilds server\ToeflServer.exe from ToeflServer.cs using the C# compiler that ships with
rem Windows (.NET Framework 4.x). Only needed if you change the server source.
setlocal
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
if not exist "%CSC%" (
  echo Could not find the .NET Framework C# compiler.
  exit /b 1
)
"%CSC%" /nologo /optimize+ /target:exe /platform:anycpu /out:"%~dp0ToeflServer.exe" "%~dp0ToeflServer.cs"
exit /b %ERRORLEVEL%
