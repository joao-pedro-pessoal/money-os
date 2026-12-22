@echo off
setlocal
cd /d "%~dp0"
title Money OS - Enable Banking, ambiente de testes
echo.
echo Este ensaio usa so bancos de teste. Nao use os dados do seu banco real.
echo No Enable Banking, a aplicacao tem de ser Sandbox e ter este endereco:
echo   http://localhost:3100/api/banking/callback
echo.
echo Na primeira vez e pedido o ficheiro .pem. Depois o Money OS lembra-se de onde esta.
echo.
call EXPERIMENTAR_BANCO.cmd --sandbox "%~1"
