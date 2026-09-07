@echo off
REM ============================================================
REM  PlakaTespit BEKCI kurulumu
REM  - Uygulama kapatilirsa en gec 1 dakika icinde yeniden baslatir
REM  - Bilgisayar acilip oturum acilinca otomatik baslatir
REM  Bu dosyayi PlakaTespit.exe ile AYNI klasorden calistirin.
REM  Kaldirmak icin: uninstall_watchdog.bat
REM ============================================================
setlocal
set EXEDIR=%~dp0
set EXE=%EXEDIR%PlakaTespit.exe
if not exist "%EXE%" (
  echo HATA: PlakaTespit.exe bulunamadi. Bu dosya exe ile ayni klasorde olmali.
  pause
  exit /b 1
)

REM --- Gizli baslatici VBS uret: exe calismiyorsa baslatir, konsol acmaz ---
> "%EXEDIR%watchdog.vbs" echo Set wmi = GetObject("winmgmts:\\.\root\cimv2")
>>"%EXEDIR%watchdog.vbs" echo Set procs = wmi.ExecQuery("SELECT * FROM Win32_Process WHERE Name='PlakaTespit.exe'")
>>"%EXEDIR%watchdog.vbs" echo If procs.Count = 0 Then
>>"%EXEDIR%watchdog.vbs" echo   Set sh = CreateObject("WScript.Shell")
>>"%EXEDIR%watchdog.vbs" echo   sh.CurrentDirectory = "%EXEDIR:~0,-1%"
>>"%EXEDIR%watchdog.vbs" echo   sh.Run """%EXE%""", 1, False
>>"%EXEDIR%watchdog.vbs" echo End If

REM --- Her 1 dakikada calisan bekci gorevi ---
schtasks /Create /TN "PlakaTespitWatchdog" /SC MINUTE /MO 1 /TR "wscript.exe \"%EXEDIR%watchdog.vbs\"" /F
if errorlevel 1 (
  echo HATA: Zamanlanmis gorev olusturulamadi. Yonetici olarak calistirmayi deneyin.
  pause
  exit /b 1
)

REM --- Oturum acilisinda otomatik baslat (kullanici Run anahtari, yonetici gerekmez) ---
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v PlakaTespitBaslat /t REG_SZ /d "wscript.exe \"%EXEDIR%watchdog.vbs\"" /f

REM --- Simdi de baslat (calismiyorsa) ---
wscript.exe "%EXEDIR%watchdog.vbs"

echo.
echo TAMAM: Bekci kuruldu.
echo  - Uygulama kapatilirsa 1 dakika icinde otomatik yeniden baslar.
echo  - Bilgisayar yeniden acildiginda otomatik baslar.
echo  - Uygulamayi GERCEKTEN kapatmak icin once uninstall_watchdog.bat calistirin.
pause
exit /b 0
