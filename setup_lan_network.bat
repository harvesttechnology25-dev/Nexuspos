@echo off
title Nexus POS - Usanidi na Utatuzi wa Mtandao wa Ndani (LAN / Wi-Fi)
color 0B

echo ======================================================================
echo       NEXUS POS - KUREKEBISHA NA KUWEZESHA MTANDAO WA LAN / WI-FI
echo ======================================================================
echo.
echo Faili hili linarekebisha kizuizi chochote kinachozuia simu, tablets,
echo au kompyuta zingine kwenye Wi-Fi/LAN moja kufungua mfumo wa POS.
echo.

:: Angalia kama ina haki za Administrator, kama haina jiinue kiotomatiki
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [TAARIFA] Inaomba ruhusa ya Administrator ili kufungua Port 3000 kwenye Windows Firewall...
    powershell -Command "Start-Process cmd -Verb RunAs -ArgumentList '/c \"\"%~f0\"\"' "
    exit /b
)

echo [1/3] Inafungua Port 3000 na 3443 kwenye Windows Defender Firewall...
netsh advfirewall firewall delete rule name="Nexus POS Port 3000" >nul 2>&1
netsh advfirewall firewall add rule name="Nexus POS Port 3000" dir=in action=allow protocol=TCP localport=3000 profile=any >nul 2>&1

netsh advfirewall firewall delete rule name="Nexus POS Port 3443" >nul 2>&1
netsh advfirewall firewall add rule name="Nexus POS Port 3443" dir=in action=allow protocol=TCP localport=3443 profile=any >nul 2>&1

netsh advfirewall firewall delete rule name="Nexus POS Port 3080" >nul 2>&1
netsh advfirewall firewall add rule name="Nexus POS Port 3080" dir=in action=allow protocol=TCP localport=3080 profile=any >nul 2>&1

echo [OK] Bandari za mtandao zimefunguliwa kikamilifu kwenye Firewall!
echo.

echo [2/3] Inakagua Aina ya Mtandao wa Windows (Network Profile)...
powershell -NoProfile -Command "Get-NetConnectionProfile | Select-Object InterfaceAlias, NetworkCategory"
echo.
echo [MUHIMU]: Kama mtandao wako umeandikwa 'Public', Windows inazuia vifaa vingine kuwasiliana.
echo Inabadilisha mtandao kuwa 'Private' (Mtandao wa Ndani/Ofisini unaoaminika)...
powershell -NoProfile -Command "Get-NetConnectionProfile | Set-NetConnectionProfile -NetworkCategory Private" >nul 2>&1
echo [OK] Mtandao umewekwa kuwa Private (Ruhusa kamili ya LAN)!
echo.

echo [3/3] ANWANI ZA MOJA KWA MOJA ZA KUTUMIA KWENYE SIMU / TABLET / LAPTOP ZINGINE:
echo ======================================================================
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notlike '*Loopback*' -and $_.IPAddress -notlike '169.254*' } | ForEach-Object { Write-Host ('   >>> Fungua:  http://' + $_.IPAddress + ':3000') -ForegroundColor Green; Write-Host ('   >>> Au HTTPS: https://' + $_.IPAddress + ':3443') -ForegroundColor Cyan; Write-Host '' }"
echo ======================================================================
echo.
echo DOKEZO MUHIMU ZAIDI:
echo 1. Hakikisha simu/laptop ipo kwenye Wi-Fi ile ile kama kompyuta hii.
echo 2. Tumia 'http://' (mfano: http://192.168.1.15:3000) badala ya 'https://' ili kuepuka onyo la cheti cha SSL.
echo 3. Usiandike 'localhost' kwenye simu; andika IP address iliyoonyeshwa hapo juu.
echo 4. Ikiwa unatumia Wi-Fi ya simu (Hotspot) au router yenye 'AP Isolation' / 'Guest Network', zima chaguo hilo kwenye mipangilio ya router.
echo.
echo Bonyeza kitufe chochote kutoka...
pause >nul
