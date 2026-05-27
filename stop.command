#!/bin/bash
# Остановка сервера и watcher.

cd "$(dirname "$0")"
echo "Остановка системы заказов..."

if [ -f .watcher.pid ]; then
  PID=$(cat .watcher.pid)
  kill $PID 2>/dev/null && echo "✓ Watcher остановлен (PID $PID)" || echo "⚠ Watcher уже остановлен"
  rm -f .watcher.pid
fi

if [ -f .server.pid ]; then
  PID=$(cat .server.pid)
  kill $PID 2>/dev/null && echo "✓ Сервер остановлен (PID $PID)" || echo "⚠ Сервер уже остановлен"
  rm -f .server.pid
fi

# Подстраховка: убиваем все node-процессы которые могли отвязаться
pkill -f "node server.js" 2>/dev/null && echo "  (Убраны висящие процессы node)" || true
pkill -f "watcher.sh" 2>/dev/null || true

echo ""
echo "Готово. Чтобы запустить снова — двойной клик по setup.command"
echo ""
read -p "Нажми Enter чтобы закрыть..." dummy
