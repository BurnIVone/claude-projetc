// =============================================================
// Клиент-сервер взаимодействие (v3)
// =============================================================

let currentFilter = 'all';
let activeCode = null;
let searchTimer = null;
let expandedOrderId = null;

// ---------- HTTP-хелперы ----------
async function api(method, url, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    showToast('Сервер не отвечает', true);
    throw e;
  }
  let data = {};
  try { data = await res.json(); } catch (e) {}
  return { ok: res.ok, status: res.status, data };
}

// ---------- УТИЛИТЫ ----------
function showToast(msg, isError) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('err', !!isError);
  t.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => t.classList.remove('show'), 2400);
}

function switchView(view) {
  document.getElementById('view-client').classList.toggle('hidden', view !== 'client');
  document.getElementById('view-admin').classList.toggle('hidden', view !== 'admin');
  document.getElementById('nav-client').classList.toggle('active', view === 'client');
  document.getElementById('nav-admin').classList.toggle('active', view === 'admin');
  if (view === 'admin') checkAdminSession();
}

function formatCodeInput(input) {
  let v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.length > 16) v = v.slice(0, 16);
  const parts = [];
  for (let i = 0; i < v.length; i += 4) parts.push(v.slice(i, i + 4));
  input.value = parts.join('-');
}
function rawCode(formatted) {
  return String(formatted || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function showStep(name) {
  ['step-code', 'step-form', 'step-pending', 'step-done'].forEach(id => {
    document.getElementById(id).classList.toggle('hidden', id !== 'step-' + name);
  });
}

// =============================================================
// ВИТРИНА КЛИЕНТА
// =============================================================

// Главная функция: проверяет код и решает какой экран показать
async function submitCode() {
  const inp = document.getElementById('code-input');
  const code = rawCode(inp.value);
  const errEl = document.getElementById('code-error');
  const btn = document.getElementById('btn-check-code');
  errEl.classList.remove('show');
  inp.classList.remove('error-state');

  if (!code) {
    errEl.textContent = 'Введите код заказа';
    errEl.classList.add('show'); inp.classList.add('error-state'); return;
  }
  if (code.length !== 16) {
    errEl.textContent = 'Код должен содержать ровно 16 символов';
    errEl.classList.add('show'); inp.classList.add('error-state'); return;
  }

  btn.disabled = true;
  const { ok, data } = await api('POST', '/api/check-code', { code });
  btn.disabled = false;

  if (!ok || !data.ok) {
    errEl.textContent = data.error || 'Ошибка проверки кода';
    errEl.classList.add('show'); inp.classList.add('error-state');
    return;
  }

  activeCode = code;
  // Маршрутизация по состоянию заказа
  routeByState(data);
}

// Распределяет клиента по экранам в зависимости от состояния заказа
function routeByState(data) {
  switch (data.state) {
    case 'form':
      // Заказа ещё нет — показываем форму
      document.getElementById('active-code-display').textContent = data.code;
      document.getElementById('client-instructions').textContent = data.instructions;
      document.getElementById('client-text').value = '';
      document.getElementById('text-error').classList.remove('show');
      showStep('form');
      break;

    case 'pending':
      // Заказ в обработке (только что отправлен или клиент вернулся)
      showPending(data, {
        title: '⏳ Заказ взят в обработку',
        text: 'Ожидайте, подписка скоро поступит.<br><strong>Не выходите из аккаунта Claude.</strong>',
      });
      break;

    case 'work':
      // Админ взял в работу
      showPending(data, {
        title: '⚙️ Заказ в работе',
        text: 'Наш специалист уже занимается вашим заказом.<br><strong>Не выходите из аккаунта Claude.</strong>',
      });
      break;

    case 'done':
      // Заказ выполнен
      document.getElementById('done-number').textContent = '#' + data.orderNumber;
      document.getElementById('done-code').textContent = data.code;
      showStep('done');
      break;

    default:
      showToast('Неизвестное состояние заказа', true);
  }
}

function showPending(data, { title, text }) {
  document.getElementById('pending-title').innerHTML = title;
  document.getElementById('pending-text').innerHTML = text;
  document.getElementById('pending-number').textContent = '#' + data.orderNumber;
  document.getElementById('pending-code').textContent = data.code;
  showStep('pending');
}

function backToCode() {
  activeCode = null;
  document.getElementById('code-input').value = '';
  showStep('code');
}

// Обновление статуса с экрана ожидания
async function refreshStatus() {
  if (!activeCode) { backToCode(); return; }
  const { ok, data } = await api('POST', '/api/check-code', { code: activeCode });
  if (!ok || !data.ok) {
    showToast('Не удалось проверить статус', true);
    return;
  }
  // Если статус изменился — переключаем экран
  routeByState(data);
  showToast('Статус обновлён');
}

async function submitOrder() {
  const text = document.getElementById('client-text').value.trim();
  const errEl = document.getElementById('text-error');
  const btn = document.getElementById('btn-submit-order');
  errEl.classList.remove('show');

  if (!text) {
    errEl.textContent = 'Поле текста не может быть пустым';
    errEl.classList.add('show'); return;
  }
  if (!activeCode) {
    errEl.textContent = 'Код потерян. Начните заново.';
    errEl.classList.add('show'); return;
  }

  btn.disabled = true;
  const { ok, data } = await api('POST', '/api/submit-order', { code: activeCode, text });
  btn.disabled = false;

  if (!ok || !data.ok) {
    // Если конфликт (заказ уже есть) — перенаправим на нужный экран
    if (data.state) {
      routeByState({ ...data, code: formatCodeFromRaw(activeCode), state: data.state });
      return;
    }
    errEl.textContent = data.error || 'Ошибка отправки';
    errEl.classList.add('show');
    return;
  }

  // Успех — показываем экран ожидания
  showPending({
    code: data.code,
    orderNumber: data.orderNumber,
  }, {
    title: '⏳ Заказ взят в обработку',
    text: 'Ожидайте, подписка скоро поступит.<br><strong>Не выходите из аккаунта Claude.</strong>',
  });
}

function formatCodeFromRaw(raw) {
  return raw.match(/.{1,4}/g)?.join('-') || raw;
}

async function generateTestCode() {
  const { ok, data } = await api('POST', '/api/dev/test-code');
  if (!ok || !data.ok) {
    showToast(data.error || 'Не удалось создать код', true);
    return;
  }
  document.getElementById('code-input').value = data.code;
  showToast('Случайный код подставлен');
}

// =============================================================
// АДМИНКА
// =============================================================
async function checkAdminSession() {
  const { data } = await api('GET', '/api/admin/me');
  if (data.isAdmin) {
    enterAdmin();
  } else {
    document.getElementById('admin-login').classList.remove('hidden');
    document.getElementById('admin-content').classList.add('hidden');
  }
}

async function adminLogin() {
  const pass = document.getElementById('admin-pass').value;
  const errEl = document.getElementById('login-error');
  errEl.classList.remove('show');

  const { ok, data } = await api('POST', '/api/admin/login', { password: pass });
  if (!ok || !data.ok) {
    errEl.textContent = data.error || 'Неверный пароль';
    errEl.classList.add('show');
    return;
  }
  document.getElementById('admin-pass').value = '';
  enterAdmin();
}

async function enterAdmin() {
  document.getElementById('admin-login').classList.add('hidden');
  document.getElementById('admin-content').classList.remove('hidden');
  await refreshAll();
}

async function logout() {
  await api('POST', '/api/admin/logout');
  document.getElementById('admin-login').classList.remove('hidden');
  document.getElementById('admin-content').classList.add('hidden');
}

async function refreshAll() {
  await Promise.all([loadInstructions(), loadStats(), loadOrders()]);
}

async function loadInstructions() {
  const { data } = await api('GET', '/api/instructions');
  document.getElementById('instructions-editor').value = data.instructions || '';
}

async function saveInstructions() {
  const txt = document.getElementById('instructions-editor').value.trim();
  if (!txt) { showToast('Инструкция не может быть пустой', true); return; }
  const { ok, data } = await api('PUT', '/api/admin/instructions', { instructions: txt });
  if (!ok) { showToast(data.error || 'Ошибка', true); return; }
  showToast('Инструкция сохранена');
}

async function loadStats() {
  const { ok, data } = await api('GET', '/api/admin/stats');
  if (!ok) return;
  document.getElementById('stats').innerHTML = `
    <div class="stat"><div class="stat-num">${data.total}</div><div class="stat-label">Всего заказов</div></div>
    <div class="stat"><div class="stat-num warn">${data.pending}</div><div class="stat-label">В обработке</div></div>
    <div class="stat"><div class="stat-num accent">${data.work}</div><div class="stat-label">В работе</div></div>
    <div class="stat"><div class="stat-num dim">${data.done}</div><div class="stat-label">Готовые</div></div>
  `;
}

function setFilter(f) {
  currentFilter = f;
  document.querySelectorAll('.filter-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === f);
  });
  loadOrders();
}

function debouncedSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadOrders, 250);
}

const STATUS_LABEL = {
  pending: 'В обработке',
  work: 'В работе',
  done: 'Готов',
};

async function loadOrders() {
  const search = (document.getElementById('search-input')?.value || '').trim();
  const params = new URLSearchParams();
  if (currentFilter !== 'all') params.set('status', currentFilter);
  if (search) params.set('search', search);

  const { ok, data } = await api('GET', '/api/admin/orders?' + params.toString());
  if (!ok) return;

  const list = document.getElementById('orders-list');
  if (!data.orders.length) {
    list.innerHTML = '<p class="empty">Заказов не найдено</p>';
    return;
  }

  list.innerHTML = data.orders.map(o => {
    const date = new Date(o.createdAt);
    const dateStr = isNaN(date) ? o.createdAt : date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
    const expanded = o.id === expandedOrderId ? 'expanded' : '';
    return `
      <div class="order-row ${expanded}" id="order-${o.id}">
        <div class="order-summary" onclick="toggleOrder(${o.id})">
          <svg class="order-chevron" viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <div class="order-summary-info">
            <div class="order-status-dot s-${o.status}" title="${STATUS_LABEL[o.status]}"></div>
            <span class="order-num-compact">#${o.number}</span>
            <span class="order-code-compact">${o.formatted}</span>
            <span class="order-status-label">${STATUS_LABEL[o.status]}</span>
          </div>
        </div>
        <div class="order-details">
          <div class="order-details-meta">📅 ${dateStr}</div>
          <div class="order-text">${escapeHtml(o.text)}</div>
          <div class="order-controls">
            <select class="status-select s-${o.status}" onclick="event.stopPropagation()" onchange="changeStatus(${o.id}, this.value)">
              <option value="pending" ${o.status==='pending'?'selected':''}>⏳ В обработке</option>
              <option value="work" ${o.status==='work'?'selected':''}>⚙️ В работе</option>
              <option value="done" ${o.status==='done'?'selected':''}>✅ Готов</option>
            </select>
            <button class="btn btn-ghost btn-inline btn-small" onclick="event.stopPropagation(); copyText(${o.id})">📋 Скопировать</button>
            <button class="btn btn-danger btn-inline btn-small" onclick="event.stopPropagation(); deleteOrder(${o.id})">🗑 Удалить</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function toggleOrder(id) {
  expandedOrderId = (expandedOrderId === id) ? null : id;
  // Перерисовываем все строки (можно оптимизировать через classList, но для простоты так)
  document.querySelectorAll('.order-row').forEach(row => {
    const rowId = parseInt(row.id.replace('order-', ''), 10);
    row.classList.toggle('expanded', rowId === expandedOrderId);
  });
}

async function changeStatus(id, status) {
  const { ok, data } = await api('PATCH', '/api/admin/orders/' + id + '/status', { status });
  if (!ok) { showToast(data.error || 'Ошибка', true); return; }
  await loadStats();
  // Обновим только цвет точки и селекта в текущей строке
  const row = document.getElementById('order-' + id);
  if (row) {
    const dot = row.querySelector('.order-status-dot');
    const label = row.querySelector('.order-status-label');
    const select = row.querySelector('select.status-select');
    if (dot) dot.className = 'order-status-dot s-' + status;
    if (label) label.textContent = STATUS_LABEL[status];
    if (select) select.className = 'status-select s-' + status;
  }
}

function copyText(id) {
  const card = document.getElementById('order-' + id);
  if (!card) return;
  const textDiv = card.querySelector('.order-text');
  const text = textDiv ? textDiv.textContent : '';
  navigator.clipboard.writeText(text)
    .then(() => showToast('Скопировано в буфер'))
    .catch(() => showToast('Не удалось скопировать', true));
}

async function deleteOrder(id) {
  if (!confirm('Удалить этот заказ безвозвратно?')) return;
  const { ok, data } = await api('DELETE', '/api/admin/orders/' + id);
  if (!ok) { showToast(data.error || 'Ошибка', true); return; }
  if (expandedOrderId === id) expandedOrderId = null;
  await loadStats();
  await loadOrders();
}

async function clearAllOrders() {
  if (!confirm('Точно удалить ВСЕ заказы? Это нельзя отменить.')) return;
  const { ok, data } = await api('DELETE', '/api/admin/orders');
  if (!ok) { showToast(data.error || 'Ошибка', true); return; }
  expandedOrderId = null;
  await loadStats();
  await loadOrders();
  showToast('Все заказы удалены');
}

async function changePass() {
  const np = document.getElementById('new-pass').value;
  if (np.length < 4) { showToast('Пароль должен быть от 4 символов', true); return; }
  const { ok, data } = await api('PUT', '/api/admin/password', { password: np });
  if (!ok) { showToast(data.error || 'Ошибка', true); return; }
  document.getElementById('new-pass').value = '';
  showToast('Пароль изменён');
}

(function init() {
  showStep('code');
})();
