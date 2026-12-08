@echo off
rem Potato editor: train my character rigging models (double-click). Saved with CRLF by the app.
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "PIP_DISABLE_PIP_VERSION_CHECK=1"
title 포테 스튜디오 - 캐릭터 움직이기 AI 가르치기
echo.
echo  ===== 포테 스튜디오: 캐릭터 움직이기 AI 가르치기 =====
echo.
if exist ".venv\Scripts\python.exe" goto run

rem Find Python 3.10 - 3.12 (py launcher first, then python on PATH)
set "PY="
for %%V in (3.12 3.11 3.10) do if not defined PY (
  py -%%V -c "import sys" >nul 2>&1 && set "PY=py -%%V"
)
if not defined PY (
  python -c "import sys; sys.exit(0 if (3,10) <= sys.version_info[:2] <= (3,12) else 1)" >nul 2>&1 && set "PY=python"
)
if not defined PY goto nopython

echo  [준비] 이 폴더 안에 학습용 파이썬 환경(.venv)을 만들어요. 처음 한 번만 해요.
%PY% -m venv .venv
if not exist ".venv\Scripts\python.exe" goto venvfail

:run
".venv\Scripts\python.exe" train.py %*
echo.
echo  다 끝났어요. 창을 닫으려면 아무 키나 누르세요.
pause >nul
exit /b 0

:nopython
echo  파이썬 3.10~3.12가 이 컴퓨터에 없어요.
echo.
echo  1. 지금 열리는 python.org 페이지에서 "Python 3.12.x" 의
echo     "Windows installer (64-bit)" 를 받아 설치해 주세요.
echo  2. 설치 첫 화면 아래의 "Add python.exe to PATH" 칸을 꼭 체크하고
echo     "Install Now" 를 눌러요.
echo  3. 설치가 끝나면 이 창을 닫고 학습하기.bat 을 다시 두 번 눌러요.
echo.
start "" "https://www.python.org/downloads/windows/"
echo  창을 닫으려면 아무 키나 누르세요.
pause >nul
exit /b 1

:venvfail
echo  학습용 파이썬 환경을 만들지 못했어요.
echo  폴더에 쓸 수 있는지 보고(예: C:\Program Files 안이면 다른 곳으로 옮겨요), 다시 두 번 눌러 주세요.
echo  .venv 폴더가 반쯤 만들어졌으면 지운 뒤에 다시 해요.
echo  창을 닫으려면 아무 키나 누르세요.
pause >nul
exit /b 1
