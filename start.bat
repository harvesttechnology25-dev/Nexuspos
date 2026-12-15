@echo off
setlocal enabledelayedexpansion
title Nexus POS - Server Launcher
color 0B

echo ==============================================================
echo        NEXUS POINT OF SALE - SYSTEM LAUNCHER
echo ==============================================================
echo.

:: 1. Angalia kama Node.js ipo
where node >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo [KOSA KUBWA] Node.js haijapatikana kwenye kompyuta hii!
    echo Tafadhali pakua na usakinishe Node.js kutoka: https://nodejs.org
    echo Kisha fungua tena faili hili la start.bat.
    echo.
    pause
    exit /b 1
)

:: 2. Angalia kama node_modules zipo
if not exist "node_modules\" (
    echo [TAARIFA] Vifurushi vya mfumo (node_modules) havipo.
    echo Inaanza kupakua vifurushi (npm install --legacy-peer-deps)... Tafadhali subiri...
    echo.
    call npm install --legacy-peer-deps
    if %errorlevel% neq 0 (
        color 0C
        echo.
        echo [KOSA] Kushindwa kupakua vifurushi. Hakikisha mtandao upo sawa.
        echo.
        pause
        exit /b 1
    )
)

:: 3. Angalia kama faili za dist/server.cjs zipo
if not exist "dist\server.cjs" (
    echo [TAARIFA] Faili za Build hazijapatikana. Inajenga mfumo sasa hivi...
    echo Inakimbiza: npm run build...
    echo.
    call npm run build
    if %errorlevel% neq 0 (
        color 0C
        echo.
        echo [KOSA LA BUILD] Hitilafu imetokea wakati wa ku-build mfumo.
        echo Ikiwa kosa linahusu Tailwind CSS, endesha amri hii kwenye CMD:
        echo   npm install -D tailwindcss@3.4.17 --legacy-peer-deps
        echo Kisha endesha tena: npm run build
        echo.
        pause
        exit /b 1
    )
    echo [SAFI] Build imekamilika vizuri!
    echo.
)

:: 4. Fungua Browser baada ya sekunde 2
echo Inafungua mfumo kwenye Browser...
start "" http://localhost:3000

:: Hakikisha Windows Defender Firewall inaruhusu Port 3000 kwa ajili ya LAN / Wi-Fi
netsh advfirewall firewall show rule name="Nexus POS Port 3000" >nul 2>&1
if %errorlevel% neq 0 (
    powershell -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command netsh advfirewall firewall add rule name=\"\"Nexus POS Port 3000\"\" dir=in action=allow protocol=TCP localport=3000 profile=any' -Wait" >nul 2>&1
)

:: 5. Washa Server
color 0A
echo.
echo ==============================================================
echo [TAYARI] Mfumo wa POS umewashwa (Port 3000)!
echo Localhost: http://localhost:3000
echo.
echo MTANDAO WA NDANI (LAN / WI-FI) KWA SIMU NA COMPUTERS ZINGINE:
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notlike '*Loopback*' -and $_.IPAddress -notlike '169.254*' } | ForEach-Object { Write-Host (' >>> Fungua kwenye Simu/PC: http://' + $_.IPAddress + ':3000') -ForegroundColor Green }"
echo.
echo *** USIFUNGE DIRISHA HILI LA CMD WAKATI UNATUMIA POS ***
echo ==============================================================
echo.

call npm run start

:: Ikitokea server imezimika au imepata hitilafu, zuia dirisha lisijifunge mara moja
if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [TAHADHARI] Server imesimama au imekumbana na hitilafu.
    echo Angalia ujumbe hapo juu ili kuona chanzo cha kosa.
    echo.
)

pause
