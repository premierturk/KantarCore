@echo off
REM PlakaTespit bekcisini kaldirir. Bundan sonra uygulama kapatilabilir.
schtasks /Delete /TN "PlakaTespitWatchdog" /F
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v PlakaTespitBaslat /f 2>nul
del "%~dp0watchdog.vbs" 2>nul
echo TAMAM: Bekci kaldirildi. Uygulamayi artik kalici olarak kapatabilirsiniz.
pause
