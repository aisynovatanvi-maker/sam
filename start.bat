@echo off
cd /d "C:\xampp\htdocs\Site audit management"
powershell -NoProfile -Command "$dbReady = { Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue }; if (-not (& $dbReady)) { Start-Process -FilePath 'C:\xampp\mysql\bin\mysqld.exe' -ArgumentList '--defaults-file=C:\xampp\mysql\bin\my.ini','--console' -WorkingDirectory 'C:\xampp\mysql\bin' -WindowStyle Hidden; for ($i = 0; $i -lt 30; $i++) { if (& $dbReady) { break }; Start-Sleep -Seconds 1 } }; if (-not (& $dbReady)) { Write-Error 'MariaDB did not start on port 3306. Start MySQL manually and run start.bat again.'; exit 1 }"
if errorlevel 1 exit /b 1
npm run dev
pause
