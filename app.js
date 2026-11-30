
'use strict';

/* =========================================
   SEPID MAKIAN - TRANSPORT APP
   ========================================= */

// آدرس سرور پس از انتشار Cloudflare Worker
const API_URL = 'https://YOUR-WORKER.workers.dev';

const $ = id => document.getElementById(id);

let currentUser = null;
let token = sessionStorage.getItem('sepid_token') || '';
let unitsCache = [];
let reportsCache = [];
let selectedRatings = {
    driving: 0,
    cooperation: 0,
    punctuality: 0,
    duties: 0,
    quarantine: 0,
    discipline: 0
};

const criteria = [
    { key: 'driving', title: 'نحوه رانندگی و رفتار رانندگان در واحد' },
    { key: 'cooperation', title: 'همکاری با واحد' },
    { key: 'punctuality', title: 'حضور به‌موقع' },
    { key: 'duties', title: 'انجام وظایف' },
    { key: 'quarantine', title: 'رعایت قرنطینه' },
    { key: 'discipline', title: 'انضباط کاری' }
];

const titles = {
    dashboard: ['داشبورد', 'مدیریت ارزیابی عملکرد ترابری'],
    reports: ['گزارش ارزیابی‌ها', 'بررسی عملکرد واحدها'],
    users: ['مدیریت کارشناسان', 'مدیریت حساب‌های کاربری'],
    units: ['مدیریت واحدها', 'تعریف واحدهای مقصد'],
    evaluation: ['ثبت ارزیابی روزانه', 'ارزیابی عملکرد ترابری'],
    history: ['سوابق ارزیابی', 'سوابق واحد شما']
};

function showToast(message, error = false) {
    const box = $('toast');
    box.textContent = message;
    box.className = 'toast show' + (error ? ' error' : '');

    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => {
        box.className = 'toast';
    }, 3500);
}

async function api(path, options = {}) {
    const headers = {
        ...(options.headers || {})
    };

    if (token) {
        headers.Authorization = 'Bearer ' + token;
    }

    if (options.body && !(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }

    let result;

    try {
        result = await fetch(API_URL + path, {
            ...options,
            headers
        });
    } catch {
        throw new Error('ارتباط با سرور برقرار نشد. اینترنت را بررسی کنید.');
    }

    const contentType = result.headers.get('content-type') || '';

    if (!result.ok) {
        let data = {};

        if (contentType.includes('application/json')) {
            data = await result.json();
        }

        if (result.status === 401) {
            logout(false);
        }

        throw new Error(data.error || 'خطا در ارتباط با سرور');
    }

    if (contentType.includes('text/csv')) {
        return result.blob();
    }

    return result.json();
}

function dateISO() {
    const d = new Date();
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 10);
}

function displayDate(date) {
    if (!date) return '-';

    const parts = date.split('-').map(Number);
    if (parts.length !== 3 || !parts.every(Number.isFinite)) return date;

    return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date(parts[0], parts[1] - 1, parts[2]));
}

function numberFa(value) {
    return Number(value || 0).toLocaleString('fa-IR');
}

function safe(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[char]);
}

function emptyRow(cols, text = 'اطلاعاتی برای نمایش وجود ندارد.') {
    return `<tr><td colspan="${cols}" class="empty-row">${safe(text)}</td></tr>`;
}

function scoreColor(score) {
    if (score >= 80) return 'good';
    if (score >= 60) return 'medium';
    return 'bad';
}

function scoreBadge(score) {
    return `<span class="score-pill ${scoreColor(Number(score))}">
        ${numberFa(score)}٪
    </span>`;
}

/* =========================================
   LOGIN
   ========================================= */

$('loginForm').addEventListener('submit', async event => {
    event.preventDefault();

    const button = event.submitter;
    if (button) button.disabled = true;

    try {
        const data = await api('/api/login', {
            method: 'POST',
            body: JSON.stringify({
                username: $('username').value.trim(),
                password: $('password').value
            })
        });

        token = data.token;
        currentUser = data.user;

        sessionStorage.setItem('sepid_token', token);
        $('password').value = '';

        await openApplication();

    } catch (error) {
        showToast(error.message, true);
    } finally {
        if (button) button.disabled = false;
    }
});

async function restoreSession() {
    if (!token) return;

    try {
        const data = await api('/api/me');
        currentUser = data.user;
        await openApplication();
    } catch {
        token = '';
        sessionStorage.removeItem('sepid_token');
    }
}

async function openApplication() {
    $('loginPage').classList.add('hidden');
    $('appPage').classList.remove('hidden');

    $('sidebarName').textContent = currentUser.full_name;
    $('sidebarRole').textContent =
        currentUser.role === 'admin'
            ? 'مدیر ترابری'
            : 'کارشناس واحد';

    $('userAvatar').textContent =
        currentUser.full_name.charAt(0);

    $('todayText').textContent =
        new Intl.DateTimeFormat('fa-IR', {
            dateStyle: 'full'
        }).format(new Date());

    if (currentUser.role === 'admin') {
        $('adminNav').classList.remove('hidden');
        $('expertNav').classList.add('hidden');

        await loadUnits();
        navigate('dashboard');

    } else {
        $('expertNav').classList.remove('hidden');
        $('adminNav').classList.add('hidden');

        $('expertUnitName').textContent =
            currentUser.unit_name || 'واحد شما';

        createRatings();
        $('evalDate').value = dateISO();

        navigate('evaluation');
        await loadEvaluation();
    }
}

function logout(showMessage = true) {
    const oldToken = token;

    token = '';
    currentUser = null;

    sessionStorage.removeItem('sepid_token');

    if (oldToken) {
        fetch(API_URL + '/api/logout', {
            method: 'POST',
            headers: {
                Authorization: 'Bearer ' + oldToken
            }
        }).catch(() => {});
    }

    $('appPage').classList.add('hidden');
    $('loginPage').classList.remove('hidden');

    $('username').value = '';
    $('password').value = '';

    if (showMessage) showToast('از حساب کاربری خارج شدید.');
}

$('logoutBtn').addEventListener('click', () => logout());

/* =========================================
   NAVIGATION
   ========================================= */

function navigate(page) {
    if (!titles[page]) return;

    if (currentUser.role === 'expert' &&
        !['evaluation', 'history'].includes(page)) return;

    if (currentUser.role === 'admin' &&
        !['dashboard', 'reports', 'users', 'units'].includes(page)) return;

    document.querySelectorAll('.page-section').forEach(section => {
        section.classList.add('hidden');
    });

    document.querySelectorAll('.nav-item').forEach(button => {
        button.classList.toggle(
            'active',
            button.dataset.page === page
        );
    });

    $('page-' + page).classList.remove('hidden');
    $('pageTitle').textContent = titles[page][0];
    $('pageSubtitle').textContent = titles[page][1];

    if (page === 'dashboard') loadDashboard();
    if (page === 'reports') loadReports();
    if (page === 'users') loadUsers();
    if (page === 'units') loadUnits();
    if (page === 'history') loadHistory();
    if (page === 'evaluation') loadEvaluation();
}

document.querySelectorAll('.nav-item').forEach(button => {
    button.addEventListener('click', () => {
        navigate(button.dataset.page);
    });
});

document.querySelectorAll('[data-goto]').forEach(button => {
    button.addEventListener('click', () => {
        navigate(button.dataset.goto);
    });
});

/* =========================================
   UNITS
   ========================================= */

async function loadUnits() {
    try {
        const data = await api('/api/admin/units');
        unitsCache = data.units || [];

        $('statUnits').textContent = numberFa(
            unitsCache.filter(u => u.active).length
        );

        const options = unitsCache
            .filter(u => u.active)
            .map(u => `<option value="${u.id}">${safe(u.name)}</option>`)
            .join('');

        $('newUserUnit').innerHTML =
            '<option value="">انتخاب واحد</option>' + options;

        $('filterUnit').innerHTML =
            '<option value="">همه واحدها</option>' + options;

        $('unitsList').innerHTML = unitsCache.length
            ? unitsCache.map(unit => `
                <div class="unit-item">
                    <strong>${safe(unit.name)}</strong>
                    <span>${unit.active ? 'فعال' : 'غیرفعال'}</span>
                </div>
            `).join('')
            : '<p class="muted">هنوز واحدی ثبت نشده است.</p>';

    } catch (error) {
        showToast(error.message, true);
    }
}

$('unitForm').addEventListener('submit', async event => {
    event.preventDefault();

    const name = $('newUnitName').value.trim();
    if (!name) return;

    try {
        await api('/api/admin/units', {
            method: 'POST',
            body: JSON.stringify({ name })
        });

        $('newUnitName').value = '';
        showToast('واحد جدید اضافه شد.');

        await loadUnits();

    } catch (error) {
        showToast(error.message, true);
    }
});

/* =========================================
   ADMIN DASHBOARD
   ========================================= */

async function loadDashboard() {
    try {
        const today = dateISO();

        const [reports, pending] = await Promise.all([
            api(`/api/admin/evaluations?from=${today}&to=${today}`),
            api(`/api/admin/pending?date=${today}`)
        ]);

        reportsCache = reports.evaluations || [];

        $('statEvaluations').textContent =
            numberFa(reportsCache.length);

        $('statPending').textContent =
            numberFa((pending.pending || []).length);

        const average = reportsCache.length
            ? reportsCache.reduce((sum, item) =>
                sum + Number(item.score_percent), 0
              ) / reportsCache.length
            : 0;

        $('statAverage').textContent =
            numberFa(average.toFixed(1));

        $('pendingList').innerHTML =
            pending.pending.length
                ? pending.pending.map(unit =>
                    `<span class="pending-item">${safe(unit.name)} - ثبت نشده</span>`
                  ).join('')
                : '<span class="pending-item completed-item">تمام واحدها ارزیابی را ثبت کرده‌اند.</span>';

        renderDashboardTable(reportsCache);

    } catch (error) {
        showToast(error.message, true);
    }
}

function renderDashboardTable(items) {
    $('dashboardTable').innerHTML = items.length
        ? items.slice(0, 10).map(item => `
            <tr>
                <td>${displayDate(item.eval_date)}</td>
                <td>${safe(item.unit_name)}</td>
                <td>${numberFa(item.vehicle_count)}</td>
                <td>${numberFa(item.average_score)}</td>
                <td>${scoreBadge(item.score_percent)}</td>
                <td>${safe(item.overall_status || '-')}</td>
            </tr>
        `).join('')
        : emptyRow(6);
}

$('refreshDashboard').addEventListener('click', loadDashboard);

/* =========================================
   REPORTS
   ========================================= */

async function loadReports() {
    $('filterTo').value ||= dateISO();
    $('filterFrom').value ||= dateISO().slice(0, 4) + '-01-01';

    await searchReports();
}

async function searchReports() {
    try {
        const from = $('filterFrom').value;
        const to = $('filterTo').value;
        const unit = $('filterUnit').value;

        if (from && to && from > to) {
            showToast('تاریخ شروع نباید بعد از تاریخ پایان باشد.', true);
            return;
        }

        let query = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

        if (unit) query += `&unit_id=${encodeURIComponent(unit)}`;

        const data = await api('/api/admin/evaluations' + query);

        reportsCache = data.evaluations || [];
        renderReports();

    } catch (error) {
        showToast(error.message, true);
    }
}

function renderReports() {
    $('reportsTable').innerHTML = reportsCache.length
        ? reportsCache.map(item => `
            <tr>
                <td>${displayDate(item.eval_date)}</td>
                <td>${safe(item.unit_name)}</td>
                <td>${numberFa(item.vehicle_count)}</td>
                <td>${item.driving}</td>
                <td>${item.cooperation}</td>
                <td>${item.punctuality}</td>
                <td>${item.duties}</td>
                <td>${item.quarantine}</td>
                <td>${item.discipline}</td>
                <td>${numberFa(item.average_score)}</td>
                <td>${scoreBadge(item.score_percent)}</td>
                <td>${item.has_problem ? 'دارد' : 'ندارد'}</td>
                <td>
                    <button class="btn outline detail-btn"
                        data-id="${item.id}">جزئیات</button>
                </td>
            </tr>
        `).join('')
        : emptyRow(13);

    document.querySelectorAll('.detail-btn').forEach(button => {
        button.addEventListener('click', () => {
            showDetails(Number(button.dataset.id));
        });
    });
}

$('filterBtn').addEventListener('click', searchReports);

function showDetails(id) {
    const item = reportsCache.find(row => row.id === id);
    if (!item) return;

    $('modalContent').innerHTML = `
        <div class="detail-grid">
            <p><b>واحد:</b> ${safe(item.unit_name)}</p>
            <p><b>تاریخ:</b> ${displayDate(item.eval_date)}</p>
            <p><b>تعداد خودرو:</b> ${numberFa(item.vehicle_count)}</p>
            <p><b>کارشناس:</b> ${safe(item.expert_name)}</p>
            <p><b>میانگین:</b> ${numberFa(item.average_score)} از ۵</p>
            <p><b>امتیاز:</b> ${numberFa(item.score_percent)} از ۱۰۰</p>
        </div>
        <hr>
        ${criteria.map(c => `
            <p><b>${c.title}:</b> ${item[c.key]} از ۵</p>
        `).join('')}
        <hr>
        <p><b>وضعیت کلی:</b> ${safe(item.overall_status || '-')}</p>
        <p><b>توضیحات کلی:</b> ${safe(item.general_comment || '-')}</p>
        <hr>
        <h4>موارد و مشکلات</h4>
        <p><b>راننده:</b> ${safe(item.problem_driver || '-')}</p>
        <p><b>خودرو:</b> ${safe(item.problem_vehicle || '-')}</p>
        <p><b>شرح مشکل:</b> ${safe(item.problem_description || 'موردی ثبت نشده است.')}</p>
    `;

    $('editModal').classList.remove('hidden');
}

$('closeModal').addEventListener('click', () => {
    $('editModal').classList.add('hidden');
});

$('editModal').addEventListener('click', event => {
    if (event.target === $('editModal')) {
        $('editModal').classList.add('hidden');
    }
});

/* =========================================
   EXPORT
   ========================================= */

$('exportBtn').addEventListener('click', async () => {
    try {
        const from = $('filterFrom').value || '2000-01-01';
        const to = $('filterTo').value || '2100-12-31';

        const blob = await api(
            `/api/admin/export?from=${from}&to=${to}`
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download = `گزارش-ترابری-${from}-${to}.csv`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        URL.revokeObjectURL(url);

        showToast('فایل گزارش دریافت شد.');

    } catch (error) {
        showToast(error.message, true);
    }
});

/* =========================================
   USERS
   ========================================= */

async function loadUsers() {
    try {
        const data = await api('/api/admin/users');

        $('usersTable').innerHTML = data.users.length
            ? data.users.map(user => `
                <tr>
                    <td>${safe(user.full_name)}</td>
                    <td>${safe(user.username)}</td>
                    <td>${safe(user.unit_name || '-')}</td>
                    <td>${user.active ? 'فعال' : 'غیرفعال'}</td>
                    <td>
                        <button class="btn ${user.active ? 'danger' : 'success'}"
                            data-user-toggle="${user.id}"
                            data-active="${user.active}">
                            ${user.active ? 'غیرفعال کردن' : 'فعال کردن'}
                        </button>
                        <button class="btn outline"
                            data-user-password="${user.id}">
                            تغییر رمز
                        </button>
                    </td>
                </tr>
            `).join('')
            : emptyRow(5);

        document.querySelectorAll('[data-user-toggle]').forEach(button => {
            button.addEventListener('click', async () => {
                const id = Number(button.dataset.userToggle);
                const active = button.dataset.active !== '1';

                try {
                    await api(`/api/admin/users/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ active })
                    });

                    showToast('وضعیت حساب تغییر کرد.');
                    loadUsers();

                } catch (error) {
                    showToast(error.message, true);
                }
            });
        });

        document.querySelectorAll('[data-user-password]').forEach(button => {
            button.addEventListener('click', async () => {
                const id = Number(button.dataset.userPassword);
                const password = prompt('رمز جدید (حداقل ۱۰ کاراکتر):');

                if (password === null) return;

                if (password.length < 10) {
                    showToast('رمز باید حداقل ۱۰ کاراکتر باشد.', true);
                    return;
                }

                try {
                    await api(`/api/admin/users/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ password })
                    });

                    showToast('رمز عبور تغییر کرد.');

                } catch (error) {
                    showToast(error.message, true);
                }
            });
        });

    } catch (error) {
        showToast(error.message, true);
    }
}

$('userForm').addEventListener('submit', async event => {
    event.preventDefault();

    try {
        await api('/api/admin/users', {
            method: 'POST',
            body: JSON.stringify({
                full_name: $('newFullName').value.trim(),
                username: $('newUsername').value.trim(),
                password: $('newPassword').value,
                unit_id: Number($('newUserUnit').value)
            })
        });

        $('userForm').reset();

        showToast('حساب کارشناس ایجاد شد.');
        await loadUsers();

    } catch (error) {
        showToast(error.message, true);
    }
});

/* =========================================
   EXPERT RATING FORM
   ========================================= */

function createRatings() {
    $('ratingsContainer').innerHTML = criteria.map(c => `
        <div class="rating-row">
            <div class="rating-name">${c.title}</div>
            <div class="rating-buttons">
                ${[1, 2, 3, 4, 5].map(n => `
                    <button type="button"
                        class="rating-btn"
                        data-rating="${c.key}"
                        data-value="${n}">${n}</button>
                `).join('')}
            </div>
        </div>
    `).join('');

    document.querySelectorAll('.rating-btn').forEach(button => {
        button.addEventListener('click', () => {
            const key = button.dataset.rating;
            const value = Number(button.dataset.value);

            selectedRatings[key] = value;

            document.querySelectorAll(
                `[data-rating="${key}"]`
            ).forEach(item => {
                item.classList.toggle(
                    'selected',
                    Number(item.dataset.value) === value
                );
            });

            calculateScore();
        });
    });
}

function calculateScore() {
    const values = Object.values(selectedRatings);
    const total = values.reduce((sum, n) => sum + n, 0);
    const average = values.every(n => n > 0) ? total / 6 : 0;

    $('averageScore').textContent =
        average ? average.toFixed(2) + ' از ۵' : '۰ از ۵';

    $('totalScore').textContent =
        average ? ((total / 30) * 100).toFixed(1) + ' از ۱۰۰' : '۰ از ۱۰۰';
}

function setRatings(data) {
    criteria.forEach(c => {
        const value = Number(data?.[c.key] || 0);
        selectedRatings[c.key] = value;

        document.querySelectorAll(
            `[data-rating="${c.key}"]`
        ).forEach(button => {
            button.classList.toggle(
                'selected',
                Number(button.dataset.value) === value
            );
        });
    });

    calculateScore();
}

$('evalDate').addEventListener('change', loadEvaluation);

async function loadEvaluation() {
    if (!currentUser || currentUser.role !== 'expert') return;

    const date = $('evalDate').value || dateISO();

    try {
        const data = await api(
            `/api/my/evaluation?date=${encodeURIComponent(date)}`
        );

        const item = data.evaluation;

        $('evaluationForm').reset();

        $('evalDate').value = date;
        $('vehicleCount').value = item?.vehicle_count ?? 0;

        setRatings(item || {});

        $('generalComment').value = item?.general_comment || '';
        $('hasProblem').checked = Boolean(item?.has_problem);

        $('problemDriver').value = item?.problem_driver || '';
        $('problemVehicle').value = item?.problem_vehicle || '';
        $('problemDescription').value = item?.problem_description || '';

        $('problemFields').classList.toggle(
            'hidden',
            !item?.has_problem
        );

        const statusRadio = document.querySelector(
            `input[name="overallStatus"][value="${item?.overall_status || ''}"]`
        );

        if (statusRadio) statusRadio.checked = true;

        $('evaluationState').textContent =
            item ? 'ثبت شده - قابل اصلاح' : 'جدید';

    } catch (error) {
        showToast(error.message, true);
    }
}

$('hasProblem').addEventListener('change', event => {
    $('problemFields').classList.toggle(
        'hidden',
        !event.target.checked
    );
});

$('evaluationForm').addEventListener('submit', async event => {
    event.preventDefault();

    if (Object.values(selectedRatings).some(n => n < 1 || n > 5)) {
        showToast('لطفاً به تمام شش معیار امتیاز دهید.', true);
        return;
    }

    if ($('hasProblem').checked &&
        !$('problemDescription').value.trim()) {
        showToast('شرح مشکل را وارد کنید.', true);
        return;
    }

    const status = document.querySelector(
        'input[name="overallStatus"]:checked'
    );

    const payload = {
        eval_date: $('evalDate').value,
        vehicle_count: Number($('vehicleCount').value),

        ...selectedRatings,

        overall_status: status?.value || '',
        general_comment: $('generalComment').value.trim(),

        has_problem: $('hasProblem').checked,
        problem_driver: $('problemDriver').value.trim(),
        problem_vehicle: $('problemVehicle').value.trim(),
        problem_description: $('problemDescription').value.trim()
    };

    const button = event.submitter;
    button.disabled = true;
    button.textContent = 'در حال ثبت اطلاعات...';

    try {
        const result = await api('/api/evaluations', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        showToast(result.message);

        $('evaluationState').textContent = 'ثبت شده';

    } catch (error) {
        showToast(error.message, true);
    } finally {
        button.disabled = false;
        button.textContent = 'ثبت نهایی ارزیابی روزانه';
    }
});

/* =========================================
   EXPERT HISTORY
   ========================================= */

async function loadHistory() {
    try {
        const data = await api('/api/my/history');

        const items = data.evaluations || [];

        $('historyTable').innerHTML = items.length
            ? items.map(item => `
                <tr>
                    <td>${displayDate(item.eval_date)}</td>
                    <td>${numberFa(item.vehicle_count)}</td>
                    <td>${numberFa(item.average_score)}</td>
                    <td>${scoreBadge(item.score_percent)}</td>
                    <td>${safe(item.overall_status || '-')}</td>
                    <td>${item.has_problem ? 'دارد' : 'ندارد'}</td>
                </tr>
            `).join('')
            : emptyRow(6);

    } catch (error) {
        showToast(error.message, true);
    }
}

/* =========================================
   STARTUP
   ========================================= */

async function startApp() {
    $('todayText').textContent =
        new Intl.DateTimeFormat('fa-IR', {
            dateStyle: 'full'
        }).format(new Date());

    await restoreSession();
}

startApp();
