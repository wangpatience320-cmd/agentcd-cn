@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "dist\web\index.html" (
  echo [AgentCD-CN] 首次运行，正在安装依赖并构建...
  call npm install
  call npm run build
)
node bin\agentcd-cn.mjs tray
