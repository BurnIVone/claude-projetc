#!/bin/bash
# Установщик: один клик → клонирует репо, ставит зависимости, запускает сервер + watcher
# Безопасный к повторному запуску.

set -e
cd "$(dirname "$0")"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

# Куда устанавливаем (домашняя папка пользователя)
INSTALL_DIR="$HOME/claude-orders"
REPO_URL="https://github.com/BurnIVone/claude-projetc.git"

echo ""
echo -e "${CYAN}═══════════════════════════════════════════════════${NC}"
echo -e "${CYAN}  🚀 Установка системы заказов «Подписка Claude»${NC}"
echo -e "${CYAN}═══════════════════════════════════════════════════${NC}"
echo ""

# 1. Проверка зависимостей
echo -e "${CYAN}[1/5]${NC} Проверка системных требований..."

if ! command -v git >/dev/null 2>&1; then
  echo -e "${RED}✗ git не установлен${NC}"
  echo "  Установи Command Line Tools: xcode-select --install"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} git $(git --version | awk '{print $3}')"

if ! command -v node >/dev/null 2>&1; then
  echo -e "${RED}✗ Node.js не установлен${NC}"
  echo "  Скачай и установи: https://nodejs.org/"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} node $(node --version)"

if ! command -v npm >/dev/null 2>&1; then
  echo -e "${RED}✗ npm не найден${NC}"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} npm $(npm --version)"
echo ""

# 2. Клонируем или обновляем репо
echo -e "${CYAN}[2/5]${NC} Получение исходного кода..."

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "  Папка $INSTALL_DIR уже существует — обновляю..."
  cd "$INSTALL_DIR"
  git pull --rebase
else
  if [ -d "$INSTALL_DIR" ]; then
    echo -e "${YELLOW}  ⚠ Папка $INSTALL_DIR существует, но не является git-репозиторием${NC}"
    BACKUP="$INSTALL_DIR.backup-$(date +%Y%m%d-%H%M%S)"
    echo "  Переименовываю старую папку в: $BACKUP"
    mv "$INSTALL_DIR" "$BACKUP"
  fi
  git clone "$REPO_URL" "$INSTALL_DIR"
  cd "$INSTALL_DIR"
fi
echo -e "  ${GREEN}✓${NC} Код получен в $INSTALL_DIR"
echo ""

# 3. Установка зависимостей
echo -e "${CYAN}[3/5]${NC} Установка зависимостей npm (~15 секунд)..."
npm install --silent 2>&1 | tail -3
echo -e "  ${GREEN}✓${NC} Зависимости установлены"
echo ""

# 4. Останавливаем старые процессы (если были)
echo -e "${CYAN}[4/5]${NC} Запуск сервера и watcher..."
# Убиваем старые процессы по PID-файлам
if [ -f "$INSTALL_DIR/.server.pid" ]; then
  OLD_PID=$(cat "$INSTALL_DIR/.server.pid")
  kill $OLD_PID 2>/dev/null && echo "  Старый сервер (PID $OLD_PID) остановлен" || true
  rm -f "$INSTALL_DIR/.server.pid"
fi
if [ -f "$INSTALL_DIR/.watcher.pid" ]; then
  OLD_PID=$(cat "$INSTALL_DIR/.watcher.pid")
  kill $OLD_PID 2>/dev/null && echo "  Старый watcher (PID $OLD_PID) остановлен" || true
  rm -f "$INSTALL_DIR/.watcher.pid"
fi

# Запускаем сервер в фоне с записью логов
mkdir -p "$INSTALL_DIR/logs"
nohup node "$INSTALL_DIR/server.js" > "$INSTALL_DIR/logs/server.log" 2>&1 &
SERVER_PID=$!
echo $SERVER_PID > "$INSTALL_DIR/.server.pid"
sleep 2

# Запускаем watcher в фоне
nohup bash "$INSTALL_DIR/watcher.sh" > "$INSTALL_DIR/logs/watcher.log" 2>&1 &
WATCHER_PID=$!
echo $WATCHER_PID > "$INSTALL_DIR/.watcher.pid"

echo -e "  ${GREEN}✓${NC} Сервер запущен (PID $SERVER_PID)"
echo -e "  ${GREEN}✓${NC} Watcher запущен (PID $WATCHER_PID)"
echo ""

# 5. Проверяем что сервер ответил
echo -e "${CYAN}[5/5]${NC} Проверка работоспособности..."
sleep 1
if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/instructions | grep -q "200"; then
  echo -e "  ${GREEN}✓${NC} Сервер отвечает на http://localhost:3000"
else
  echo -e "  ${YELLOW}⚠ Сервер не отвечает. Смотри логи: $INSTALL_DIR/logs/server.log${NC}"
fi
echo ""

# Открываем браузер
echo -e "${GREEN}═══════════════════════════════════════════════════${NC}"
echo -e "${GREEN}  ✅ Установка завершена!${NC}"
echo -e "${GREEN}═══════════════════════════════════════════════════${NC}"
echo ""
echo "  🌐 Открой в браузере:  http://localhost:3000"
echo "  📁 Папка проекта:      $INSTALL_DIR"
echo "  📋 Логи сервера:       $INSTALL_DIR/logs/server.log"
echo "  📋 Логи watcher:       $INSTALL_DIR/logs/watcher.log"
echo ""
echo "  🛑 Остановить всё:    $INSTALL_DIR/stop.command"
echo "  🔄 Перезапустить:     $INSTALL_DIR/setup.command"
echo ""
echo "  Watcher проверяет GitHub каждые 30 секунд и автоматически"
echo "  применяет обновления. Сервер при этом перезапускается."
echo ""

# Открываем сайт в браузере
sleep 1
open "http://localhost:3000" 2>/dev/null || true

echo "Это окно можно закрыть. Сервер продолжит работать в фоне."
echo ""
read -p "Нажми Enter чтобы закрыть это окно..." dummy
