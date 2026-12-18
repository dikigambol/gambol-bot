@echo off
setlocal

set SSH_HOST=root@185.205.222.42
set SSH_PORT=20192
set REMOTE_DIR=/root/gambol-bot

echo ==========================================
echo   Deploy Gambol Bot ke VPS Ubuntu
echo ==========================================
echo.

echo [1/3] Menyiapkan folder dan cek .env di VPS (%REMOTE_DIR%)...
ssh -p %SSH_PORT% %SSH_HOST% "mkdir -p %REMOTE_DIR% && if [ ! -f %REMOTE_DIR%/.env ]; then echo '[WARNING] File %REMOTE_DIR%/.env belum ditemukan di VPS! Pastikan .env sudah dibuat di server.'; else echo '[OK] File .env di VPS ditemukan dan akan tetap dipakai.'; fi"
if errorlevel 1 (
    echo [ERROR] Gagal terhubung ke SSH.
    pause
    exit /b 1
)

echo.
echo [2/3] Mengupload file project ke VPS (tanpa .env, node_modules, dan cache)...
scp -P %SSH_PORT% index.js package.json package-lock.json .gitignore README.md %SSH_HOST%:%REMOTE_DIR%/
if errorlevel 1 (
    echo [ERROR] Gagal upload file via SCP.
    pause
    exit /b 1
)
if exist "cookies.txt" (
    echo Mengupload cookies.txt ke VPS...
    scp -P %SSH_PORT% cookies.txt %SSH_HOST%:%REMOTE_DIR%/
)

echo.
echo [3/3] Cek/install Node.js, install dependencies, dan jalankan bot dengan systemd...
ssh -p %SSH_PORT% %SSH_HOST% "cd %REMOTE_DIR% && if ! command -v node >/dev/null 2>&1; then echo 'Node.js belum ada, menginstall Node.js 20 LTS...' && apt-get update && apt-get install -y curl ca-certificates && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs; fi && if ! command -v ffmpeg >/dev/null 2>&1; then echo 'Menginstall ffmpeg...' && apt-get update && apt-get install -y ffmpeg; fi && if ! command -v yt-dlp >/dev/null 2>&1; then echo 'Menginstall yt-dlp...' && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod a+rx /usr/local/bin/yt-dlp; else yt-dlp -U || true; fi && if ! command -v deno >/dev/null 2>&1; then if [ -x /root/.deno/bin/deno ]; then ln -sf /root/.deno/bin/deno /usr/local/bin/deno; else echo 'Menginstall deno...' && apt-get install -y unzip && curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh; fi; fi && npm install --omit=dev && printf '[Unit]\nDescription=Gambol Discord Bot\nAfter=network.target\n\n[Service]\nType=simple\nWorkingDirectory=%REMOTE_DIR%\nExecStart=/usr/bin/env node %REMOTE_DIR%/index.js\nRestart=always\nRestartSec=5\nEnvironment=NODE_ENV=production\n\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/gambol-bot.service && systemctl daemon-reload && systemctl enable gambol-bot && systemctl restart gambol-bot && systemctl status gambol-bot --no-pager && journalctl -u gambol-bot -n 15 --no-pager"
if errorlevel 1 (
    echo [ERROR] Gagal menjalankan bot di VPS.
    pause
    exit /b 1
)

echo.
echo ==========================================
echo   Deploy selesai! Bot berjalan di VPS.
echo ==========================================
pause
