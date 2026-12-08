@echo off
cd /d "C:\xampp\htdocs\Site audit management"
npm run dev -w apps/api > api-dev.log 2>&1
