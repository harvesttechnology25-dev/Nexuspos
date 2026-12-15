@echo off
title Nexus POS (HTTPS Secure Mode) - Launching System
color 0A

echo ======================================================================
echo          NEXUS POS SYSTEM - MFUMO WA MAUZO NA STOO (HTTPS)
echo ======================================================================
echo.
echo [1/3] Inathibitisha vyeti vya SSL HTTPS...
if not exist "%~dp0certs\localhost.crt" (
    echo Vyeti havipo, vinatengenezwa sasa...
    node "%~dp0scripts\generate-ssl.js"
)

echo.
echo [2/3] Inaanza seva salama (HTTPS Server kwenye port 3000)...
set USE_HTTPS=true
start /B node dist/server.cjs > pos_https_server.log 2>&1

echo.
echo [3/3] Inasubiri seva iwake...
timeout /t 3 /nobreak >nul

echo.
echo ======================================================================
echo Mfumo umewashwa kwa HTTPS salama!
echo.
echo [1] Kwenye Computer Hii (Localhost):
echo     https://localhost:3000
echo     https://127.0.0.1:3000
echo.
echo [2] Kwenye Simu / Tablet / Computer Nyingine kupitia Wi-Fi / LAN:
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notlike '*Loopback*' -and $_.IPAddress -notlike '169.254*' } | ForEach-Object { Write-Host ('     https://' + $_.IPAddress + ':3000') -ForegroundColor Yellow }"
echo ======================================================================
echo.

start https://localhost:3000
pause
