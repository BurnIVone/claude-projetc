#!/bin/bash
# Watcher: каждые 30 секунд проверяет GitHub на новые коммиты.
# При обнаружении изменений: тянет код, переустанавливает зависимости (если изменился package.json),
# перезапускает сервер.

CHECK_INTERVAL=30
INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$INSTALL_DIR"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
}

restart_server() {
  log "Перезапуск сервера..."
  # Убиваем старый процесс
  if [ -f .server.pid ]; then
    OLD_PID=$(cat .server.pid)
    if kill -0 "$OLD_PID" 2>/dev/null; then
      kill "$OLD_PID"
      # Ждём до 5 секунд пока процесс закроется
      for i in 1 2 3 4 5; do
        if ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi
        sleep 1
      done
      kill -9 "$OLD_PID" 2>/dev/null || true
    fi
  fi
  # Запускаем новый
  nohup node server.js > logs/server.log 2>&1 &
  NEW_PID=$!
  echo $NEW_PID > .server.pid
  sleep 1
  if kill -0 "$NEW_PID" 2>/dev/null; then
    log "✓ Сервер перезапущен (PID $NEW_PID)"
  else
    log "✗ Сервер не запустился. Смотри logs/server.log"
  fi
}

log "🔍 Watcher запущен. Проверка обновлений каждые ${CHECK_INTERVAL} сек."
log "Репозиторий: $(git config --get remote.origin.url)"

# Самопроверка: чтобы watcher не убил сам себя при перезапуске
echo $$ > .watcher.pid

while true; do
  sleep $CHECK_INTERVAL

  # Получаем удалённые изменения, не применяя их
  if ! git fetch --quiet 2>/dev/null; then
    log "⚠ Не удалось связаться с GitHub. Повтор через ${CHECK_INTERVAL}с"
    continue
  fi

  LOCAL=$(git rev-parse HEAD 2>/dev/null)
  REMOTE=$(git rev-parse @{u} 2>/dev/null)

  if [ "$LOCAL" = "$REMOTE" ]; then
    # Нет изменений — молчим, не спамим логи
    continue
  fi

  log "🆕 Обнаружены обновления на GitHub"
  log "   Локально:  ${LOCAL:0:7}"
  log "   На сервере: ${REMOTE:0:7}"

  # Проверяем — изменился ли package.json (нужен ли npm install)
  NEED_INSTALL=0
  if git diff --name-only $LOCAL $REMOTE 2>/dev/null | grep -q "^package\.json$"; then
    NEED_INSTALL=1
  fi

  # Применяем изменения
  if git pull --rebase --quiet; then
    log "✓ Код обновлён"
    if [ "$NEED_INSTALL" = "1" ]; then
      log "📦 package.json изменился — переустановка зависимостей..."
      npm install --silent 2>&1 | tail -1
    fi
    restart_server
  else
    log "✗ Ошибка git pull. Возможно конфликт. Проверь вручную."
  fi
done
