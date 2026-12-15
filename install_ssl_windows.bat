@echo off
title Nexus POS - Install Localhost SSL Certificate
color 0B

echo ======================================================================
echo       NEXUS POS - USIMIKAJI WA CHETI CHA USALAMA (SSL HTTPS)
echo ======================================================================
echo.
echo Cheti hiki kitawezesha HTTPS kwenye kompyuta yako (localhost)
echo ili uweze kutumia Kamera ya Barcode Scanner na huduma zote za usalama
echo bila kizuizi chochote kwenye Google Chrome au Microsoft Edge.
echo.

set CERT_PATH=%~dp0certs\localhost.crt

if not exist "%CERT_PATH%" (
    echo [ERROR] Faili la cheti halijapatikana: %CERT_PATH%
    echo Tafadhali endesha kwanza: npm run generate-ssl
    pause
    exit /b 1
)

echo Inaomba ruhusa ya Administrator kuweka cheti kwenye Windows Trusted Root...
powershell -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command \"Import-Certificate -FilePath """%CERT_PATH%""" -CertStoreLocation cert:\LocalMachine\Root; Write-Host \"\"; Write-Host \"[OK] Cheti cha SSL kimesakinishwa kikamilifu kwenye Windows Trusted Root!\" -ForegroundColor Green; Write-Host \"Funga na ufungue tena kivinjari (Chrome/Edge) kisha ufungue https://localhost:3000 au https://localhost:3443\"; Start-Sleep -Seconds 5\"'"

echo.
echo Kama ulikubali (Yes) kwenye dirisha lililotokea, cheti kimesakinishwa!
echo.
pause
