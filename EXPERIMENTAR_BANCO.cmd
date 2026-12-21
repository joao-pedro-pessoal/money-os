@echo off
setlocal
cd /d "%~dp0"
title Money OS - experimentar Importar, Banco (dados ficticios)
if not exist "node_modules\next" call npm ci || goto :falhou
if not exist ".local-checkpoints\bank-demo\node_modules\embedded-postgres" call npm install --prefix ".local-checkpoints\bank-demo" --no-audit --no-fund embedded-postgres@18.4.0-beta.17 || goto :falhou
node scripts\bank-demo.mjs %*
if errorlevel 1 goto :falhou
echo.
echo O ensaio terminou.
pause
exit /b 0
:falhou
echo.
echo Nao arrancou. Copie o texto acima e envie-o ao Claude.
pause
exit /b 1
