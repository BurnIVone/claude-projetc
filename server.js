/**
 * Локальный сервер: Подписка Claude (v3)
 * Запуск: npm install && npm start → http://localhost:3000
 *
 * Логика:
 * - Любой 16-значный код принимается (Digiseller API подключим позже)
 * - Один код = один заказ (state machine: new → pending → work → done)
 * - Повторный ввод кода показывает соответствующий экран
 */

const express = require('express');
const session = require('express-session');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// =============================================================
// КОНФИГ
// =============================================================
const PORT = process.env.PORT || 3000;
// Куда сохранять данные: на Render используем персистентный диск, локально — рядом с файлом
const DATA_DIR = process.env.RENDER ? '/opt/render/project/src/data-disk' : __dirname;
const DATA_FILE = path.join(DATA_DIR, 'data.json');
// Создаём папку если её нет (для первого запуска на Render)
try { if (!require('fs').existsSync(DATA_DIR)) require('fs').mkdirSync(DATA_DIR, { recursive: true }); } catch(e) {}

const DEFAULT_INSTRUCTIONS = `Здравствуйте! Спасибо за покупку.

Пожалуйста, укажите в поле ниже:
1. Ваш email (привязанный к Claude)
2. Желаемый тариф (Pro / Max)
3. Срок продления

После отправки заявка попадёт к нам в работу.`;

const DEFAULT_PASS = 'admin123';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// =============================================================
// ХРАНИЛИЩЕ
// =============================================================
let store = {
  instructions: DEFAULT_INSTRUCTIONS,
  password: DEFAULT_PASS,
  orders: [],
  nextOrderNum: 1,
};

function loadStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      store = { ...store, ...parsed };
    }
  } catch (e) {
    console.error('⚠️  Ошибка чтения data.json:', e.message);
    try { fs.copyFileSync(DATA_FILE, DATA_FILE + '.bak'); } catch(_){}
  }
}

let saveTimer = null;
function saveStore() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveStoreSync, 100);
}
function saveStoreSync() {
  clearTimeout(saveTimer);
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('⚠️  Ошибка записи data.json:', e.message);
  }
}
loadStore();

// =============================================================
// УТИЛИТЫ
// =============================================================
function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
function normalizeCode(raw) { return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function formatCode(raw) {
  const r = normalizeCode(raw);
  return r.match(/.{1,4}/g)?.join('-') || r;
}
function isValidCode(raw) {
  const n = normalizeCode(raw);
  return n.length === 16 && /^[A-Z0-9]+$/.test(n);
}
function findOrderByCode(code) {
  return store.orders.find(o => o.code === code);
}

// =============================================================
// ПРИЛОЖЕНИЕ
// =============================================================
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 7 },
}));

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}

// =============================================================
// ПУБЛИЧНЫЕ API
// =============================================================

/**
 * POST /api/check-code
 * Принимает код, возвращает что показывать клиенту:
 *   { state: 'form', code, instructions }     — заказа нет, показать форму
 *   { state: 'pending', code, orderNumber }   — заказ создан, показать "Ожидайте"
 *   { state: 'work', code, orderNumber }      — админ взял в работу, показать "Ожидайте"
 *   { state: 'done', code, orderNumber }      — заказ выполнен
 */
app.post('/api/check-code', (req, res) => {
  const code = normalizeCode(req.body.code);
  if (!isValidCode(code)) {
    return res.status(400).json({ ok: false, error: 'Код должен содержать 16 символов (буквы и цифры)' });
  }

  const order = findOrderByCode(code);
  if (!order) {
    return res.json({
      ok: true,
      state: 'form',
      code: formatCode(code),
      instructions: store.instructions
    });
  }

  // Заказ существует — возвращаем его статус
  return res.json({
    ok: true,
    state: order.status,
    code: formatCode(code),
    orderNumber: order.id,
  });
});

/**
 * POST /api/submit-order
 * Принимает {code, text}, создаёт заказ со статусом 'pending'.
 * Если код уже использован — отдаёт состояние существующего заказа.
 */
app.post('/api/submit-order', (req, res) => {
  const code = normalizeCode(req.body.code);
  const text = String(req.body.text || '').trim();

  if (!isValidCode(code)) return res.status(400).json({ ok: false, error: 'Неверный формат кода' });
  if (!text) return res.status(400).json({ ok: false, error: 'Текст не может быть пустым' });
  if (text.length > 10000) return res.status(400).json({ ok: false, error: 'Текст слишком длинный (макс. 10 000 символов)' });

  // Защита от повторной отправки
  const existing = findOrderByCode(code);
  if (existing) {
    return res.status(409).json({
      ok: false,
      error: 'Заказ с этим кодом уже создан',
      state: existing.status,
      orderNumber: existing.id,
    });
  }

  const order = {
    id: store.nextOrderNum,
    code,
    text,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  store.orders.unshift(order);
  store.nextOrderNum += 1;
  saveStoreSync();

  res.json({ ok: true, orderNumber: order.id, code: formatCode(code), state: 'pending' });
});

// Кнопка "Создать тестовый код" на витрине — просто генерирует случайный 16-символьный код
// (не записывает в систему, потому что любой код принимается)
app.post('/api/dev/test-code', (req, res) => {
  let code, attempts = 0;
  do {
    code = randomCode();
    attempts++;
    if (attempts > 50) return res.status(500).json({ ok: false, error: 'Не удалось сгенерировать код' });
  } while (store.orders.some(o => o.code === code));
  res.json({ ok: true, code: formatCode(code) });
});

app.get('/api/instructions', (req, res) => {
  res.json({ instructions: store.instructions });
});

// =============================================================
// АДМИН АВТОРИЗАЦИЯ
// =============================================================
app.post('/api/admin/login', (req, res) => {
  if (String(req.body.password || '') === store.password) {
    req.session.isAdmin = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ ok: false, error: 'Неверный пароль' });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/admin/me', (req, res) => {
  res.json({ isAdmin: !!(req.session && req.session.isAdmin) });
});

// =============================================================
// АДМИН: инструкция
// =============================================================
app.put('/api/admin/instructions', requireAdmin, (req, res) => {
  const text = String(req.body.instructions || '').trim();
  if (!text) return res.status(400).json({ ok: false, error: 'Пусто' });
  store.instructions = text;
  saveStoreSync();
  res.json({ ok: true });
});

// =============================================================
// АДМИН: заказы
// =============================================================
const VALID_STATUSES = ['pending', 'work', 'done'];

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const { status, search } = req.query;
  let list = store.orders;
  if (status && VALID_STATUSES.includes(status)) {
    list = list.filter(o => o.status === status);
  }
  if (search) {
    const s = String(search).toLowerCase().trim();
    const sClean = s.replace(/[-#]/g, '');
    list = list.filter(o =>
      o.code.toLowerCase().includes(sClean) ||
      o.text.toLowerCase().includes(s) ||
      String(o.id).includes(s)
    );
  }
  list = list.slice(0, 500);
  res.json({
    orders: list.map(o => ({
      id: o.id,
      number: o.id,
      code: o.code,
      formatted: formatCode(o.code),
      text: o.text,
      status: o.status,
      createdAt: o.createdAt,
    })),
  });
});

app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const total = store.orders.length;
  const p = store.orders.filter(o => o.status === 'pending').length;
  const w = store.orders.filter(o => o.status === 'work').length;
  const d = store.orders.filter(o => o.status === 'done').length;
  res.json({ total, pending: p, work: w, done: d });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const status = String(req.body.status);
  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({ ok: false, error: 'Неверный статус' });
  }
  const order = store.orders.find(o => o.id === id);
  if (!order) return res.status(404).json({ ok: false, error: 'Заказ не найден' });
  order.status = status;
  saveStoreSync();
  res.json({ ok: true });
});

app.delete('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const before = store.orders.length;
  store.orders = store.orders.filter(o => o.id !== id);
  if (store.orders.length !== before) saveStoreSync();
  res.json({ ok: true, deleted: before - store.orders.length });
});

app.delete('/api/admin/orders', requireAdmin, (req, res) => {
  store.orders = [];
  store.nextOrderNum = 1;
  saveStoreSync();
  res.json({ ok: true });
});

app.get('/api/admin/orders.csv', requireAdmin, (req, res) => {
  const statusRu = { pending: 'В обработке', work: 'В работе', done: 'Готов' };
  const header = ['Номер', 'Код', 'Статус', 'Дата', 'Текст'];
  const lines = [header.join(',')];
  for (const o of store.orders) {
    const date = new Date(o.createdAt).toLocaleString('ru-RU');
    const text = '"' + String(o.text).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
    lines.push([o.id, formatCode(o.code), statusRu[o.status] || o.status, date, text].join(','));
  }
  const csv = '\uFEFF' + lines.join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="orders_${new Date().toISOString().slice(0,10)}.csv"`);
  res.send(csv);
});

// =============================================================
// АДМИН: настройки
// =============================================================
app.put('/api/admin/password', requireAdmin, (req, res) => {
  const np = String(req.body.password || '');
  if (np.length < 4) return res.status(400).json({ ok: false, error: 'Пароль должен быть от 4 символов' });
  store.password = np;
  saveStoreSync();
  res.json({ ok: true });
});

// =============================================================
// СТАТИКА И СТАРТ
// =============================================================
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log('');
  console.log('═══════════════════════════════════════════════════');
  console.log('  🚀 Подписка Claude — сервер запущен');
  console.log('═══════════════════════════════════════════════════');
  console.log(`  Откройте в браузере: http://localhost:${PORT}`);
  console.log(`  Хранилище:           ${DATA_FILE}`);
  console.log(`  Пароль админки:      ${store.password === DEFAULT_PASS ? 'admin123 (поменяйте в админке!)' : '••••••• (изменён)'}`);
  console.log('═══════════════════════════════════════════════════');
  console.log('');
});
