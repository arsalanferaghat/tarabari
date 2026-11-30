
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

function normalizeName(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .toLocaleLowerCase('fa');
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

    if ($('statUnits')) {
      $('statUnits').textContent =
        unitsCache.filter(unit => Number(unit.active) !== 0).length;
    }

    if ($('statUsers')) {
      $('statUsers').textContent = usersCache.length;
    }

    if ($('statEvaluations')) {
      $('statEvaluations').textContent = evaluationsCache.length;
    }

    const scores = evaluationsCache
      .map(item => Number(item.score_percent ?? item.average_score * 20))
      .filter(value => Number.isFinite(value));

    const average = scores.length
      ? scores.reduce((sum, value) => sum + value, 0) / scores.length
      : 0;

    if ($('statAverage')) {
      $('statAverage').textContent = `${average.toFixed(1)}٪`;
    }

    renderRecentEvaluations();

  } catch (error) {
    showError(error.message);
  }
}

function renderRecentEvaluations() {
  const container = $('recentEvaluations');
  if (!container) return;

  const items = [...evaluationsCache].slice(0, 8);

  if (!items.length) {
    container.innerHTML =
      '<div class="empty-state">هنوز ارزیابی ثبت نشده است.</div>';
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
  if (!container) return;

  const searchInput = $('unitSearch');
  const searchText = normalizeName(searchInput?.value || '');

  const filteredUnits = unitsCache.filter(unit =>
    normalizeName(unit.name).includes(searchText)
  );

  const countBox = $('unitsSearchCount');

  if (countBox) {
    countBox.textContent =
      `نمایش ${filteredUnits.length} واحد از مجموع ${unitsCache.length} واحد`;
  }

  if (!unitsCache.length) {
    container.innerHTML =
      '<div class="empty-state">هنوز واحدی ثبت نشده است.</div>';
    return;
  }

  if (!filteredUnits.length) {
    container.innerHTML =
      '<div class="empty-state">واحدی با این نام پیدا نشد.</div>';
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>ردیف</th>
            <th>نام واحد</th>
            <th>وضعیت</th>
            <th>عملیات</th>
          </tr>
        </thead>
        <tbody>
          ${filteredUnits.map((unit, index) => {
            const active = Number(unit.active) !== 0;

            return `
              <tr>
                <td>${index + 1}</td>
                <td>${escapeHTML(unit.name)}</td>
                <td>
                  <span class="${active ? 'status-active' : 'status-inactive'}">
                    ${active ? 'فعال' : 'غیرفعال'}
                  </span>
                </td>
                <td>
                  <div style="display:flex;gap:7px;flex-wrap:wrap;">
                    <button
                      type="button"
                      class="edit-unit-btn"
                      data-unit-id="${Number(unit.id)}"
                      style="background:#146c43;color:white;border:0;border-radius:7px;padding:7px 13px;cursor:pointer;">
                      ویرایش
                    </button>
                    <button
                      type="button"
                      class="delete-unit-btn"
                      data-unit-id="${Number(unit.id)}"
                      style="background:#b83232;color:white;border:0;border-radius:7px;padding:7px 13px;cursor:pointer;">
                      حذف
                    </button>
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('.edit-unit-btn').forEach(button => {
    button.addEventListener('click', () => {
      editUnit(Number(button.dataset.unitId));
    });
  });

  container.querySelectorAll('.delete-unit-btn').forEach(button => {
    button.addEventListener('click', () => {
      const unit = unitsCache.find(
        item => Number(item.id) === Number(button.dataset.unitId)
      );

      if (unit) deleteUnit(Number(unit.id), unit.name);
    });
  });
}

async function editUnit(id) {
  const unit = unitsCache.find(
    item => Number(item.id) === Number(id)
  );

  if (!unit) {
    return showError('واحد موردنظر پیدا نشد.');
  }

  const newName = prompt('نام جدید واحد را وارد کنید:', unit.name);

  if (newName === null) return;

  const name = newName.trim().replace(/\s+/g, ' ');

  if (!name) {
    return showError('نام واحد نمی‌تواند خالی باشد.');
  }

  if (name === unit.name) return;

  const duplicate = unitsCache.some(item =>
    Number(item.id) !== Number(id) &&
    normalizeName(item.name) === normalizeName(name)
  );

  if (duplicate) {
    return showError('واحدی با این نام قبلاً ثبت شده است.');
  }

  if (!confirm(`نام واحد «${unit.name}» به «${name}» تغییر کند؟`)) {
    return;
  }

  try {
    await api('/api/admin/units', {
      method: 'PATCH',
      body: JSON.stringify({ id, name })
    });

    showToast('نام واحد با موفقیت ویرایش شد');

    await loadUnits();
    await loadAdminDashboard();

  } catch (error) {
    showError(error.message);
  }
}

async function deleteUnit(id, name) {
  if (!id) return;

  const confirmed = confirm(
    `آیا از حذف واحد «${name}» مطمئن هستید؟\n\n` +
    'اگر کارشناس یا سابقه ارزیابی داشته باشد، سرور اجازه حذف نخواهد داد.'
  );

  if (!confirmed) return;

  try {
    await api('/api/admin/units', {
      method: 'DELETE',
      body: JSON.stringify({ id })
    });

    showToast('واحد با موفقیت حذف شد');

    await loadUnits();
    await loadAdminDashboard();

  } catch (error) {
    showError(error.message);
  }
}

async function handleUnitSubmit(event) {
  event.preventDefault();

  const nameInput = $('unitName') || $('newUnitName');
  const descriptionInput = $('unitDescription');

  const name = nameInput?.value.trim() || '';
  const description = descriptionInput?.value.trim() || '';

  if (!name) {
    return showError('نام واحد را وارد کنید');
  }

  try {
    await api('/api/admin/units', {
      method: 'POST',
      body: JSON.stringify({ name, description })
    });

    $('unitForm')?.reset();

    showToast('واحد با موفقیت ثبت شد');

    await loadUnits();
    await loadAdminDashboard();

  } catch (error) {
    showError(error.message);
  }
}

/* =========================================
   ورود گروهی واحدها از Excel و CSV
   شش ستون اطلاعاتی
   ========================================= */

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let insideQuotes = false;

  text = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && insideQuotes && next === '"') {
      cell += '"';
      i++;
    } else if (char === '"') {
      insideQuotes = !insideQuotes;
    } else if (
      (char === ',' || char === ';' || char === '\t') &&
      !insideQuotes
    ) {
      row.push(cell);
      cell = '';
    } else if (
      (char === '\n' || char === '\r') &&
      !insideQuotes
    ) {
      if (char === '\r' && next === '\n') i++;

      row.push(cell);

      if (row.some(value => String(value).trim() !== '')) {
        rows.push(row);
      }

      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }

  row.push(cell);

  if (row.some(value => String(value).trim() !== '')) {
    rows.push(row);
  }

  return rows;
}

/* یکسان‌سازی عنوان ستون‌ها */

function normalizeHeader(value) {
  return String(value ?? '')
    .trim()
    .replace(/\u200c/g, '')
    .replace(/\s+/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[‌_ـ\-]/g, '')
    .toLocaleLowerCase('fa');
}

/* تشخیص عنوان ستون‌ها */

const UNIT_HEADER_ALIASES = {
  name: [
    'نامواحد', 'واحد', 'نام', 'name', 'unit', 'unitname'
  ],
  province: [
    'استان', 'ناماستان', 'province'
  ],
  city: [
    'شهر', 'نامشهر', 'city'
  ],
  ownership: [
    'مالکیت', 'نوعمالکیت', 'مالک', 'ownership'
  ],
  rahkaran_code: [
    'کدراهکارانی', 'کدراهکاران', 'راهکارانی', 'کدراهکارانسیستم',
    'rahkarancode', 'rahkaran'
  ],
  expert_phone: [
    'شمارهداخلی', 'داخلی', 'شمارههمراهکارشناس',
    'همراهکارشناس', 'تلفنکارشناس', 'شمارهتماس',
    'شمارهتلفن', 'expertphone', 'phone', 'mobile'
  ]
};

function detectUnitHeader(row) {
  const normalized = row.map(normalizeHeader);

  const mapping = {};

  for (const [field, aliases] of Object.entries(UNIT_HEADER_ALIASES)) {
    const index = normalized.findIndex(value =>
      aliases.includes(value)
    );

    if (index >= 0) mapping[field] = index;
  }

  return mapping;
}

/* تبدیل ردیف Excel به اطلاعات یک واحد */

function cleanCell(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

function extractUnits(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];

  const firstRow = rows[0].map(value => cleanCell(value));
  const detectedHeader = detectUnitHeader(firstRow);

  const hasHeader = Object.keys(detectedHeader).length > 0;

  const mapping = hasHeader
    ? detectedHeader
    : {
        name: 0,
        province: 1,
        city: 2,
        ownership: 3,
        rahkaran_code: 4,
        expert_phone: 5
      };

  const startIndex = hasHeader ? 1 : 0;

  const units = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];

    if (!Array.isArray(row)) continue;

    const unit = {
      name: cleanCell(row[mapping.name]),
      province: cleanCell(row[mapping.province]),
      city: cleanCell(row[mapping.city]),
      ownership: cleanCell(row[mapping.ownership]),
      rahkaran_code: cleanCell(row[mapping.rahkaran_code]),
      expert_phone: cleanCell(row[mapping.expert_phone])
    };

    if (!unit.name) continue;

    units.push(unit);
  }

  return units;
}

/* ادغام واحدهای تکراری داخل فایل
   مقدار غیرخالی ردیف جدید جایگزین قبلی می‌شود */

function mergeDuplicateUnits(units) {
  const map = new Map();

  let duplicateCount = 0;

  for (const unit of units) {
    const key = normalizeName(unit.name);

    if (!key) continue;

    if (!map.has(key)) {
      map.set(key, { ...unit });
      continue;
    }

    duplicateCount++;

    const previous = map.get(key);

    for (const field of [
      'name',
      'province',
      'city',
      'ownership',
      'rahkaran_code',
      'expert_phone'
    ]) {
      if (cleanCell(unit[field])) {
        previous[field] = cleanCell(unit[field]);
      }
    }

    map.set(key, previous);
  }

  return {
    units: [...map.values()],
    duplicateCount
  };
}

async function readUnitsFile(file) {
  if (!file) {
    throw new Error('ابتدا فایل را انتخاب کنید.');
  }

  const extension = file.name.split('.').pop().toLowerCase();

  if (extension === 'csv' || extension === 'txt') {
    const text = await file.text();
    return extractUnits(parseCSV(text));
  }

  if (extension === 'xlsx' || extension === 'xls') {
    if (typeof XLSX === 'undefined') {
      throw new Error(
        'کتابخانه خواندن Excel بارگذاری نشده است. اتصال اینترنت را بررسی و صفحه را دوباره بارگذاری کنید.'
      );
    }

    const buffer = await file.arrayBuffer();

    const workbook = XLSX.read(buffer, {
      type: 'array'
    });

    if (!workbook.SheetNames.length) {
      throw new Error('فایل Excel فاقد برگه است.');
    }

    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: false
    });

    return extractUnits(rows);
  }

  throw new Error('فرمت فایل پشتیبانی نمی‌شود. Excel یا CSV انتخاب کنید.');
}

/* ارسال واحدها به سرور */

async function importUnitsFromFile() {
  const fileInput = $('unitsFile') || $('unitImportFile');
  const statusBox = $('unitsImportStatus') || $('unitImportStatus');
  const importButton = $('importUnitsBtn') || $('importUnitsButton');

  const file = fileInput?.files?.[0];

  if (!file) {
    return showError('ابتدا فایل Excel یا CSV را انتخاب کنید.');
  }

  try {
    if (importButton) {
      importButton.disabled = true;
      importButton.textContent = 'در حال بررسی فایل...';
    }

    if (statusBox) {
      statusBox.textContent = 'در حال خواندن فایل...';
    }

    const allUnits = await readUnitsFile(file);

    if (!allUnits.length) {
      throw new Error('هیچ واحد معتبری در فایل پیدا نشد.');
    }

    const merged = mergeDuplicateUnits(allUnits);
    const units = merged.units;

    if (!units.length) {
      throw new Error('نام واحد معتبر برای ثبت وجود ندارد.');
    }

    if (statusBox) {
      statusBox.textContent =
        `${units.length} واحد شناسایی شد؛ در حال ارسال اطلاعات...`;
    }

    let totalInserted = 0;
    let totalUpdated = 0;
    let totalDuplicates = merged.duplicateCount;
    let totalSkipped = allUnits.length - units.length;

    const chunkSize = 100;

    for (let i = 0; i < units.length; i += chunkSize) {
      const chunk = units.slice(i, i + chunkSize);

      const result = await api('/api/admin/units/import', {
        method: 'POST',
        body: JSON.stringify({
          units: chunk
        })
      });

      totalInserted += Number(result.inserted || 0);
      totalUpdated += Number(result.updated || 0);
      totalDuplicates += Number(result.duplicates || 0);
      totalSkipped += Number(result.skipped || 0);

      if (statusBox) {
        statusBox.textContent =
          `در حال ارسال: ${Math.min(i + chunk.length, units.length)} از ${units.length}`;
      }
    }

    await loadUnits();
    await loadAdminDashboard();

    const message =
      `ورود گروهی انجام شد. ثبت جدید: ${totalInserted} | به‌روزرسانی: ${totalUpdated} | تکراری داخل فایل: ${merged.duplicateCount} | ردشده: ${totalSkipped}`;

    if (statusBox) {
      statusBox.textContent = message;
    }

    showToast(message);

    if (fileInput) {
      fileInput.value = '';
    }

  } catch (error) {
    if (statusBox) {
      statusBox.textContent = error.message;
    }

    showError(error.message);

  } finally {
    if (importButton) {
      importButton.disabled = false;
      importButton.textContent = 'ورود واحدها از فایل';
    }
  }
}

/* =========================================
   انتخاب واحد کارشناس
   ========================================= */

function fillUnitSelect() {
  const select = $('expertUnit');
  if (!select) return;

  const oldValue = select.value;

  select.innerHTML = '<option value="">انتخاب واحد</option>';

  unitsCache
    .filter(unit => Number(unit.active) !== 0)
    .forEach(unit => {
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
  if (!container) return;

  if (!usersCache.length) {
    container.innerHTML =
      '<div class="empty-state">هنوز کارشناس ثبت نشده است.</div>';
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
  if (!container) return;

  if (!items.length) {
    container.innerHTML =
      '<div class="empty-state">ارزیابی‌ای پیدا نشد.</div>';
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
  const date = $('evaluationFilterDate')?.value;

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

  if ($('scorePreview')) {
    $('scorePreview').textContent = `${percent.toFixed(1)}٪`;
  }
}

/* =========================================
   ثبت مشکلات
   ========================================= */

function addIssue() {
  issueCounter++;

  const id = issueCounter;
  const container = $('issuesContainer');

  if (!container) return;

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
  const date = $('evaluationDate')?.value || todayISO();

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

    if ($('generalComment')) {
      $('generalComment').value = evaluation.comments || '';
    }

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
      $('todayStatus').textContent =
        'برای امروز هنوز ارزیابی ثبت نشده است.';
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
    if (!container) return;

    if (!items.length) {
      container.innerHTML =
        '<div class="empty-state">هنوز سابقه‌ای ثبت نشده است.</div>';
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

  $('loginForm')?.addEventListener('submit', handleLogin);
  $('logoutBtn')?.addEventListener('click', logout);

  $('unitForm')?.addEventListener('submit', handleUnitSubmit);

  $('unitSearch')?.addEventListener('input', () => {
    renderUnits();
  });

  $('userForm')?.addEventListener('submit', handleUserSubmit);

  $('evaluationForm')?.addEventListener('submit', handleEvaluationSubmit);

  $('addIssueBtn')?.addEventListener('click', addIssue);

  $('exportBtn')?.addEventListener('click', exportReport);

  $('filterEvaluationsBtn')?.addEventListener('click', filterEvaluations);

  $('resetEvaluationsBtn')?.addEventListener('click', () => {
    if ($('evaluationFilterDate')) {
      $('evaluationFilterDate').value = '';
    }

    renderEvaluations(evaluationsCache);
  });

  $('goToEvaluationBtn')?.addEventListener('click', () => {
    showSection('evaluationFormSection');
  });

  $('importUnitsBtn')?.addEventListener('click', importUnitsFromFile);
  $('importUnitsButton')?.addEventListener('click', importUnitsFromFile);

  const unitsFileInput = $('unitsFile') || $('unitImportFile');

  unitsFileInput?.addEventListener('change', () => {
    const statusBox = $('unitsImportStatus') || $('unitImportStatus');

    if (statusBox) {
      statusBox.textContent = unitsFileInput.files?.[0]?.name || '';
    }
  });

  document.querySelectorAll('.nav-btn').forEach(button => {
    button.addEventListener('click', () => {
      showSection(button.dataset.section);
    });
  });

  $('evaluationDate')?.addEventListener('change', () => {
    criteria.forEach(item => {
      document.querySelectorAll(`input[name="${item.key}"]`)
        .forEach(input => input.checked = false);
    });

    if ($('generalComment')) {
      $('generalComment').value = '';
    }

    if ($('issuesContainer')) {
      $('issuesContainer').innerHTML = '';
    }

    updateScorePreview();
    loadCurrentEvaluation();
  });

  checkExistingLogin();
});
