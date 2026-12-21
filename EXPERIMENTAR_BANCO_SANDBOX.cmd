@echo off
setlocal
cd /d "%~dp0"
title Money OS - Enable Banking, ambiente de testes
echo.
echo Este ensaio usa so bancos de teste. Nao use os dados do seu banco real.
echo No Enable Banking, a aplicacao tem de ser Sandbox e ter este endereco:
echo   http://localhost:3100/api/banking/callback
echo.
set "CHAVE=%~1"
if not defined CHAVE set /p "CHAVE=Arraste para aqui o ficheiro .pem e carregue em Enter: "
if not defined CHAVE exit /b 1
set "CHAVE=%CHAVE:"=%"
call EXPERIMENTAR_BANCO.cmd --sandbox "%CHAVE%"
