
'use strict';

/* =====================================================
   TRANSPORT EVALUATION SYSTEM
   Frontend Application
   Cloudflare Workers + D1
   Optimized Authentication & Request Handling
   ===================================================== */

const API_URL = 'https://transport-evaluation.arsalanfaraghat8.workers.dev';
const TOKEN_KEY = 'transport_evaluation_token';

let currentUser = null;
let unitsCache = [];
let allUnitsCache = null;
let usersCache = [];
let evaluationsCache = [];
let historyCache = [];

let currentUnitPage = 1;
let currentUnitSearch = '';
let unitSearchTimer = null;

let currentEvaluation = null;
let sectionLoaded = {};
let sectionPromises = {};

const pendingGetRequests = new Map();

let authGeneration = 0;
let authCheckController = null;
let appShownToken = null;
let evaluationSubmitting = false;
let globalEventsAttached = false;

const $ = id => document.getElementById(id);

const escapeHTML = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const numberFormat = value =>
  Number(value || 0).toLocaleString('fa-IR');

const todayISO = () => {
  const d = new Date();
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 10);
};

function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) || '';
}

/* =====================================================
   API
   ===================================================== */

async function api(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const token = getToken();
  const requestGeneration = authGeneration;

  const requestKey = `${token}::${method}::${path}`;

  // جلوگیری از درخواست GET تکراری
  if (method === 'GET' && pendingGetRequests.has(requestKey)) {
    return pendingGetRequests.get(requestKey);
  }

  const requestPromise = (async () => {
    const headers = {
      ...(options.headers || {})
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const config = {
      method,
      headers,
      cache: 'no-store'
    };

    if (options.signal) {
      config.signal = options.signal;
    }

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      config.body = JSON.stringify(options.body);
    }

    let response;

    try {
      response = await fetch(API_URL + path, config);
    } catch (error) {
      if (error.name === 'AbortError') {
        throw error;
      }

      throw new Error(
        'ارتباط با سرور برقرار نشد. اینترنت را بررسی کنید.'
      );
    }

    const contentType = response.headers.get('content-type') || '';

    let result;

    if (contentType.includes('application/json')) {
      result = await response.json();
    } else {
      result = await response.text();
    }

    if (!response.ok) {

      // پاسخ نشست قدیمی نباید نشست جدید را خارج کند.
      if (
        response.status === 401 &&
        getToken() === token &&
        authGeneration === requestGeneration
      ) {
        sessionStorage.removeItem(TOKEN_KEY);

        currentUser = null;
        appShownToken = null;

        authGeneration++;

        showLogin();
      }

      const message =
        result?.error ||
        result?.message ||
        'خطایی در ارتباط با سرور رخ داد.';

      throw new Error(message);
    }

    return result;
  })();

  if (method !== 'GET') {
    return requestPromise;
  }

  pendingGetRequests.set(requestKey, requestPromise);

  try {
    return await requestPromise;
  } finally {
    if (pendingGetRequests.get(requestKey) === requestPromise) {
      pendingGetRequests.delete(requestKey);
    }
  }
}

/* =====================================================
   RESET SESSION DATA
   ===================================================== */

function resetSessionData() {
  currentUser = null;

  unitsCache = [];
  allUnitsCache = null;
  usersCache = [];
  evaluationsCache = [];
  historyCache = [];

  currentEvaluation = null;

  sectionLoaded = {};
  sectionPromises = {};

  appShownToken = null;
}

/* =====================================================
   NOTIFICATIONS
   ===================================================== */

function showToast(message, type = 'success') {
  let toast = $('appToast');

  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'appToast';
    toast.className = 'app-toast';
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.className = `app-toast show ${type}`;

  clearTimeout(toast._timer);

  toast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3500);
}

function showError(message) {
  showToast(message, 'error');
}

function setButtonLoading(button, loading, text = '') {
  if (!button) return;

  if (loading) {
    if (!button.dataset.originalText) {
      button.dataset.originalText = button.textContent;
    }

    button.disabled = true;
    button.textContent = text || 'لطفاً صبر کنید...';

  } else {
    button.disabled = false;

    if (button.dataset.originalText) {
      button.textContent = button.dataset.originalText;
      delete button.dataset.originalText;
    }
  }
}

/* =====================================================
   LOGIN / LOGOUT
   ===================================================== */

function showLogin() {
  const login = $('loginPage');
  const app = $('appPage');

  if (login) {
    login.classList.remove('hidden');
    login.style.display = '';
  }

  if (app) {
    app.classList.add('hidden');
    app.style.display = '';
  }

  if ($('adminSidebar')) {
    $('adminSidebar').classList.add('hidden');
    $('adminSidebar').style.display = 'none';
  }

  if ($('expertSidebar')) {
    $('expertSidebar').classList.add('hidden');
    $('expertSidebar').style.display = 'none';
  }

  document.querySelectorAll('.page-section').forEach(section => {
    section.classList.add('hidden');
    section.style.display = 'none';
  });
}

function showApp() {
  const token = getToken();

  if (!token || !currentUser) return;

  // اگر همین نشست قبلاً وارد پنل شده است،
  // داشبورد دوباره بارگذاری نشود.
  if (appShownToken === token) {
    const app = $('appPage');

    if (app) {
      app.classList.remove('hidden');
      app.style.display = '';
    }

    return;
  }

  appShownToken = token;

  const login = $('loginPage');
  const app = $('appPage');

  if (login) {
    login.classList.add('hidden');
    login.style.display = 'none';
  }

  if (app) {
    app.classList.remove('hidden');
    app.style.display = '';
  }

  const userArea = $('user-area') ||
    document.querySelector('.user-area');

  if (userArea) {
    userArea.innerHTML = `
      <span>${escapeHTML(currentUser.full_name || '')}</span>

      <span class="user-role">
        ${currentUser.role === 'admin' ? 'مدیر' : 'کارشناس'}
      </span>

      <button type="button" id="logoutBtn" class="logout-btn">
        خروج
      </button>
    `;
  }

  attachLogoutButton();

  if (currentUser.role === 'admin') {
    toggleRoleSections('admin');
    showSection('adminDashboard');
  } else {
    toggleRoleSections('expert');
    showSection('expertDashboard');
  }
}

function toggleRoleSections(role) {
  const admin = $('adminSidebar');
  const expert = $('expertSidebar');

  if (admin) {
    admin.classList.toggle('hidden', role !== 'admin');
    admin.style.display = role === 'admin' ? '' : 'none';
  }

  if (expert) {
    expert.classList.toggle('hidden', role !== 'expert');
    expert.style.display = role === 'expert' ? '' : 'none';
  }
}

function attachLogoutButton() {
  const button = $('logoutBtn');

  if (button) {
    button.onclick = logout;
  }
}

async function login(event) {
  event?.preventDefault();

  // بی‌اعتبارکردن بررسی خودکار قبلی
  const attempt = ++authGeneration;

  if (authCheckController) {
    authCheckController.abort();
    authCheckController = null;
  }

  const username = $('username')?.value.trim();
  const password = $('password')?.value || '';

  const button = $('loginBtn');
  const errorBox = $('loginError');

  if (errorBox) {
    errorBox.textContent = '';
  }

  if (!username || !password) {
    if (errorBox) {
      errorBox.textContent =
        'نام کاربری و رمز عبور را وارد کنید.';
    }
    return;
  }

  setButtonLoading(button, true, 'در حال ورود...');

  try {
    const result = await api('/api/login', {
      method: 'POST',
      body: {
        username,
        password
      }
    });

    if (attempt !== authGeneration) return;

    if (!result.token || !result.user) {
      throw new Error('پاسخ ورود از سرور معتبر نیست.');
    }

    sessionStorage.setItem(TOKEN_KEY, result.token);

    resetSessionData();

    currentUser = result.user;

    // ورود جدید، نشست جدید است.
    sectionLoaded = {};
    sectionPromises = {};

    showApp();

  } catch (error) {
    if (
      attempt === authGeneration &&
      error.name !== 'AbortError' &&
      errorBox
    ) {
      errorBox.textContent = error.message;
    }
  } finally {
    if (attempt === authGeneration) {
      setButtonLoading(button, false);
    }
  }
}

async function logout() {
  authGeneration++;

  if (authCheckController) {
    authCheckController.abort();
    authCheckController = null;
  }

  try {
    await api('/api/logout', {
      method: 'POST'
    });
  } catch {
    // خروج محلی حتی در صورت قطع ارتباط
  }

  sessionStorage.removeItem(TOKEN_KEY);

  resetSessionData();

  showLogin();
}

async function checkExistingLogin() {
  const token = getToken();

  if (!token) {
    showLogin();
    return;
  }

  const attempt = authGeneration;

  // کنترل جداگانه درخواست بررسی نشست
  const controller = new AbortController();

  authCheckController = controller;

  try {
    const result = await api('/api/me', {
      signal: controller.signal
    });

    if (
      attempt !== authGeneration ||
      token !== getToken()
    ) {
      return;
    }

    if (!result.user) {
      throw new Error('اطلاعات حساب کاربری دریافت نشد.');
    }

    currentUser = result.user;

    showApp();

  } catch (error) {
    if (
      error.name === 'AbortError' ||
      attempt !== authGeneration ||
      token !== getToken()
    ) {
      return;
    }

    sessionStorage.removeItem(TOKEN_KEY);

    resetSessionData();

    showLogin();

    if (error.message) {
      console.warn('بررسی نشست ناموفق بود:', error.message);
    }

  } finally {
    if (authCheckController === controller) {
      authCheckController = null;
    }
  }
}

/* =====================================================
   NAVIGATION
   ===================================================== */

function showSection(sectionId) {
  document.querySelectorAll('.page-section').forEach(section => {
    section.classList.add('hidden');
    section.style.display = 'none';
  });

  const target = $(sectionId);

  if (target) {
    target.classList.remove('hidden');
    target.style.display = '';
  }

  document.querySelectorAll('[data-section]').forEach(item => {
    item.classList.toggle(
      'active',
      item.dataset.section === sectionId
    );
  });

  document.querySelectorAll('.nav-link').forEach(item => {
    if (item.dataset.section) {
      item.classList.toggle(
        'active',
        item.dataset.section === sectionId
      );
    }
  });

  loadSection(sectionId);
}

async function loadSection(sectionId) {
  // اگر همین بخش در حال بارگذاری است،
  // درخواست جدید ایجاد نشود.
  if (sectionPromises[sectionId]) {
    return sectionPromises[sectionId];
  }

  if (sectionLoaded[sectionId]) {
    return;
  }

  const loaders = {
    adminDashboard: loadAdminDashboard,
    unitsSection: loadUnits,
    usersSection: loadUsersSection,
    evaluationsSection: loadEvaluations,
    reportsSection: loadReports,
    expertDashboard: loadExpertDashboard,
    evaluationFormSection: loadCurrentEvaluation,
    historySection: loadHistory
  };

  const loader = loaders[sectionId];

  if (!loader) return;

  const promise = (async () => {
    try {
      await loader();

      sectionLoaded[sectionId] = true;

    } catch (error) {
      if (error.name !== 'AbortError') {
        showError(error.message);
      }

    } finally {
      if (sectionPromises[sectionId] === promise) {
        delete sectionPromises[sectionId];
      }
    }
  })();

  sectionPromises[sectionId] = promise;

  return promise;
}

/* =====================================================
   ADMIN DASHBOARD
   ===================================================== */

async function loadAdminDashboard() {
  const [unitsResult, usersResult, evaluationsResult] =
    await Promise.all([
      api('/api/admin/units?page=1'),
      api('/api/admin/users'),
      api('/api/admin/evaluations')
    ]);

  const users = usersResult.users || [];
  const evaluations = evaluationsResult.evaluations || [];

  const totalUnits = unitsResult.pagination?.total ??
    (unitsResult.units || []).length;

  const activeUsers = users.filter(user =>
    Number(user.active) === 1
  );

  const activeEvaluations = evaluations.filter(e =>
    e.average_score !== undefined
  );

  const average = activeEvaluations.length
    ? activeEvaluations.reduce(
        (sum, e) => sum + Number(e.average_score || 0),
        0
      ) / activeEvaluations.length
    : 0;

  if ($('statUnits')) {
    $('statUnits').textContent = numberFormat(totalUnits);
  }

  if ($('statUsers')) {
    $('statUsers').textContent =
      numberFormat(activeUsers.length);
  }

  if ($('statEvaluations')) {
    $('statEvaluations').textContent =
      numberFormat(evaluations.length);
  }

  if ($('statAverage')) {
    $('statAverage').textContent = average.toFixed(2);
  }

  evaluationsCache = evaluations;
  usersCache = users;

  renderRecentEvaluations(
    evaluations.slice(0, 8),
    'recentEvaluations'
  );
}

/* =====================================================
   UNITS
   ===================================================== */

async function fetchUnitsPage(page = 1, search = '') {
  const params = new URLSearchParams();

  params.set('page', String(page));

  if (search) {
    params.set('search', search);
  }

  return await api(
    '/api/admin/units?' + params.toString()
  );
}

async function loadUnits(
  page = currentUnitPage,
  search = currentUnitSearch
) {
  currentUnitPage = page;
  currentUnitSearch = search;

  const list = $('unitsList');

  if (list) {
    list.innerHTML =
      '<div class="loading">در حال دریافت واحدها...</div>';
  }

  const result = await fetchUnitsPage(page, search);

  unitsCache = result.units || [];

  currentUnitPage = result.pagination?.page || 1;

  renderUnits(unitsCache);
  renderUnitsPagination(result.pagination);

  if ($('unitsSearchCount')) {
    $('unitsSearchCount').textContent =
      `تعداد واحدها: ${numberFormat(result.pagination?.total || 0)}`;
  }
}

function renderUnits(units) {
  const list = $('unitsList');

  if (!list) return;

  if (!units || units.length === 0) {
    list.innerHTML =
      '<div class="empty-state">واحدی پیدا نشد.</div>';
    return;
  }

  list.innerHTML = units.map(unit => `
    <div class="unit-card" data-unit-id="${unit.id}">
      <div class="unit-info">
        <strong>${escapeHTML(unit.name)}</strong>

        <div class="unit-meta">
          ${escapeHTML(unit.province || '')}
          ${unit.city ? ' - ' + escapeHTML(unit.city) : ''}
          ${unit.ownership ? ' | ' + escapeHTML(unit.ownership) : ''}
        </div>

        ${unit.rahkaran_code
          ? `<small>کد راهکاران: ${escapeHTML(unit.rahkaran_code)}</small>`
          : ''}
      </div>

      <div class="unit-actions">
        <button type="button"
          class="btn btn-small"
          data-action="edit-unit"
          data-id="${unit.id}">
          ویرایش
        </button>

        <button type="button"
          class="btn btn-small btn-danger"
          data-action="delete-unit"
          data-id="${unit.id}">
          حذف
        </button>
      </div>
    </div>
  `).join('');
}

function renderUnitsPagination(pagination = {}) {
  const container = $('unitsPagination');

  if (!container) return;

  const page = Number(pagination.page || 1);
  const totalPages = Number(pagination.totalPages || 0);
  const total = Number(pagination.total || 0);

  if (totalPages <= 1) {
    container.innerHTML = total
      ? `<span>نمایش ${numberFormat(total)} واحد</span>`
      : '';
    return;
  }

  container.innerHTML = `
    <div class="pagination-info">
      صفحه ${numberFormat(page)} از ${numberFormat(totalPages)}
      - مجموع ${numberFormat(total)} واحد
    </div>

    <div class="pagination-buttons">
      <button type="button"
        data-unit-page="${page - 1}"
        ${page <= 1 ? 'disabled' : ''}>
        قبلی
      </button>

      <span>${numberFormat(page)}</span>

      <button type="button"
        data-unit-page="${page + 1}"
        ${page >= totalPages ? 'disabled' : ''}>
        بعدی
      </button>
    </div>
  `;
}

function searchUnits(value) {
  currentUnitSearch = String(value || '').trim();
  currentUnitPage = 1;

  clearTimeout(unitSearchTimer);

  unitSearchTimer = setTimeout(() => {
    loadUnits(1, currentUnitSearch).catch(error => {
      showError(error.message);
    });
  }, 300);
}

async function changeUnitPage(page) {
  const input = $('unitSearch') || $('unitsSearchBox');

  const search =
    input?.value?.trim() || currentUnitSearch;

  if (page < 1) return;

  try {
    await loadUnits(page, search);
  } catch (error) {
    showError(error.message);
  }
}

/* =====================================================
   UNIT FORM
   ===================================================== */

async function handleUnitSubmit(event) {
  event.preventDefault();

  const name = $('unitName')?.value.trim();

  if (!name) {
    showError('نام واحد را وارد کنید.');
    return;
  }

  const button = event.submitter ||
    document.querySelector(
      '#unitForm button[type="submit"]'
    );

  setButtonLoading(button, true, 'در حال ثبت...');

  try {
    await api('/api/admin/units', {
      method: 'POST',
      body: {
        name,
        description: $('unitDescription')?.value.trim() || ''
      }
    });

    $('unitForm')?.reset();

    allUnitsCache = null;
    sectionLoaded.usersSection = false;

    showToast('واحد با موفقیت ثبت شد.');

    await loadUnits(1, currentUnitSearch);

  } catch (error) {
    showError(error.message);

  } finally {
    setButtonLoading(button, false);
  }
}

async function editUnit(id) {
  const unit = unitsCache.find(
    u => Number(u.id) === Number(id)
  );

  if (!unit) {
    showError(
      'اطلاعات واحد پیدا نشد. صفحه را تازه‌سازی کنید.'
    );
    return;
  }

  const newName = prompt('نام جدید واحد:', unit.name);

  if (newName === null) return;

  if (!newName.trim()) {
    showError('نام واحد نمی‌تواند خالی باشد.');
    return;
  }

  try {
    await api('/api/admin/units', {
      method: 'PATCH',
      body: {
        id: unit.id,
        name: newName.trim(),
        province: unit.province || '',
        city: unit.city || '',
        ownership: unit.ownership || '',
        rahkaran_code: unit.rahkaran_code || '',
        expert_phone: unit.expert_phone || ''
      }
    });

    allUnitsCache = null;

    showToast('اطلاعات واحد ویرایش شد.');

    await loadUnits(
      currentUnitPage,
      currentUnitSearch
    );

  } catch (error) {
    showError(error.message);
  }
}

async function deleteUnit(id) {
  const unit = unitsCache.find(
    u => Number(u.id) === Number(id)
  );

  if (!unit) return;

  if (!confirm(
    `آیا از حذف واحد «${unit.name}» مطمئن هستید؟\n` +
    'فقط واحد فاقد سابقه و حساب کارشناس قابل حذف است.'
  )) return;

  try {
    const result = await api('/api/admin/units', {
      method: 'DELETE',
      body: {
        id: Number(id)
      }
    });

    allUnitsCache = null;

    showToast(result.message || 'واحد حذف شد.');

    await loadUnits(
      currentUnitPage,
      currentUnitSearch
    );

  } catch (error) {
    showError(error.message);
  }
}

async function deleteUnusedUnits() {
  const button = $('deleteUnusedUnitsBtn');

  const confirmed = confirm(
    'واحدهایی حذف می‌شوند که:\n\n' +
    '۱. هیچ سابقه ارزیابی ندارند.\n' +
    '۲. هیچ حساب کارشناس متصل به آن‌ها نیست.\n\n' +
    'واحدهای دارای سابقه یا حساب کاربری حذف نمی‌شوند.\n\n' +
    'آیا ادامه می‌دهید؟'
  );

  if (!confirmed) return;

  setButtonLoading(
    button,
    true,
    'در حال بررسی و حذف...'
  );

  try {
    const result = await api('/api/admin/units', {
      method: 'POST',
      body: {
        action: 'delete_without_history'
      }
    });

    allUnitsCache = null;
    sectionLoaded.usersSection = false;

    showToast(
      result.message ||
      `${numberFormat(result.deleted)} واحد حذف شد.`
    );

    await loadUnits(1, currentUnitSearch);

  } catch (error) {
    showError(error.message);

  } finally {
    setButtonLoading(button, false);
  }
}

/* =====================================================
   LOAD ALL UNITS FOR EXPERT SELECT
   ===================================================== */

async function loadAllUnitsForSelect() {
  if (allUnitsCache) {
    return allUnitsCache;
  }

  const first = await fetchUnitsPage(1, '');

  const totalPages = Number(
    first.pagination?.totalPages || 1
  );

  let all = [...(first.units || [])];

  if (totalPages > 1) {
    const requests = [];

    for (let page = 2; page <= totalPages; page++) {
      requests.push(fetchUnitsPage(page, ''));
    }

    const results = await Promise.all(requests);

    for (const result of results) {
      all.push(...(result.units || []));
    }
  }

  allUnitsCache = all.filter(
    unit => Number(unit.active) === 1
  );

  return allUnitsCache;
}

async function fillUnitSelect() {
  const select = $('expertUnit');

  if (!select) return;

  const units = await loadAllUnitsForSelect();

  const currentValue = select.value;

  select.innerHTML = `
    <option value="">انتخاب واحد</option>

    ${units.map(unit => `
      <option value="${unit.id}">
        ${escapeHTML(unit.name)}
      </option>
    `).join('')}
  `;

  if (currentValue) {
    select.value = currentValue;
  }
}

/* =====================================================
   EXCEL / CSV UNIT IMPORT
   ===================================================== */

function normalizeImportHeader(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .toLowerCase();
}

function findImportColumn(headers, candidates) {
  return headers.findIndex(header =>
    candidates.includes(normalizeImportHeader(header))
  );
}

function parseUnitRows(rows) {
  if (!rows.length) return [];

  const headers = rows[0].map(normalizeImportHeader);

  const nameIndex = findImportColumn(headers, [
    'نامواحد',
    'واحد',
    'نام',
    'unit',
    'unitname'
  ]);

  const provinceIndex = findImportColumn(headers, [
    'استان',
    'province'
  ]);

  const cityIndex = findImportColumn(headers, [
    'شهر',
    'شهرستان',
    'city'
  ]);

  const ownershipIndex = findImportColumn(headers, [
    'مالکیت',
    'نوعمالکیت',
    'ownership'
  ]);

  const codeIndex = findImportColumn(headers, [
    'کدراهکاران',
    'کدواحد',
    'rahkarancode'
  ]);

  const phoneIndex = findImportColumn(headers, [
    'تلفنکارشناس',
    'شمارهتماس',
    'تلفن',
    'expertphone'
  ]);

  const hasHeader = nameIndex >= 0;
  const start = hasHeader ? 1 : 0;
  const nameCol = hasHeader ? nameIndex : 0;

  const result = [];

  for (let i = start; i < rows.length; i++) {
    const row = rows[i] || [];

    const name = String(row[nameCol] ?? '').trim();

    if (!name) continue;

    result.push({
      name,
      province:
        provinceIndex >= 0 ? row[provinceIndex] || '' : '',
      city:
        cityIndex >= 0 ? row[cityIndex] || '' : '',
      ownership:
        ownershipIndex >= 0 ? row[ownershipIndex] || '' : '',
      rahkaran_code:
        codeIndex >= 0 ? row[codeIndex] || '' : '',
      expert_phone:
        phoneIndex >= 0 ? row[phoneIndex] || '' : ''
    });
  }

  return result;
}

async function importUnitsFile() {
  const fileInput = $('unitsFile');
  const status = $('unitsImportStatus');
  const button = $('importUnitsBtn');

  const file = fileInput?.files?.[0];

  if (!file) {
    showError('ابتدا فایل Excel یا CSV را انتخاب کنید.');
    return;
  }

  if (typeof XLSX === 'undefined') {
    showError(
      'کتابخانه Excel بارگذاری نشده است. صفحه را تازه‌سازی کنید.'
    );
    return;
  }

  setButtonLoading(button, true, 'در حال خواندن فایل...');

  if (status) {
    status.textContent = 'در حال خواندن فایل...';
  }

  try {
    const buffer = await file.arrayBuffer();

    const workbook = XLSX.read(buffer, {
      type: 'array'
    });

    const firstSheet =
      workbook.Sheets[workbook.SheetNames[0]];

    const rows = XLSX.utils.sheet_to_json(firstSheet, {
      header: 1,
      defval: '',
      raw: false
    });

    const units = parseUnitRows(rows);

    if (!units.length) {
      throw new Error(
        'هیچ واحد معتبری در فایل پیدا نشد.'
      );
    }

    let inserted = 0;
    let updated = 0;
    let duplicates = 0;
    let skipped = 0;

    const chunkSize = 100;

    for (let i = 0; i < units.length; i += chunkSize) {
      const chunk = units.slice(i, i + chunkSize);

      if (status) {
        status.textContent =
          `در حال ارسال ${numberFormat(
            Math.min(i + chunkSize, units.length)
          )} از ${numberFormat(units.length)} واحد...`;
      }

      const result = await api(
        '/api/admin/units/import',
        {
          method: 'POST',
          body: {
            units: chunk
          }
        }
      );

      inserted += Number(result.inserted || 0);
      updated += Number(result.updated || 0);
      duplicates += Number(result.duplicates || 0);
      skipped += Number(result.skipped || 0);
    }

    allUnitsCache = null;
    sectionLoaded.usersSection = false;

    if (status) {
      status.textContent =
        `ثبت جدید: ${numberFormat(inserted)} | ` +
        `به‌روزرسانی: ${numberFormat(updated)} | ` +
        `تکراری داخل فایل: ${numberFormat(duplicates)} | ` +
        `رد شده: ${numberFormat(skipped)}`;
    }

    showToast('ورود اطلاعات واحدها انجام شد.');

    if (fileInput) {
      fileInput.value = '';
    }

    await loadUnits(1, currentUnitSearch);

  } catch (error) {
    if (status) {
      status.textContent = error.message;
    }

    showError(error.message);

  } finally {
    setButtonLoading(button, false);
  }
}

/* =====================================================
   USERS
   ===================================================== */

async function loadUsersSection() {
  await Promise.all([
    fillUnitSelect(),
    loadUsers()
  ]);
}

async function loadUsers() {
  const result = await api('/api/admin/users');

  usersCache = result.users || [];

  renderUsers(usersCache);
}

function renderUsers(users) {
  const list = $('usersList');

  if (!list) return;

  if (!users.length) {
    list.innerHTML =
      '<div class="empty-state">کارشناسی ثبت نشده است.</div>';
    return;
  }

  list.innerHTML = users.map(user => `
    <div class="user-card">
      <div>
        <strong>${escapeHTML(user.full_name)}</strong>
        <div>${escapeHTML(user.username)}</div>
        <small>${escapeHTML(user.unit_name || 'بدون واحد')}</small>
        <small>
          ${Number(user.active) === 1 ? 'فعال' : 'غیرفعال'}
        </small>
      </div>

      <div class="user-actions">
        <button type="button"
          class="btn btn-small"
          data-action="toggle-user"
          data-id="${user.id}"
          data-active="${Number(user.active) === 1 ? 0 : 1}">
          ${Number(user.active) === 1
            ? 'غیرفعال‌سازی'
            : 'فعال‌سازی'}
        </button>

        <button type="button"
          class="btn btn-small"
          data-action="reset-user-password"
          data-id="${user.id}">
          تغییر رمز
        </button>
      </div>
    </div>
  `).join('');
}

async function handleUserSubmit(event) {
  event.preventDefault();

  const fullName = $('expertFullName')?.value.trim();
  const username = $('expertUsername')?.value.trim();
  const password = $('expertPassword')?.value || '';
  const unitId = Number($('expertUnit')?.value || 0);

  if (!fullName || !username || !password || !unitId) {
    showError('تمام اطلاعات کارشناس را تکمیل کنید.');
    return;
  }

  if (password.length < 10) {
    showError('رمز عبور باید حداقل ۱۰ کاراکتر باشد.');
    return;
  }

  const button = event.submitter;

  setButtonLoading(button, true, 'در حال ثبت...');

  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: {
        full_name: fullName,
        username,
        password,
        unit_id: unitId
      }
    });

    $('userForm')?.reset();

    await loadUsers();

    showToast('حساب کارشناس ساخته شد.');

  } catch (error) {
    showError(error.message);

  } finally {
    setButtonLoading(button, false);
  }
}

async function toggleUser(id, active) {
  const user = usersCache.find(
    u => Number(u.id) === Number(id)
  );

  if (!user) return;

  const actionText = active ? 'فعال' : 'غیرفعال';

  if (!confirm(
    `حساب کاربری ${user.full_name} ${actionText} شود؟`
  )) return;

  try {
    await api('/api/admin/users', {
      method: 'PATCH',
      body: {
        id: Number(id),
        active: Boolean(Number(active))
      }
    });

    await loadUsers();

    showToast(`حساب کاربری ${actionText} شد.`);

  } catch (error) {
    showError(error.message);
  }
}

async function resetUserPassword(id) {
  const password = prompt(
    'رمز عبور جدید را وارد کنید:'
  );

  if (password === null) return;

  if (password.length < 10) {
    showError('رمز عبور باید حداقل ۱۰ کاراکتر باشد.');
    return;
  }

  try {
    await api('/api/admin/users', {
      method: 'PATCH',
      body: {
        id: Number(id),
        password
      }
    });

    showToast('رمز عبور تغییر کرد.');

  } catch (error) {
    showError(error.message);
  }
}

/* =====================================================
   EVALUATIONS - ADMIN
   ===================================================== */

async function loadEvaluations() {
  const date = $('evaluationFilterDate')?.value || '';

  const query = date
    ? `?date=${encodeURIComponent(date)}`
    : '';

  const result = await api(
    '/api/admin/evaluations' + query
  );

  evaluationsCache = result.evaluations || [];

  renderEvaluations(evaluationsCache);
}

function renderEvaluations(evaluations) {
  const list = $('evaluationsList');

  if (!list) return;

  if (!evaluations.length) {
    list.innerHTML =
      '<div class="empty-state">ارزیابی‌ای پیدا نشد.</div>';
    return;
  }

  list.innerHTML = evaluations.map(e => `
    <div class="evaluation-card">
      <div class="evaluation-card-header">
        <strong>${escapeHTML(e.unit_name || '')}</strong>
        <span>${escapeHTML(e.evaluation_date || '')}</span>
      </div>

      <div class="evaluation-card-body">
        <span>تعداد خودرو: ${numberFormat(e.vehicle_count)}</span>
        <span>
          میانگین: ${Number(e.average_score || 0).toFixed(2)} از ۵
        </span>
        <span>امتیاز: ${numberFormat(e.score_percent)} از ۱۰۰</span>
        <span>کارشناس: ${escapeHTML(e.expert_name || '')}</span>
      </div>

      <div class="evaluation-card-footer">
        <span>${escapeHTML(e.overall_status || '')}</span>

        <button type="button"
          class="btn btn-small"
          data-action="show-evaluation"
          data-id="${e.id}">
          جزئیات
        </button>
      </div>
    </div>
  `).join('');
}

function filterEvaluations() {
  sectionLoaded.evaluationsSection = false;

  loadEvaluations().catch(error => {
    showError(error.message);
  });
}

function resetEvaluationsFilter() {
  if ($('evaluationFilterDate')) {
    $('evaluationFilterDate').value = '';
  }

  filterEvaluations();
}

function showEvaluationDetails(id) {
  const evaluation = evaluationsCache.find(
    e => Number(e.id) === Number(id)
  );

  if (!evaluation) return;

  const issues = evaluation.issues || [];

  const issueText = issues.length
    ? issues.map((issue, index) =>
        `${index + 1}. راننده: ${issue.driver_name || '—'} | پلاک: ${issue.vehicle_plate || '—'}\n${issue.description}`
      ).join('\n\n')
    : 'موردی ثبت نشده است.';

  alert(
    `واحد: ${evaluation.unit_name}\n` +
    `تاریخ: ${evaluation.evaluation_date}\n` +
    `تعداد خودرو: ${evaluation.vehicle_count}\n` +
    `میانگین امتیاز: ${evaluation.average_score}\n` +
    `وضعیت کلی: ${evaluation.overall_status || '—'}\n\n` +
    `توضیحات:\n${evaluation.comments || '—'}\n\n` +
    `مشکلات:\n${issueText}`
  );
}

/* =====================================================
   RECENT EVALUATIONS
   ===================================================== */

function renderRecentEvaluations(evaluations, elementId) {
  const container = $(elementId);

  if (!container) return;

  if (!evaluations.length) {
    container.innerHTML =
      '<div class="empty-state">هنوز ارزیابی ثبت نشده است.</div>';
    return;
  }

  container.innerHTML = evaluations.map(e => `
    <div class="recent-item">
      <strong>${escapeHTML(e.unit_name || '')}</strong>
      <span>${escapeHTML(e.evaluation_date || '')}</span>
      <span>
        میانگین: ${Number(e.average_score || 0).toFixed(2)}
      </span>
    </div>
  `).join('');
}

/* =====================================================
   EXPERT DASHBOARD
   ===================================================== */

async function loadExpertDashboard() {
  if ($('expertUnitName')) {
    $('expertUnitName').textContent =
      currentUser?.unit_name || '';
  }

  const result = await api(
    '/api/my/evaluation?date=' + todayISO()
  );

  const evaluation = result.evaluation;

  const status = $('expertTodayStatus');

  if (status) {
    status.textContent = evaluation
      ? 'ارزیابی امروز ثبت شده است.'
      : 'هنوز ارزیابی امروز ثبت نشده است.';
  }

  if ($('expertTodayAverage')) {
    $('expertTodayAverage').textContent = evaluation
      ? Number(evaluation.average_score || 0).toFixed(2)
      : '—';
  }
}

/* =====================================================
   EVALUATION FORM
   ===================================================== */

const CRITERIA = [
  {
    key: 'driving_score',
    label: 'نحوه رانندگی'
  },
  {
    key: 'cooperation_score',
    label: 'همکاری و رفتار عوامل ترابری'
  },
  {
    key: 'punctuality_score',
    label: 'حضور به موقع'
  },
  {
    key: 'duties_score',
    label: 'انجام وظایف'
  },
  {
    key: 'quarantine_score',
    label: 'رعایت ضوابط قرنطینه'
  },
  {
    key: 'discipline_score',
    label: 'نظم و انضباط'
  }
];

function renderCriteria(evaluation = null) {
  const container = $('criteriaContainer');

  if (!container) return;

  const scores = evaluation || {};

  container.innerHTML = CRITERIA.map(item => {
    const selected = Number(scores[item.key] || 3);

    return `
      <div class="criterion-item">
        <label>${item.label}</label>

        <select
          class="criterion-score"
          data-score-key="${item.key}">

          ${[1, 2, 3, 4, 5].map(value => `
            <option value="${value}"
              ${selected === value ? 'selected' : ''}>
              ${value} - ${[
                'ضعیف',
                'قابل قبول',
                'متوسط',
                'خوب',
                'عالی'
              ][value - 1]}
            </option>
          `).join('')}

        </select>
      </div>
    `;
  }).join('');

  updateScorePreview();
}

function collectScores() {
  const result = {};

  document.querySelectorAll('[data-score-key]').forEach(input => {
    result[input.dataset.scoreKey] = Number(input.value);
  });

  return result;
}

function updateScorePreview() {
  const scores = Object.values(collectScores());

  if (!scores.length) return;

  const average =
    scores.reduce((a, b) => a + b, 0) / scores.length;

  if ($('scorePreview')) {
    $('scorePreview').textContent =
      `${average.toFixed(2)} از ۵`;
  }
}

function getVehicleCount() {
  const possibleIds = [
    'vehicleCount',
    'evaluationVehicleCount',
    'carCount',
    'numberOfVehicles'
  ];

  for (const id of possibleIds) {
    if ($(id)) {
      return Number($(id).value || 0);
    }
  }

  return 0;
}

function setVehicleCount(value) {
  const possibleIds = [
    'vehicleCount',
    'evaluationVehicleCount',
    'carCount',
    'numberOfVehicles'
  ];

  for (const id of possibleIds) {
    if ($(id)) {
      $(id).value = value ?? 0;
      return;
    }
  }
}

function renderIssues(issues = []) {
  const container = $('issuesContainer');

  if (!container) return;

  container.innerHTML = '';

  if (!issues.length) {
    addIssueRow();
    return;
  }

  issues.forEach(issue => addIssueRow(issue));
}

function addIssueRow(issue = {}) {
  const container = $('issuesContainer');

  if (!container) return;

  const row = document.createElement('div');

  row.className = 'issue-row';

  row.innerHTML = `
    <div class="issue-fields">
      <input type="text"
        class="issue-driver"
        placeholder="نام راننده"
        value="${escapeHTML(issue.driver_name || '')}">

      <input type="text"
        class="issue-plate"
        placeholder="پلاک خودرو"
        value="${escapeHTML(issue.vehicle_plate || '')}">

      <textarea class="issue-description"
        placeholder="شرح مشکل">${escapeHTML(issue.description || '')}</textarea>
    </div>

    <button type="button"
      class="btn btn-small btn-danger remove-issue">
      حذف
    </button>
  `;

  row.querySelector('.remove-issue').addEventListener(
    'click',
    () => row.remove()
  );

  container.appendChild(row);
}

function collectIssues() {
  const rows = document.querySelectorAll('.issue-row');

  return Array.from(rows).map(row => ({
    driver_name:
      row.querySelector('.issue-driver')?.value.trim() || '',

    vehicle_plate:
      row.querySelector('.issue-plate')?.value.trim() || '',

    description:
      row.querySelector('.issue-description')?.value.trim() || ''
  })).filter(issue => issue.description);
}

async function loadCurrentEvaluation() {
  const dateInput = $('evaluationDate');

  if (dateInput && !dateInput.value) {
    dateInput.value = todayISO();
  }

  if ($('evaluationUnitName')) {
    $('evaluationUnitName').textContent =
      currentUser?.unit_name || '';
  }

  const date = dateInput?.value || todayISO();

  const result = await api(
    '/api/my/evaluation?date=' +
    encodeURIComponent(date)
  );

  currentEvaluation = result.evaluation;

  if (currentEvaluation) {
    fillEvaluationForm(currentEvaluation);
  } else {
    resetEvaluationForm();
  }
}

function fillEvaluationForm(evaluation) {
  renderCriteria(evaluation);

  setVehicleCount(evaluation.vehicle_count || 0);

  if ($('generalComment')) {
    $('generalComment').value =
      evaluation.comments || '';
  }

  const statusElement =
    $('overallStatus') ||
    $('evaluationStatus') ||
    $('overall_status');

  if (statusElement) {
    statusElement.value =
      evaluation.overall_status || '';
  }

  renderIssues(evaluation.issues || []);
}

function resetEvaluationForm() {
  renderCriteria(null);

  setVehicleCount(0);

  if ($('generalComment')) {
    $('generalComment').value = '';
  }

  const statusElement =
    $('overallStatus') ||
    $('evaluationStatus') ||
    $('overall_status');

  if (statusElement) {
    statusElement.value = '';
  }

  renderIssues([]);
}

async function submitEvaluation(event) {
  event?.preventDefault();

  if (evaluationSubmitting) return;

  const date =
    $('evaluationDate')?.value || todayISO();

  const scores = collectScores();

  if (Object.keys(scores).length !== 6) {
    showError('امتیازدهی کامل نیست.');
    return;
  }

  const button = $('submitEvaluationBtn');

  evaluationSubmitting = true;

  setButtonLoading(
    button,
    true,
    'در حال ثبت ارزیابی...'
  );

  const statusElement =
    $('overallStatus') ||
    $('evaluationStatus') ||
    $('overall_status');

  const data = {
    evaluation_date: date,
    vehicle_count: getVehicleCount(),
    ...scores,
    overall_status: statusElement?.value || '',
    comments: $('generalComment')?.value.trim() || '',
    issues: collectIssues()
  };

  try {
    const result = await api('/api/evaluations', {
      method: 'POST',
      body: data
    });

    currentEvaluation = result.evaluation || null;

    showToast(result.message || 'ارزیابی ثبت شد.');

    // فقط داشبورد کارشناس به‌روزرسانی شود.
    sectionLoaded.expertDashboard = false;

    delete sectionPromises.expertDashboard;

    await loadExpertDashboard();

    sectionLoaded.expertDashboard = true;

    sectionLoaded.historySection = false;

  } catch (error) {
    showError(error.message);

  } finally {
    evaluationSubmitting = false;

    setButtonLoading(button, false);
  }
}

/* =====================================================
   EXPERT HISTORY
   ===================================================== */

async function loadHistory() {
  const result = await api('/api/my/history');

  historyCache = result.evaluations || [];

  renderHistory(historyCache);
}

function renderHistory(evaluations) {
  const container = $('expertHistory');

  if (!container) return;

  if (!evaluations.length) {
    container.innerHTML =
      '<div class="empty-state">سابقه‌ای ثبت نشده است.</div>';
    return;
  }

  container.innerHTML = evaluations.map(e => `
    <div class="history-card">
      <div class="history-header">
        <strong>${escapeHTML(e.evaluation_date || '')}</strong>
        <span>
          ${escapeHTML(
            e.unit_name || currentUser?.unit_name || ''
          )}
        </span>
      </div>

      <div class="history-body">
        <span>تعداد خودرو: ${numberFormat(e.vehicle_count)}</span>

        <span>
          میانگین: ${Number(e.average_score || 0).toFixed(2)} از ۵
        </span>

        <span>
          امتیاز: ${numberFormat(e.score_percent)} از ۱۰۰
        </span>
      </div>

      <div>${escapeHTML(e.overall_status || '')}</div>

      <button type="button"
        class="btn btn-small"
        data-action="show-history"
        data-id="${e.id}">
        جزئیات
      </button>
    </div>
  `).join('');
}

function showHistoryDetails(id) {
  const evaluation = historyCache.find(
    e => Number(e.id) === Number(id)
  );

  if (!evaluation) return;

  const issues = evaluation.issues || [];

  const issueText = issues.length
    ? issues.map((issue, index) =>
        `${index + 1}. ${issue.driver_name || '—'} / ${issue.vehicle_plate || '—'}\n${issue.description}`
      ).join('\n\n')
    : 'موردی ثبت نشده است.';

  alert(
    `تاریخ: ${evaluation.evaluation_date}\n` +
    `تعداد خودرو: ${evaluation.vehicle_count}\n` +
    `میانگین: ${evaluation.average_score}\n` +
    `وضعیت: ${evaluation.overall_status || '—'}\n\n` +
    `توضیحات:\n${evaluation.comments || '—'}\n\n` +
    `مشکلات:\n${issueText}`
  );
}

/* =====================================================
   REPORTS
   ===================================================== */

async function loadReports() {
  const container = $('reportsSection');

  if (container && !container.dataset.initialized) {
    container.dataset.initialized = '1';
  }
}

async function exportReports() {
  const button = $('exportBtn');

  setButtonLoading(
    button,
    true,
    'در حال دریافت گزارش...'
  );

  try {
    const token = getToken();

    const response = await fetch(
      API_URL + '/api/admin/export',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`
        },
        cache: 'no-store'
      }
    );

    if (!response.ok) {
      let message = 'دریافت گزارش ناموفق بود.';

      try {
        const data = await response.json();
        message = data.error || message;
      } catch {
        // پاسخ غیر JSON
      }

      throw new Error(message);
    }

    const blob = await response.blob();

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download =
      `گزارش-ارزیابی-ترابری-${todayISO()}.csv`;

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);

    showToast('گزارش دریافت شد.');

  } catch (error) {
    showError(error.message);

  } finally {
    setButtonLoading(button, false);
  }
}

/* =====================================================
   EVENT DELEGATION
   ===================================================== */

function attachGlobalEvents() {
  // جلوگیری از ثبت چندباره رویدادها
  if (globalEventsAttached) return;

  globalEventsAttached = true;

  document.addEventListener('click', event => {
    const nav = event.target.closest('[data-section]');

    if (nav) {
      event.preventDefault();

      const section = nav.dataset.section;

      if (section) {
        showSection(section);
      }

      return;
    }

    const actionButton =
      event.target.closest('[data-action]');

    if (actionButton) {
      const action = actionButton.dataset.action;
      const id = Number(actionButton.dataset.id);

      if (action === 'edit-unit') {
        editUnit(id);
      }

      if (action === 'delete-unit') {
        deleteUnit(id);
      }

      if (action === 'toggle-user') {
        toggleUser(
          id,
          actionButton.dataset.active
        );
      }

      if (action === 'reset-user-password') {
        resetUserPassword(id);
      }

      if (action === 'show-evaluation') {
        showEvaluationDetails(id);
      }

      if (action === 'show-history') {
        showHistoryDetails(id);
      }

      return;
    }

    const pageButton =
      event.target.closest('[data-unit-page]');

    if (pageButton) {
      changeUnitPage(
        Number(pageButton.dataset.unitPage)
      );
    }
  });

  // فرم ورود
  $('loginForm')?.addEventListener(
    'submit',
    login
  );

  // فرم ثبت واحد
  $('unitForm')?.addEventListener(
    'submit',
    handleUnitSubmit
  );

  // فرم ثبت کارشناس
  $('userForm')?.addEventListener(
    'submit',
    handleUserSubmit
  );

  // جستجوی واحدها
  const searchInput = $('unitSearch');

  if (searchInput) {
    searchInput.addEventListener('input', event => {
      searchUnits(event.target.value);
    });
  }

  const alternateSearch = $('unitsSearchBox');

  if (
    alternateSearch &&
    alternateSearch.tagName === 'INPUT' &&
    alternateSearch !== searchInput
  ) {
    alternateSearch.addEventListener('input', event => {
      searchUnits(event.target.value);
    });
  }

  // حذف گروهی واحدهای بدون سابقه
  $('deleteUnusedUnitsBtn')?.addEventListener(
    'click',
    deleteUnusedUnits
  );

  // ورود فایل واحدها
  $('importUnitsBtn')?.addEventListener(
    'click',
    importUnitsFile
  );

  // افزودن ردیف مشکل
  $('addIssueBtn')?.addEventListener(
    'click',
    () => addIssueRow()
  );

  // ثبت ارزیابی
  $('submitEvaluationBtn')?.addEventListener(
    'click',
    submitEvaluation
  );

  $('evaluationFormSection')?.addEventListener(
    'submit',
    submitEvaluation
  );

  // تغییر تاریخ ارزیابی
  $('evaluationDate')?.addEventListener(
    'change',
    () => {
      loadCurrentEvaluation().catch(error => {
        showError(error.message);
      });
    }
  );

  // فیلتر ارزیابی‌ها
  $('filterEvaluationsBtn')?.addEventListener(
    'click',
    filterEvaluations
  );

  $('resetEvaluationsBtn')?.addEventListener(
    'click',
    resetEvaluationsFilter
  );

  // خروجی گزارش
  $('exportBtn')?.addEventListener(
    'click',
    exportReports
  );

  // تغییر امتیازها
  $('criteriaContainer')?.addEventListener(
    'change',
    event => {
      if (
        event.target.matches('[data-score-key]')
      ) {
        updateScorePreview();
      }
    }
  );
}

/* =====================================================
   INITIALIZATION
   ===================================================== */

function initializeApp() {
  attachGlobalEvents();

  checkExistingLogin();
}

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    initializeApp,
    { once: true }
  );
} else {
  initializeApp();
}
