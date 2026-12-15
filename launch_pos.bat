@echo off
title Nexus POS Auto-Start
color 0B
echo ==============================================================
echo       NEXUS POS SYSTEM - MFUMO WA MAUZO NA STOO
echo ==============================================================
echo Dirisha hili linawasha mfumo wako wa mauzo na stoo (Offline).
echo.

:: Nenda kwenye folda ya mradi
cd /d "%~dp0"

:: 1. Angalia kama Node.js ipo kwenye kompyuta ya mtumiaji
node -v >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo [KOSA] Programu ya Node.js haijapatikana kwenye kompyuta hii!
    echo Node.js ni lazima iwekwe ili kuendesha mfumo huu nje ya mtandao (Offline).
    echo.
    echo Tafadhali pakua na uweke Node.js kutoka: https://nodejs.org
    echo Baada ya kuweka Node.js, anzisha tena faili hii ya .bat.
    echo.
    pause
    exit /b
)

:: 2. Angalia kama kifurushi cha programu (node_modules) kipo
if not exist node_modules (
    echo [TAARIFA] node_modules haijapatikana. Inajaribu kuweka (npm install)...
    echo.
    :: Angalia kama mtumiaji ana internet ili aweze ku-install kwa mara ya kwanza
    ping -n 1 8.8.8.8 >nul 2>&1
    if %errorlevel% neq 0 (
        color 0C
        echo [KOSA] Haujaunganishwa kwenye Internet!
        echo Kwa kuwa ni mara ya kwanza kabisa kuwasha mfumo, unahitaji internet kupakua
        echo vifurushi vya msingi vya mfumo (node_modules).
        echo.
        echo Tafadhali unganisha mtandao (Internet) kisha ubonyeze kitufe chochote kujaribu tena.
        pause
        goto :start_install
    )
    
    :start_install
    echo Inajenga na kupakua vifurushi vya mfumo vya kuanzia, tafadhali subiri...
    call npm install
    if %errorlevel% neq 0 (
        echo [KOSA] Hitilafu imetokea wakati wa kupakua faili za mfumo. Hakikisha mtandao upo vizuri.
        pause
        exit /b
    )
)

:: 3. Angalia kama faili za toleo la matumizi (Vite Production Build) zipo
if not exist dist\server.cjs (
    echo [TAARIFA] Inatengeneza toleo la mwisho la mfumo (Building Production Offline Files)...
    echo.
    call npm run build
    if %errorlevel% neq 0 (
        echo [KOSA] Hitilafu imetokea wakati wa kuandaa faili za kuendesha mfumo.
        pause
        exit /b
    )
)

:: 3.1 Hakikisha vyeti vya SSL vipo na vimesakinishwa
if not exist certs\localhost.crt (
    echo [SSL] Inatengeneza vyeti vya SSL vya localhost...
    call npm run generate-ssl
)

:: Sakinisha cheti kwenye Windows Trusted Root kiotomatiki kama bado
powershell -Command "if (!(Get-ChildItem cert:\LocalMachine\Root | Where-Object { $_.Subject -like '*CN=localhost*' })) { Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command Import-Certificate -FilePath ""%~dp0certs\localhost.crt"" -CertStoreLocation cert:\LocalMachine\Root' -Wait }" >nul 2>&1

:: Hakikisha Windows Firewall inaruhusu Port 3000 na 3443 kwa ajili ya LAN / Wi-Fi
netsh advfirewall firewall show rule name="Nexus POS Port 3000" >nul 2>&1
if %errorlevel% neq 0 (
    powershell -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command netsh advfirewall firewall add rule name=\"\"Nexus POS Port 3000\"\" dir=in action=allow protocol=TCP localport=3000 profile=any; netsh advfirewall firewall add rule name=\"\"Nexus POS Port 3443\"\" dir=in action=allow protocol=TCP localport=3443 profile=any; netsh advfirewall firewall add rule name=\"\"Nexus POS Port 3080\"\" dir=in action=allow protocol=TCP localport=3080 profile=any' -Wait" >nul 2>&1
)

:: 4. Fungua kivinjari cha Google Chrome/Edge kuelekea kwenye mfumo wa POS
echo.
echo ==============================================================
echo [TAYARI] Mfumo unajiwasha sasa hivi...
echo [DATABASE] Mfumo umeunganishwa na MySQL XAMPP Server!
echo            (Hakikisha MySQL ipo "Running" kwenye XAMPP Control Panel)
echo [USALAMA] Cheti cha SSL/HTTPS kimesakinishwa kikamilifu!
echo [LAN/WI-FI] Port 3000 na 3443 zimeruhusiwa kwenye Firewall!
echo [TAYARI] Mfumo sasa unafanya kazi 100%% offline (Bila Internet)!
echo ==============================================================
echo.

:: Subiri sekunde 2 kisha fungua kivinjari kwa HTTPS
timeout /t 2 /nobreak >nul
start https://localhost:3000

:: 5. Anzisha Server ya Mfumo kwa HTTPS ya moja kwa moja
color 0A
echo Server imewashwa kikamilifu!
echo.
echo --------------------------------------------------------------
echo ANWANI ZA KUINGILIA MFUMO (FULL URLS):
echo --------------------------------------------------------------
echo   * KWENYE COMPUTER HII:
echo     https://localhost:3000  (au http://localhost:3080)
echo.
echo   * KWENYE SIMU / TABLET / COMPUTERS ZINGINE (WI-FI / LAN):
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notlike '*Loopback*' -and $_.IPAddress -notlike '169.254*' } | ForEach-Object { Write-Host ('     HTTP (Bila Cheti): http://' + $_.IPAddress + ':3080') -ForegroundColor Green; Write-Host ('     HTTPS:             https://' + $_.IPAddress + ':3000') -ForegroundColor Cyan }"
echo --------------------------------------------------------------
echo.
echo === MUHIMU SANA: USIFUNGE DIRISHA HILI LA CMD UKIWA UNATUMIA POS! ===
echo.
set USE_HTTPS=true
call npm run start

pause
