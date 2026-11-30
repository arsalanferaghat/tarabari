
'use strict';

/* =========================================
   TRANSPORT EVALUATION SYSTEM
   Frontend Application
   ========================================= */

const API_URL = 'https://transport-evaluation.arsalanfaraghat8.workers.dev';

const $ = id => document.getElementById(id);

let currentUser = null;
let unitsCache = [];
let usersCache = [];
let evaluationsCache = [];
let issueCounter = 0;

const TOKEN_KEY = 'transport_evaluation_token';

const criteria = [
  { key: 'driving_score', title: 'نحوه رانندگی و رعایت اصول ایمنی' },
  { key: 'cooperation_score', title: 'همکاری و برخورد مناسب رانندگان' },
  { key: 'punctuality_score', title: 'حضور به‌موقع و رعایت زمان‌بندی' },
  { key: 'duties_score', title: 'انجام صحیح وظایف محوله' },
  { key: 'quarantine_score', title: 'رعایت اصول بهداشتی و قرنطینه' },
  { key: 'discipline_score', title: 'نظم و انضباط عمومی سرویس' }
];

/* =========================================
   ابزارهای عمومی
   ========================================= */

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[char]);
}

function showToast(message, type = 'success') {
  const toast = $('toast');
  if (!toast) return;

  toast.textContent = message;
  toast.style.background = type === 'error' ? '#b83232' : '#263d30';
  toast.classList.add('show');

  setTimeout(() => toast.classList.remove('show'), 3500);
}

function showError(message) {
  showToast(message, 'error');
}

function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

function setToken(token) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const token = getToken();

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(API_URL + path, {
    ...options,
    headers
  });

  const contentType = response.headers.get('content-type') || '';

  if (!response.ok) {
    let message = 'خطا در ارتباط با سرور';

    try {
      const data = contentType.includes('application/json')
        ? await response.json()
        : await response.text();

      message = data.detail || data.error || data.message || message;
    } catch (_) {}

    if (response.status === 401) {
      clearToken();
      currentUser = null;
    }

    throw new Error(message);
  }

  if (contentType.includes('application/json')) {
    return response.json();
  }

  return response.text();
}

function getArray(data, keys = []) {
  if (Array.isArray(data)) return data;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }

  return [];
}

function formatDate(value) {
  if (!value) return '—';

  const date = String(value).slice(0, 10);
  return date.replaceAll('-', '/');
}

function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function isAdmin() {
  return currentUser?.role === 'admin' ||
    currentUser?.role === 'manager' ||
    currentUser?.is_admin === true;
}

/* =========================================
   ورود و خروج
   ========================================= */

async function handleLogin(event) {
  event.preventDefault();

  const username = $('username').value.trim();
  const password = $('password').value;

  const button = $('loginBtn');
  const errorBox = $('loginError');

  errorBox.textContent = '';
  button.disabled = true;
  button.textContent = 'در حال ورود...';

  try {
    const result = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });

    if (!result.success || !result.token) {
      throw new Error(result.error || 'ورود انجام نشد');
    }

    setToken(result.token);

    currentUser = result.user || null;

    if (!currentUser) {
      const me = await api('/api/me');
      currentUser = me.user || me;
    }

    showApplication();
    showToast('با موفقیت وارد سامانه شدید');

  } catch (error) {
    errorBox.textContent = error.message || 'نام کاربری یا رمز عبور اشتباه است';
  } finally {
    button.disabled = false;
    button.textContent = 'ورود به سامانه';
  }
}

async function logout() {
  try {
    await api('/api/logout', { method: 'POST' });
  } catch (_) {}

  clearToken();
  currentUser = null;

  $('appPage').classList.add('hidden');
  $('loginPage').classList.remove('hidden');

  $('password').value = '';
  $('loginError').textContent = '';

  showToast('از سامانه خارج شدید');
}

async function checkExistingLogin() {
  if (!getToken()) return;

  try {
    const result = await api('/api/me');
    currentUser = result.user || result;

    showApplication();
  } catch (_) {
    clearToken();
  }
}

/* =========================================
   نمایش محیط سامانه
   ========================================= */

function showApplication() {
  $('loginPage').classList.add('hidden');
  $('appPage').classList.remove('hidden');

  $('currentUser').textContent =
    currentUser?.full_name || currentUser?.username || 'کاربر';

  if (isAdmin()) {
    $('adminSidebar').classList.remove('hidden');
    $('expertSidebar').classList.add('hidden');

    showSection('adminDashboard');
    loadAdminDashboard();

  } else {
    $('expertSidebar').classList.remove('hidden');
    $('adminSidebar').classList.add('hidden');

    $('expertWelcome').textContent =
      `خوش آمدید، ${currentUser?.full_name || ''}`;

    $('evaluationUnitName').value =
      currentUser?.unit_name || 'واحد شما';

    $('evaluationDate').value = todayISO();

    buildCriteria();
    loadExpertDashboard();
  }
}

function showSection(sectionId) {
  document.querySelectorAll('.page-section').forEach(section => {
    section.classList.add('hidden');
  });

  const section = $(sectionId);
  if (section) section.classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.section === sectionId
    );
  });

  if (sectionId === 'unitsSection') loadUnits();
  if (sectionId === 'usersSection') {
    loadUnits();
    loadUsers();
  }
  if (sectionId === 'evaluationsSection') loadEvaluations();
  if (sectionId === 'reportsSection') {}
  if (sectionId === 'historySection') loadHistory();
  if (sectionId === 'evaluationFormSection') loadCurrentEvaluation();
}

/* =========================================
   داشبورد مدیر
   ========================================= */

async function loadAdminDashboard() {
  try {
    const [unitsResult, usersResult, evaluationsResult] =
      await Promise.all([
        api('/api/admin/units'),
        api('/api/admin/users'),
        api('/api/admin/evaluations')
      ]);

    unitsCache = getArray(unitsResult, ['units']);
    usersCache = getArray(usersResult, ['users']);
    evaluationsCache = getArray(evaluationsResult, ['evaluations', 'data']);

    $('statUnits').textContent = unitsCache.length;
    $('statUsers').textContent = usersCache.length;
    $('statEvaluations').textContent = evaluationsCache.length;

    const scores = evaluationsCache
      .map(item => Number(item.score_percent ?? item.average_score * 20))
      .filter(value => Number.isFinite(value));

    const average = scores.length
      ? scores.reduce((sum, value) => sum + value, 0) / scores.length
      : 0;

    $('statAverage').textContent = `${average.toFixed(1)}٪`;

    renderRecentEvaluations();

  } catch (error) {
    showError(error.message);
  }
}

function renderRecentEvaluations() {
  const container = $('recentEvaluations');

  const items = [...evaluationsCache].slice(0, 8);

  if (!items.length) {
    container.innerHTML = '<div class="empty-state">هنوز ارزیابی ثبت نشده است.</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>واحد</th>
            <th>تاریخ</th>
            <th>کارشناس</th>
            <th>امتیاز</th>
          </tr>
        </thead>
        <tbody>
          ${items.map(item => `
            <tr>
              <td>${escapeHTML(item.unit_name || '—')}</td>
              <td>${formatDate(item.evaluation_date)}</td>
              <td>${escapeHTML(item.expert_name || '—')}</td>
              <td>${Number(item.score_percent || 0).toFixed(1)}٪</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* =========================================
   مدیریت واحدها
   ========================================= */

async function loadUnits() {
  try {
    const result = await api('/api/admin/units');
    unitsCache = getArray(result, ['units']);

    renderUnits();
    fillUnitSelect();

  } catch (error) {
    showError(error.message);
  }
}

function renderUnits() {
  const container = $('unitsList');

  if (!unitsCache.length) {
    container.innerHTML = '<div class="empty-state">هنوز واحدی ثبت نشده است.</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>نام واحد</th>
            <th>توضیحات</th>
            <th>وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${unitsCache.map(unit => `
            <tr>
              <td>${escapeHTML(unit.name)}</td>
              <td>${escapeHTML(unit.description || '—')}</td>
              <td>${unit.is_active === 0 ? 'غیرفعال' : 'فعال'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function handleUnitSubmit(event) {
  event.preventDefault();

  const name = $('unitName').value.trim();
  const description = $('unitDescription').value.trim();

  if (!name) return showError('نام واحد را وارد کنید');

  try {
    await api('/api/admin/units', {
      method: 'POST',
      body: JSON.stringify({ name, description })
    });

    $('unitForm').reset();

    showToast('واحد با موفقیت ثبت شد');

    await loadUnits();
    await loadAdminDashboard();

  } catch (error) {
    showError(error.message);
  }
}

function fillUnitSelect() {
  const select = $('expertUnit');
  if (!select) return;

  const oldValue = select.value;

  select.innerHTML = '<option value="">انتخاب واحد</option>';

  unitsCache.forEach(unit => {
    const option = document.createElement('option');
    option.value = unit.id;
    option.textContent = unit.name;
    select.appendChild(option);
  });

  if (oldValue) select.value = oldValue;
}

/* =========================================
   مدیریت کارشناسان
   ========================================= */

async function loadUsers() {
  try {
    const result = await api('/api/admin/users');
    usersCache = getArray(result, ['users']);

    renderUsers();

  } catch (error) {
    showError(error.message);
  }
}

function renderUsers() {
  const container = $('usersList');

  if (!usersCache.length) {
    container.innerHTML = '<div class="empty-state">هنوز کارشناس ثبت نشده است.</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>نام کارشناس</th>
            <th>نام کاربری</th>
            <th>واحد</th>
            <th>نقش</th>
          </tr>
        </thead>
        <tbody>
          ${usersCache.map(user => `
            <tr>
              <td>${escapeHTML(user.full_name)}</td>
              <td>${escapeHTML(user.username)}</td>
              <td>${escapeHTML(user.unit_name || '—')}</td>
              <td>${user.role === 'admin' ? 'مدیر' : 'کارشناس'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function handleUserSubmit(event) {
  event.preventDefault();

  const full_name = $('expertFullName').value.trim();
  const username = $('expertUsername').value.trim();
  const password = $('expertPassword').value;
  const unit_id = Number($('expertUnit').value);

  if (!full_name || !username || !password || !unit_id) {
    return showError('تمام اطلاعات کارشناس را تکمیل کنید');
  }

  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        full_name,
        username,
        password,
        unit_id,
        role: 'expert'
      })
    });

    $('userForm').reset();

    showToast('حساب کارشناس ساخته شد');

    await loadUsers();
    await loadAdminDashboard();

  } catch (error) {
    showError(error.message);
  }
}

/* =========================================
   ارزیابی های ثبت شده
   ========================================= */

async function loadEvaluations() {
  try {
    const result = await api('/api/admin/evaluations');
    evaluationsCache = getArray(result, ['evaluations', 'data']);

    renderEvaluations(evaluationsCache);

  } catch (error) {
    showError(error.message);
  }
}

function renderEvaluations(items) {
  const container = $('evaluationsList');

  if (!items.length) {
    container.innerHTML = '<div class="empty-state">ارزیابی‌ای پیدا نشد.</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>واحد</th>
            <th>تاریخ</th>
            <th>کارشناس</th>
            <th>میانگین</th>
            <th>امتیاز نهایی</th>
            <th>توضیحات</th>
          </tr>
        </thead>
        <tbody>
          ${items.map(item => `
            <tr>
              <td>${escapeHTML(item.unit_name || '—')}</td>
              <td>${formatDate(item.evaluation_date)}</td>
              <td>${escapeHTML(item.expert_name || '—')}</td>
              <td>${Number(item.average_score || 0).toFixed(2)} از ۵</td>
              <td>${Number(item.score_percent || 0).toFixed(1)}٪</td>
              <td>${escapeHTML(item.comments || '—')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function filterEvaluations() {
  const date = $('evaluationFilterDate').value;

  if (!date) {
    renderEvaluations(evaluationsCache);
    return;
  }

  const filtered = evaluationsCache.filter(item =>
    String(item.evaluation_date || '').slice(0, 10) === date
  );

  renderEvaluations(filtered);
}

/* =========================================
   خروجی گزارش
   ========================================= */

async function exportReport() {
  try {
    const response = await fetch(API_URL + '/api/admin/export', {
      headers: {
        Authorization: `Bearer ${getToken()}`
      }
    });

    if (!response.ok) {
      throw new Error('دریافت گزارش با خطا مواجه شد');
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `transport-evaluations-${todayISO()}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);

    showToast('گزارش دریافت شد');

  } catch (error) {
    showError(error.message);
  }
}

/* =========================================
   ساخت معیارهای ارزیابی
   ========================================= */

function buildCriteria() {
  const container = $('criteriaContainer');
  if (!container) return;

  container.innerHTML = criteria.map((item, index) => `
    <div class="criteria-item">
      <h4>${index + 1}. ${item.title}</h4>
      <div class="rating-options">
        ${[1, 2, 3, 4, 5].map(score => `
          <label>
            <input type="radio"
              name="${item.key}"
              value="${score}">
            ${score}
          </label>
        `).join('')}
      </div>
    </div>
  `).join('');

  container.querySelectorAll('input[type="radio"]').forEach(input => {
    input.addEventListener('change', updateScorePreview);
  });

  updateScorePreview();
}

function updateScorePreview() {
  const scores = criteria.map(item => {
    const selected = document.querySelector(
      `input[name="${item.key}"]:checked`
    );

    return selected ? Number(selected.value) : null;
  });

  const valid = scores.filter(score => score !== null);

  const average = valid.length
    ? valid.reduce((sum, score) => sum + score, 0) / valid.length
    : 0;

  const percent = average * 20;

  $('scorePreview').textContent = `${percent.toFixed(1)}٪`;
}

/* =========================================
   ثبت مشکلات
   ========================================= */

function addIssue() {
  issueCounter++;

  const id = issueCounter;
  const container = $('issuesContainer');

  const div = document.createElement('div');
  div.className = 'issue-item';
  div.dataset.issueId = id;

  div.innerHTML = `
    <div class="issue-grid">
      <input type="text" class="issue-driver"
        placeholder="نام راننده (اختیاری)">

      <input type="text" class="issue-plate"
        placeholder="پلاک خودرو (اختیاری)">

      <textarea class="issue-description" rows="3"
        placeholder="شرح مشکل یا مورد مشاهده‌شده"></textarea>
    </div>

    <button type="button" class="remove-issue">
      حذف این مورد
    </button>
  `;

  div.querySelector('.remove-issue').addEventListener('click', () => {
    div.remove();
  });

  container.appendChild(div);
}

function collectIssues() {
  return [...document.querySelectorAll('.issue-item')].map(item => ({
    driver_name: item.querySelector('.issue-driver').value.trim(),
    vehicle_plate: item.querySelector('.issue-plate').value.trim(),
    description: item.querySelector('.issue-description').value.trim()
  })).filter(item =>
    item.driver_name || item.vehicle_plate || item.description
  );
}

/* =========================================
   دریافت ارزیابی فعلی کارشناس
   ========================================= */

async function loadCurrentEvaluation() {
  const date = $('evaluationDate').value || todayISO();

  try {
    const result = await api(
      `/api/my/evaluation?date=${encodeURIComponent(date)}`
    );

    const evaluation = result.evaluation || result.data || result;

    if (!evaluation || !evaluation.id) return;

    criteria.forEach(item => {
      const score = evaluation[item.key];

      if (score !== undefined && score !== null) {
        const radio = document.querySelector(
          `input[name="${item.key}"][value="${Number(score)}"]`
        );

        if (radio) radio.checked = true;
      }
    });

    $('generalComment').value = evaluation.comments || '';

    updateScorePreview();

    showToast('ارزیابی قبلی این تاریخ بارگذاری شد');

  } catch (error) {
    console.error('Load evaluation:', error);
  }
}

/* =========================================
   ارسال ارزیابی
   ========================================= */

async function handleEvaluationSubmit(event) {
  event.preventDefault();

  const evaluation_date = $('evaluationDate').value;

  if (!evaluation_date) {
    return showError('تاریخ ارزیابی را انتخاب کنید');
  }

  const payload = {
    evaluation_date,
    comments: $('generalComment').value.trim(),
    issues: collectIssues()
  };

  for (const item of criteria) {
    const selected = document.querySelector(
      `input[name="${item.key}"]:checked`
    );

    if (!selected) {
      return showError('لطفاً به تمام معیارهای ارزیابی امتیاز بدهید');
    }

    payload[item.key] = Number(selected.value);
  }

  const button = $('submitEvaluationBtn');
  button.disabled = true;
  button.textContent = 'در حال ثبت...';

  try {
    const result = await api('/api/evaluations', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    if (!result.success) {
      throw new Error(result.error || 'ثبت ارزیابی انجام نشد');
    }

    showToast('ارزیابی با موفقیت ثبت شد');

    await loadExpertDashboard();
    await loadHistory();

  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = 'ثبت نهایی ارزیابی';
  }
}

/* =========================================
   داشبورد کارشناس
   ========================================= */

async function loadExpertDashboard() {
  try {
    const result = await api(
      `/api/my/evaluation?date=${encodeURIComponent(todayISO())}`
    );

    const evaluation = result.evaluation || result.data || result;

    if (evaluation && evaluation.id) {
      $('todayStatus').innerHTML = `
        <p>ارزیابی امروز ثبت شده است.</p>
        <strong>${Number(evaluation.score_percent || 0).toFixed(1)}٪</strong>
      `;
    } else {
      $('todayStatus').textContent = 'برای امروز هنوز ارزیابی ثبت نشده است.';
    }

  } catch (error) {
    $('todayStatus').textContent = 'اطلاعات قابل دریافت نیست.';
  }
}

/* =========================================
   سوابق کارشناس
   ========================================= */

async function loadHistory() {
  try {
    const result = await api('/api/my/history');
    const items = getArray(result, ['evaluations', 'history', 'data']);

    const container = $('expertHistory');

    if (!items.length) {
      container.innerHTML = '<div class="empty-state">هنوز سابقه‌ای ثبت نشده است.</div>';
      return;
    }

    container.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>تاریخ</th>
              <th>میانگین امتیاز</th>
              <th>امتیاز نهایی</th>
              <th>توضیحات</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(item => `
              <tr>
                <td>${formatDate(item.evaluation_date)}</td>
                <td>${Number(item.average_score || 0).toFixed(2)} از ۵</td>
                <td>${Number(item.score_percent || 0).toFixed(1)}٪</td>
                <td>${escapeHTML(item.comments || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

  } catch (error) {
    showError(error.message);
  }
}

/* =========================================
   اتصال رویدادها
   ========================================= */

document.addEventListener('DOMContentLoaded', () => {

  $('loginForm').addEventListener('submit', handleLogin);
  $('logoutBtn').addEventListener('click', logout);

  $('unitForm').addEventListener('submit', handleUnitSubmit);
  $('userForm').addEventListener('submit', handleUserSubmit);

  $('evaluationForm').addEventListener('submit', handleEvaluationSubmit);

  $('addIssueBtn').addEventListener('click', addIssue);

  $('exportBtn').addEventListener('click', exportReport);

  $('filterEvaluationsBtn').addEventListener('click', filterEvaluations);

  $('resetEvaluationsBtn').addEventListener('click', () => {
    $('evaluationFilterDate').value = '';
    renderEvaluations(evaluationsCache);
  });

  $('goToEvaluationBtn').addEventListener('click', () => {
    showSection('evaluationFormSection');
  });

  document.querySelectorAll('.nav-btn').forEach(button => {
    button.addEventListener('click', () => {
      showSection(button.dataset.section);
    });
  });

  $('evaluationDate').addEventListener('change', () => {
    criteria.forEach(item => {
      document.querySelectorAll(`input[name="${item.key}"]`)
        .forEach(input => input.checked = false);
    });

    $('generalComment').value = '';
    $('issuesContainer').innerHTML = '';

    updateScorePreview();
    loadCurrentEvaluation();
  });

  checkExistingLogin();
});
