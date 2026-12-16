/* Yao Finance UI. Demo and Supabase modes share this rendering/business logic. */
(function () {
  'use strict';
  const L = window.YaoLogic;
  const esc = L.escapeHtml;
  const app = document.getElementById('app');

  let store = null;
  let view = (location.hash || '#dashboard').replace('#', '') || 'dashboard';
  let chartRange = 12;
  let selectedMonth = L.monthKey(new Date());
  let selectedDate = L.dateKey(new Date());
  let detailMode = 'calendar';
  let searchText = '';
  let editingTxId = null;
  let editingRuleId = null;
  let selectedAccountId = null;
  let importPreview = null;
  let importing = false;
  let tokenPlaintext = '';
  let toastTimer = null;
  let authMode = 'signin';
  let quick = {
    type: 'expense', amount: '', categoryId: null, accountId: null, toAccountId: null,
    merchant: '', note: '', date: L.dateKey(new Date()), excludeFromStats: false
  };

  const VIEWS = [
    ['dashboard', '總覽'], ['quick', '快速記帳'], ['detail', '明細'],
    ['income', '收入'], ['payments', '繳費'], ['accounts', '帳戶'], ['settings', '設定']
  ];

  function state() { return store.state; }
  function settings() { return state().settings; }
  function activeAccounts() { return state().accounts.filter((a) => !a.archived); }
  function activeCategories(kind) {
    return state().categories.filter((c) => !c.archived && (!kind || c.kind === kind))
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  }
  function categoryById(id) { return state().categories.find((c) => c.id === id); }
  function accountById(id) { return state().accounts.find((a) => a.id === id); }
  function categoryName(id) { const c = categoryById(id); return c ? c.name : '未分類'; }
  function accountName(id) { const a = accountById(id); return a ? a.name : '未指定帳戶'; }
  function fmt(amount) { return L.money(amount, settings().currency || 'TWD'); }
  function signed(amount) { return L.signedMoney(amount, settings().currency || 'TWD'); }
  function signedFmt(amount) { return (Number(amount) < 0 ? '−' : '') + fmt(amount); }
  function txSignedAmount(tx) {
    if (tx.type === 'income') return Number(tx.amount) || 0;
    if (tx.type === 'expense') return -(Number(tx.amount) || 0);
    return 0;
  }
  function toast(message) {
    document.querySelectorAll('.toast').forEach((el) => el.remove());
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    document.body.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2600);
  }
  function defaultAccount() {
    const accounts = activeAccounts();
    return accounts.find((a) => a.name === '現金') || accounts.find((a) => a.type === 'cash') || accounts[0];
  }
  function ensureQuickDefaults() {
    const cats = activeCategories(quick.type === 'transfer' ? 'expense' : quick.type);
    if (!cats.some((c) => c.id === quick.categoryId)) quick.categoryId = cats[0] ? cats[0].id : null;
    const accounts = activeAccounts();
    if (!accounts.some((a) => a.id === quick.accountId)) {
      const preferred = defaultAccount();
      quick.accountId = preferred ? preferred.id : null;
    }
    if (!accounts.some((a) => a.id === quick.toAccountId) || quick.toAccountId === quick.accountId) {
      const other = accounts.find((a) => a.id !== quick.accountId);
      quick.toAccountId = other ? other.id : null;
    }
  }
  function navIcon(name) {
    const paths = {
      dashboard: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z',
      detail: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
      income: 'M4 20V10m6 10V4m6 16v-8m4 8H2',
      payments: 'M5 5h14v16H5zM5 10h14M8 3v4m8-4v4',
      accounts: 'M3 7a2 2 0 0 1 2-2h14v3M3 7v11a2 2 0 0 0 2 2h16v-9H6a3 3 0 0 1-3-4z'
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name] || paths.dashboard}"/></svg>`;
  }
  function shell(content) {
    const isDemo = store.mode === 'demo';
    const pendingCount = state().transactions.filter((t) => t.status === 'pending').length;
    return `
      <header class="topbar">
        <div class="logo"><span class="logo-mark">NT</span><span>Yao Finance<small>PERSONAL FINANCE · v14</small></span></div>
        <nav class="nav" aria-label="主要導覽">
          ${VIEWS.map(([id, label]) => `<button data-view="${id}" class="${view === id ? 'active' : ''}">${label}${id === 'dashboard' && pendingCount ? ` · ${pendingCount}` : ''}</button>`).join('')}
        </nav>
        <div class="top-actions">
          <button class="mobile-settings-btn" data-view="settings" aria-label="設定">⚙ 設定</button>
          <span class="mode-badge ${isDemo ? '' : 'live'}"><i></i>${isDemo ? '示範／本機模式' : store.syncing ? '同步中…' : '雲端同步'}</span>
          <span class="user-badge">${esc(store.user ? store.user.email : '')}</span>
        </div>
      </header>
      ${isDemo ? '<div class="notice info" style="margin-bottom:14px">目前是<strong>示範／本機模式</strong>：資料只存在這台裝置的瀏覽器，可完整測試。填入 Supabase 設定並登入後，才會啟用手機＋電腦同步與 Apple Pay 捷徑全自動入帳。</div>' : ''}
      ${content}
      <nav class="mobile-nav" aria-label="手機導覽">
        <button data-view="dashboard" class="${view === 'dashboard' ? 'active' : ''}">${navIcon('dashboard')}今日</button>
        <button data-view="detail" class="${view === 'detail' ? 'active' : ''}">${navIcon('detail')}明細</button>
        <button data-view="quick" class="plus" aria-label="快速記帳">+</button>
        <button data-view="payments" class="${view === 'payments' ? 'active' : ''}">${navIcon('payments')}繳費</button>
        <button data-view="accounts" class="${view === 'accounts' ? 'active' : ''}">${navIcon('accounts')}帳戶</button>
      </nav>
      ${editingTxId ? editTransactionModal() : ''}
      ${editingRuleId ? editRuleModal() : ''}
    `;
  }
  function render() {
    if (!store) return;
    if (store.mode === 'supabase' && !store.user) {
      app.innerHTML = authView();
      return;
    }
    ensureQuickDefaults();
    const views = {
      dashboard: dashboardView, quick: quickView, detail: detailView,
      income: incomeView, payments: paymentsView, accounts: accountsView, settings: settingsView
    };
    if (!views[view]) view = 'dashboard';
    app.innerHTML = shell(views[view]());
  }
  function setView(next) {
    view = next;
    if (location.hash !== `#${next}`) history.replaceState(null, '', `#${next}`);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function authView() {
    return `
      <main class="auth-wrap">
        <section class="glass auth-card">
          <div class="eyebrow">YAO FINANCE</div>
          <h1>${authMode === 'signin' ? '登入你的記帳' : '建立你的帳號'}</h1>
          <p class="sub">手機快速記帳，電腦看儀表板。資料綁你的 Supabase 帳號，RLS 限制只能存取自己的紀錄。</p>
          <form id="auth-form" class="stack" style="margin-top:20px">
            <div class="field"><label for="auth-email">Email</label><input class="input" id="auth-email" type="email" autocomplete="email" required></div>
            <div class="field"><label for="auth-password">密碼</label><input class="input" id="auth-password" type="password" autocomplete="${authMode === 'signin' ? 'current-password' : 'new-password'}" minlength="8" required></div>
            <button class="btn primary" type="submit">${authMode === 'signin' ? '登入' : '註冊'}</button>
          </form>
          <div class="actions">
            <button class="btn ghost" data-auth-mode="${authMode === 'signin' ? 'signup' : 'signin'}">
              ${authMode === 'signin' ? '還沒有帳號？註冊' : '已有帳號？登入'}
            </button>
          </div>
          <p class="hint">若 Supabase 開啟 Email 確認，註冊後需先點確認信再登入。</p>
        </section>
      </main>`;
  }

  function incomeChart() {
    const series = L.monthlySeries(state().transactions, new Date(), chartRange);
    const values = series.map((x) => x.income);
    const max = Math.max(80000, ...values) * 1.08;
    const width = 640, height = 252, left = 42, right = 602, top = 24, bottom = 218;
    const points = values.map((v, i) => [
      left + i * ((right - left) / Math.max(1, values.length - 1)),
      bottom - (v / max) * (bottom - top)
    ]);
    const avg = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    const avgY = bottom - (avg / max) * (bottom - top);
    const grid = [0, max / 2, max].map((v) => {
      const y = bottom - (v / max) * (bottom - top);
      return `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="rgba(255,255,255,.09)"/><text x="${left - 8}" y="${y + 4}" text-anchor="end" fill="rgba(205,235,238,.55)" font-size="10">${v === 0 ? '$0' : '$' + Math.round(v / 1000) + 'K'}</text>`;
    }).join('');
    const labels = series.map((x, i) => `<text x="${points[i][0]}" y="242" text-anchor="middle" fill="rgba(205,235,238,.58)" font-size="10">${esc(x.label)}</text>`).join('');
    const path = L.smoothPath(points);
    return {
      total: values.reduce((a, b) => a + b, 0),
      avg,
      svg: `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="收入曲線圖">
        <defs><linearGradient id="coralFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a5c" stop-opacity=".32"/><stop offset="1" stop-color="#ff8a5c" stop-opacity="0"/></linearGradient></defs>
        ${grid}
        <path d="${path} L ${right} ${bottom + 6} L ${left} ${bottom + 6} Z" fill="url(#coralFill)"/>
        <line x1="${left}" y1="${avgY}" x2="${right}" y2="${avgY}" stroke="rgba(255,255,255,.62)" stroke-dasharray="5 6"/>
        <path d="${path}" fill="none" stroke="#ff8a5c" stroke-width="3" stroke-linecap="round"/>
        <circle cx="${points[points.length - 1][0]}" cy="${points[points.length - 1][1]}" r="5" fill="#07303c" stroke="#ff8a5c" stroke-width="3"/>
        ${labels}
      </svg>`
    };
  }
  function upcomingRules(limit = 6) {
    return state().recurringRules.filter((r) => r.active !== false)
      .slice().sort((a, b) => String(a.nextDue).localeCompare(String(b.nextDue))).slice(0, limit);
  }
  function paymentCard(rule) {
    const days = L.daysUntil(rule.nextDue);
    const dueText = days < 0 ? `逾期 ${Math.abs(days)} 天` : days === 0 ? '今天到期' : `剩 ${days} 天`;
    const isIncome = rule.type === 'income';
    return `<article class="pay-card ${days < 0 ? 'overdue' : ''}">
      <div class="when">${esc(rule.nextDue)} · ${dueText}</div>
      <h3>${esc(rule.title)}</h3>
      <div class="from">${esc(accountName(rule.accountId))}${rule.type === 'transfer' ? ` → ${esc(accountName(rule.toAccountId))}` : ''}${rule.note ? `<br>${esc(rule.note)}` : ''}</div>
      <div class="amt">${isIncome ? '+' : ''}${fmt(rule.amount)}</div>
      <div class="days"><span>提前 ${rule.remindDays ?? 3} 天提醒</span><button class="btn small" data-mark-rule="${rule.id}">${isIncome ? '標記入帳' : '標記已繳'}</button></div>
    </article>`;
  }
  function pendingInbox() {
    const pending = state().transactions.filter((t) => t.status === 'pending')
      .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
    if (!pending.length) return '<div class="empty">目前沒有待確認的 Apple Pay 紀錄。</div>';
    return pending.map((tx) => `
      <article class="glass inbox-card">
        <div class="row-icon">${esc((tx.merchant || '刷').slice(0, 1))}</div>
        <div class="row-main">
          <b>${esc(tx.merchant || tx.note || 'Apple Pay 消費')}</b>
          <span>${new Date(tx.occurredAt).toLocaleString('zh-TW')} · ${esc(accountName(tx.accountId))}<br>自動猜分類：${esc(categoryName(tx.categoryId))}</span>
          <div style="margin-top:9px;display:flex;gap:8px;flex-wrap:wrap">
            <select class="input" style="width:auto;padding:8px 10px;font-size:13px" data-pending-category="${tx.id}" aria-label="確認分類">
              ${activeCategories('expense').map((c) => `<option value="${c.id}" ${c.id === tx.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
            <button class="btn small" data-edit-tx="${tx.id}">編輯</button>
          </div>
        </div>
        <div class="row-amt">−${fmt(tx.amount)}<br><button class="btn small primary" style="margin-top:8px" data-confirm-pending="${tx.id}">確認</button></div>
      </article>`).join('');
  }
  function todayView() {
    const now = new Date();
    const todayKey = L.dateKey(now);
    const currentKey = L.monthKey(now);
    const totals = L.totalsForMonth(state().transactions, currentKey);
    const budget = L.budgetStats(state().transactions, currentKey, settings().monthlyBudget);
    const todayTxs = state().transactions.filter((tx) => L.dateKey(tx.occurredAt) === todayKey);
    const todayExpense = todayTxs
      .filter((tx) => tx.type === 'expense' && L.countsInStats(tx))
      .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
    const todayIncome = todayTxs
      .filter((tx) => tx.type === 'income' && L.countsInStats(tx))
      .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
    const pending = state().transactions.filter((tx) => tx.status === 'pending');
    const nextRule = upcomingRules(1)[0];
    const recent = state().transactions.slice()
      .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)))
      .slice(0, 6);
    const weekday = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];

    return `
      <section class="today-hero glass">
        <div class="eyebrow">${esc(todayKey)} · 星期${weekday}</div>
        <h1>今天</h1>
        <div class="today-balance">
          <span>本月結餘</span>
          <b class="${totals.balance < 0 ? 'neg' : ''}">${signedFmt(totals.balance)}</b>
          <small>收入 ${fmt(totals.income)} · 支出 ${fmt(totals.expense)}</small>
        </div>
        <div class="today-stats">
          <div><span>今日支出</span><b class="neg">−${fmt(todayExpense)}</b></div>
          <div><span>今日收入</span><b class="pos">+${fmt(todayIncome)}</b></div>
          <div><span>預算還剩</span><b class="${budget.remaining < 0 ? 'neg' : ''}">${signedFmt(budget.remaining)}</b><small>平均每天 ${fmt(budget.dailyAllowance)}</small></div>
          <div><span>待確認</span><b>${pending.length} 筆</b><small>${pending.length ? 'Apple Pay 收件匣' : '目前已清空'}</small></div>
        </div>
        <div class="today-actions">
          <button class="btn coral" data-view="quick">＋ 記一筆</button>
          <button class="btn" data-view="detail">行事曆明細</button>
        </div>
      </section>

      ${pending.length ? `
        <section class="section">
          <div class="panel-head"><div><h2 class="section-title">待確認</h2><div class="hint">Apple Pay 已計入支出，確認只是定案分類。</div></div></div>
          ${pendingInbox()}
        </section>` : ''}

      <section class="glass panel section">
        <div class="panel-head"><div><h2>下一筆固定收支</h2><div class="hint">到期前先知道，不用翻總覽。</div></div><button class="btn small" data-view="payments">全部繳費</button></div>
        ${nextRule ? paymentCard(nextRule) : '<div class="empty">尚未設定固定繳費或固定收入。</div>'}
      </section>

      <section class="glass panel section">
        <div class="panel-head"><div><h2>最近紀錄</h2><div class="hint">點編輯可修正分類、帳戶或金額。</div></div><button class="btn small" data-view="detail">看明細</button></div>
        ${recent.map(transactionRow).join('') || '<div class="empty">還沒有紀錄，按上面的「記一筆」開始。</div>'}
      </section>`;
  }
  function dashboardView() {
    if (window.matchMedia('(max-width: 1080px)').matches) return todayView();
    const currentKey = L.monthKey(new Date());
    const totals = L.totalsForMonth(state().transactions, currentKey);
    const budget = L.budgetStats(state().transactions, currentKey, settings().monthlyBudget);
    const chart = incomeChart();
    const mix = L.composition(state().transactions, state().categories, currentKey, 'income');
    const extra = mix.filter((x) => x.name !== '月薪').reduce((sum, x) => sum + x.amount, 0);
    const extraRatio = totals.income ? Math.round(extra / totals.income * 100) : 0;
    const savingsPct = Math.max(0, Math.min(100, Math.round(totals.savingsRate * 100)));
    const gaugeDash = 226 * Math.min(1, savingsPct / 100);
    const dueSoon = upcomingRules(30).filter((r) => r.type !== 'income' && L.daysUntil(r.nextDue) <= 30);
    const dueTotal = dueSoon.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const salaryRule = upcomingRules(20).find((r) => r.type === 'income');
    const colors = ['#67c7dc', '#43b8a6', '#b49a83', '#ff8a5c', '#9a7bff', '#8aa5ad'];

    return `
      <section class="title-row">
        <div><div class="eyebrow">${esc(L.monthLabel(currentKey))}</div><h1>財務<br>總覽</h1></div>
        <div class="kpi-row">
          <div class="kpi"><span class="kpi-icon">結</span><div><b class="${totals.balance < 0 ? 'neg' : ''}">${signedFmt(totals.balance)}<span class="pill">儲蓄率 ${savingsPct}%</span></b><span>本月結餘</span></div></div>
          <div class="kpi"><span class="kpi-icon">繳</span><div><b>${fmt(dueTotal)}</b><span>未來 30 天待繳</span></div></div>
          <div class="kpi"><span class="kpi-icon">入</span><div><b>${fmt(totals.income)}</b><span>本月收入，額外佔 ${extraRatio}%</span></div></div>
          <div class="kpi"><span class="kpi-icon">預</span><div><b class="${budget.remaining < 0 ? 'neg' : ''}">${signedFmt(budget.remaining)}</b><span>預算還剩，平均每天 ${fmt(budget.dailyAllowance)}</span></div></div>
        </div>
      </section>

      <section class="dashboard-grid">
        <div>
          <article class="glass panel">
            <div class="panel-head">
              <div><h2>收入曲線</h2><div class="hint">月薪與額外收入合計，虛線為期間月平均。</div></div>
              <div class="seg"><button data-chart-range="6" class="${chartRange === 6 ? 'active' : ''}">6M</button><button data-chart-range="12" class="${chartRange === 12 ? 'active' : ''}">12M</button></div>
            </div>
            <div class="big-num">${fmt(chart.total)}<small>近 ${chartRange} 個月收入</small></div>
            <div class="legend"><span><i class="line-sw"></i>每月收入</span><span><i class="dash-sw"></i>月平均 ${fmt(chart.avg)}</span></div>
            ${chart.svg}
            <div style="margin-top:12px"><div class="hint">每月支出預算 ${fmt(budget.budget)}，已用 ${Math.round(budget.ratio * 100)}%</div><div class="progress" style="margin-top:8px"><i style="width:${Math.min(100, budget.ratio * 100)}%"></i></div></div>
          </article>

          <div class="bottom-grid">
            <article class="glass panel">
              <div class="panel-head"><h2>儲蓄目標</h2><span class="hint">本月</span></div>
              <div class="gauge">
                <svg viewBox="0 0 180 104" role="img" aria-label="儲蓄率 ${savingsPct}%">
                  <path d="M18 96 A72 72 0 0 1 162 96" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="15" stroke-linecap="round"/>
                  <path d="M18 96 A72 72 0 0 1 162 96" fill="none" stroke="#55d6f2" stroke-width="15" stroke-linecap="round" stroke-dasharray="${gaugeDash} 226"/>
                </svg>
                <div class="gauge-num">${savingsPct}%</div>
                <div class="gauge-sub">收入 ${fmt(totals.income)} · 支出 ${fmt(totals.expense)}</div>
              </div>
            </article>
            <article class="glass panel">
              <div class="panel-head"><h2>收入組成</h2><span class="hint">${esc(L.monthLabel(currentKey))}</span></div>
              <div class="mix-total">${fmt(totals.income)}<small>月薪＋額外收入</small></div>
              ${mix.length ? `
                <div class="mix-bar">${mix.map((item, i) => `<i title="${esc(item.name)}" style="width:${Math.max(2, item.ratio * 100)}%;background:${esc(item.color || colors[i % colors.length])}"></i>`).join('')}</div>
                <div class="mix-labels">${mix.map((item) => `<span style="width:${Math.max(8, item.ratio * 100)}%">${esc(item.name)} ${Math.round(item.ratio * 100)}%</span>`).join('')}</div>
              ` : '<div class="empty">本月還沒有收入紀錄。</div>'}
              <div class="actions"><button class="btn" data-view="income">整理月薪與額外收入</button><button class="btn coral" data-view="quick">記一筆</button></div>
            </article>
          </div>
        </div>

        <aside class="glass panel">
          <div class="panel-head"><div><h2>即將繳費</h2><div class="hint">依到期日排序，固定收入也一起看。</div></div><button class="btn small" data-view="payments">全部</button></div>
          <div class="pay-grid">${upcomingRules(4).map(paymentCard).join('') || '<div class="empty">尚未設定固定繳費。</div>'}</div>
          ${salaryRule ? `<div class="salary-card"><div><span>${esc(salaryRule.nextDue)} · 固定收入</span><b>${esc(salaryRule.title)}</b></div><div class="in">+${fmt(salaryRule.amount)}</div></div>` : ''}
        </aside>
      </section>

      <section class="section">
        <div class="panel-head"><div><h2 class="section-title">Apple Pay 自動記帳收件匣</h2><div class="hint">感應付款先進來並立即計入支出，確認只是定案分類；系統會記住商家規則。</div></div><button class="btn small" data-view="settings">捷徑設定</button></div>
        ${pendingInbox()}
        <div class="flow"><div><b>Apple Pay 感應</b>金額＋商家</div><span>→</span><div><b>iPhone 捷徑</b>錢包交易觸發</div><span>→</span><div><b>記帳收件匣</b>自動分類</div></div>
      </section>`;
  }

  function quickView() {
    ensureQuickDefaults();
    const cats = activeCategories(quick.type === 'transfer' ? 'expense' : quick.type);
    const amountNumber = L.evaluateAmountExpression(quick.amount) || 0;
    const amountExpression = /[+\-×÷*/]/.test(quick.amount) ? quick.amount : '';
    return `
      <section class="title-row">
        <div><div class="eyebrow">QUICK ADD</div><h1>花錢就記<br>三下完成</h1><p class="sub">選分類、輸入金額、儲存。帳戶會記住上次選擇，備註可不填。</p></div>
      </section>
      <section class="quick-layout">
        <article class="glass panel">
          <div class="seg" style="width:100%;display:grid;grid-template-columns:repeat(3,1fr)">
            ${[['expense', '支出'], ['income', '收入'], ['transfer', '轉帳']].map(([type, label]) => `<button data-quick-type="${type}" class="${quick.type === type ? 'active' : ''}">${label}</button>`).join('')}
          </div>
          <div class="section">
            <div class="panel-head"><h2>${quick.type === 'transfer' ? '轉帳用途（可選）' : '分類'}</h2><span class="hint">常用分類在前面</span></div>
            <div class="cat-grid">
              ${cats.map((c) => `<button class="cat-btn ${quick.categoryId === c.id ? 'active' : ''}" data-quick-category="${c.id}"><i>${esc(c.icon || c.name.slice(0, 1))}</i><span>${esc(c.name)}</span></button>`).join('')}
            </div>
          </div>
          <div class="form-grid section">
            <div class="field"><label>日期</label><input class="input" type="date" id="quick-date" value="${esc(quick.date)}"></div>
            <div class="field"><label>商家（可不填）</label><input class="input" id="quick-merchant" value="${esc(quick.merchant)}" placeholder="例如：全聯、星巴克"></div>
            <div class="field"><label>備註（可不填）</label><input class="input" id="quick-note" value="${esc(quick.note)}" placeholder="例如：午餐、接案尾款"></div>
            ${quick.type === 'transfer' ? `<div class="field"><label>轉入帳戶</label><select class="input" id="quick-to-account">${activeAccounts().map((a) => `<option value="${a.id}" ${a.id === quick.toAccountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>` : ''}
          </div>
          ${quick.type === 'income' ? `<label style="display:flex;gap:9px;align-items:center;margin-top:15px;color:var(--mut);font-size:13px"><input type="checkbox" id="quick-exclude" ${quick.excludeFromStats ? 'checked' : ''}> 這是退款／代墊回收，不算收入</label>` : ''}
        </article>

        <article class="glass panel amount-box">
          <span class="hint">${quick.type === 'income' ? '收入' : quick.type === 'transfer' ? '轉帳' : '支出'} · ${esc(categoryName(quick.categoryId))} · ${esc(accountName(quick.accountId))}</span>
          ${amountExpression ? `<div class="amount-expression">${esc(amountExpression)}</div>` : ''}
          <div class="amount-display">NT$ ${amountNumber.toLocaleString('zh-TW')}</div>
          <div class="chips">
            ${activeAccounts().map((a) => `<button class="chip ${quick.accountId === a.id ? 'active' : ''}" data-quick-account="${a.id}">${esc(a.name)}</button>`).join('')}
          </div>
          <div class="keypad">
            ${['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '-', '00', '0', '.', '+', '⌫', '='].map((key) => `<button class="key ${['÷', '×', '-', '+', '='].includes(key) ? 'key-op' : ''} ${['⌫', '='].includes(key) ? 'key-wide' : ''}" data-key="${key}">${key}</button>`).join('')}
          </div>
          <div class="actions" style="display:grid;grid-template-columns:1fr 1fr">
            <button class="btn" data-save-quick="another">儲存，再記一筆</button>
            <button class="btn coral" data-save-quick="done">儲存這一筆</button>
          </div>
          <p class="hint" style="margin-top:13px">現金與實體消費用這裡；Apple Pay 感應付款會自動進收件匣。</p>
        </article>
      </section>`;
  }

  function transactionRow(tx) {
    const title = tx.merchant || tx.note || categoryName(tx.categoryId);
    const metaParts = [
      L.dateKey(tx.occurredAt),
      tx.type === 'transfer' ? `${accountName(tx.accountId)} → ${accountName(tx.toAccountId)}` : categoryName(tx.categoryId),
      accountName(tx.accountId),
      tx.status === 'pending' ? '待確認' : '',
      tx.excludeFromStats ? '不計入收支' : '',
      tx.source === 'apple_pay' ? 'Apple Pay' : tx.source === 'import' ? '匯入' : ''
    ].filter(Boolean);
    const amountText = tx.type === 'transfer' ? fmt(tx.amount) : signed(txSignedAmount(tx));
    return `<div class="row">
      <div class="row-icon">${esc((categoryById(tx.categoryId)?.icon || title || '記').slice(0, 1))}</div>
      <div class="row-main"><b>${esc(title)}</b><span>${esc(metaParts.join(' · '))}${tx.note && tx.merchant ? `<br>${esc(tx.note)}` : ''}</span></div>
      <div class="row-amt ${tx.type === 'income' ? 'pos' : tx.type === 'expense' ? 'neg' : ''}">${amountText}<br><button class="btn small ghost" data-edit-tx="${tx.id}">編輯</button></div>
    </div>`;
  }
  function filteredTransactions() {
    const q = searchText.trim().toLowerCase();
    return state().transactions.slice()
      .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)))
      .filter((tx) => {
        if (!q) return true;
        return [tx.merchant, tx.note, categoryName(tx.categoryId), accountName(tx.accountId), tx.type]
          .join(' ').toLowerCase().includes(q);
      });
  }
  function calendarView() {
    const [year, month] = selectedMonth.split('-').map(Number);
    const first = new Date(year, month - 1, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells = [];
    for (let i = 0; i < startOffset; i++) {
      const d = new Date(year, month - 1, i - startOffset + 1);
      cells.push({ date: L.dateKey(d), outside: true });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push({ date: L.dateKey(new Date(year, month - 1, day)), outside: false });
    }
    while (cells.length % 7) {
      const last = L.toDate(cells[cells.length - 1].date);
      last.setDate(last.getDate() + 1);
      cells.push({ date: L.dateKey(last), outside: true });
    }
    const byDate = new Map();
    for (const tx of state().transactions) {
      const key = L.dateKey(tx.occurredAt);
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(tx);
    }
    return `<div class="calendar">
      ${['日', '一', '二', '三', '四', '五', '六'].map((d) => `<div class="weekday">${d}</div>`).join('')}
      ${cells.map((cell) => {
        const txs = byDate.get(cell.date) || [];
        const income = txs.filter((t) => t.type === 'income' && L.countsInStats(t)).reduce((s, t) => s + Number(t.amount), 0);
        const expense = txs.filter((t) => t.type === 'expense' && L.countsInStats(t)).reduce((s, t) => s + Number(t.amount), 0);
        return `<button class="day ${cell.outside ? 'outside' : ''} ${cell.date === L.dateKey(new Date()) ? 'today' : ''} ${cell.date === selectedDate ? 'selected' : ''}" data-select-date="${cell.date}">
          <b>${Number(cell.date.slice(8))}</b>${txs.some((t) => t.status === 'pending') ? '<span class="dot"></span>' : ''}
          <small>${income ? `<span class="pos">+${Math.round(income).toLocaleString()}</span><br>` : ''}${expense ? `<span class="neg">−${Math.round(expense).toLocaleString()}</span>` : ''}</small>
        </button>`;
      }).join('')}
    </div>`;
  }
  function detailView() {
    const totals = L.totalsForMonth(state().transactions, selectedMonth);
    const dayTxs = filteredTransactions().filter((tx) => L.dateKey(tx.occurredAt) === selectedDate);
    const listTxs = filteredTransactions().filter((tx) => searchText || L.monthKey(tx.occurredAt) === selectedMonth);
    return `
      <section class="title-row">
        <div><div class="eyebrow">TRANSACTIONS</div><h1>明細</h1><p class="sub">保留天天記帳的行事曆習慣，點日期補記；也可切清單搜尋。</p></div>
        <div class="kpi-row">
          <div class="kpi"><span class="kpi-icon">入</span><div><b>${fmt(totals.income)}</b><span>${esc(L.monthLabel(selectedMonth))}收入</span></div></div>
          <div class="kpi"><span class="kpi-icon">出</span><div><b>${fmt(totals.expense)}</b><span>支出</span></div></div>
          <div class="kpi"><span class="kpi-icon">結</span><div><b class="${totals.balance < 0 ? 'neg' : ''}">${signedFmt(totals.balance)}</b><span>結餘</span></div></div>
        </div>
      </section>
      <article class="glass panel">
        <div class="toolbar">
          <button class="btn small" data-month-shift="-1">‹ 上個月</button>
          <strong>${esc(L.monthLabel(selectedMonth))}</strong>
          <button class="btn small" data-month-shift="1">下個月 ›</button>
          <input class="input" id="search-input" value="${esc(searchText)}" placeholder="搜尋商家、備註、分類、帳戶">
          <div class="seg"><button data-detail-mode="calendar" class="${detailMode === 'calendar' ? 'active' : ''}">行事曆</button><button data-detail-mode="list" class="${detailMode === 'list' ? 'active' : ''}">清單</button></div>
          <button class="btn coral" data-quick-for-date="${selectedDate}">記一筆</button>
        </div>
        ${detailMode === 'calendar' ? calendarView() : ''}
      </article>
      <article class="glass panel section">
        <div class="panel-head"><h2>${detailMode === 'calendar' ? `${esc(selectedDate)} 的紀錄` : '紀錄清單'}</h2><span class="hint">${detailMode === 'calendar' ? dayTxs.length : listTxs.length} 筆</span></div>
        ${(detailMode === 'calendar' ? dayTxs : listTxs).map(transactionRow).join('') || '<div class="empty">這裡還沒有紀錄。按「記一筆」補上。</div>'}
      </article>`;
  }

  function incomeView() {
    const currentKey = L.monthKey(new Date());
    const totals = L.totalsForMonth(state().transactions, currentKey);
    const mix = L.composition(state().transactions, state().categories, currentKey, 'income');
    const salary = mix.find((x) => x.name === '月薪');
    const extra = totals.income - (salary ? salary.amount : 0);
    const incomeTxs = state().transactions
      .filter((tx) => tx.type === 'income' && L.monthKey(tx.occurredAt) === currentKey)
      .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
    const s = settings();
    return `
      <section class="title-row">
        <div><div class="eyebrow">INCOME</div><h1>收入整理</h1><p class="sub">月薪是地基，額外收入另外看；退款與代墊回收不灌水。</p></div>
        <div class="kpi-row">
          <div class="kpi"><span class="kpi-icon">薪</span><div><b>${fmt(salary ? salary.amount : 0)}</b><span>本月月薪</span></div></div>
          <div class="kpi"><span class="kpi-icon">額</span><div><b>${fmt(extra)}</b><span>本月額外收入</span></div></div>
          <div class="kpi"><span class="kpi-icon">總</span><div><b>${fmt(totals.income)}</b><span>本月總收入</span></div></div>
        </div>
      </section>
      <section class="grid-2">
        <article class="glass panel">
          <div class="panel-head"><div><h2>月薪設定</h2><div class="hint">應領、扣款、實領分開，之後每月固定入帳會用實領金額。</div></div></div>
          <form id="salary-form" class="form-grid">
            <div class="field"><label>應領金額</label><input class="input" id="salary-gross" name="salaryGross" type="text" inputmode="decimal" value="${s.salaryGross}"></div>
            <div class="field"><label>扣款（勞健保等）</label><input class="input" id="salary-deductions" name="salaryDeductions" type="text" inputmode="decimal" value="${s.salaryDeductions}"></div>
            <div class="field"><label>實領金額</label><input class="input" id="salary-net" name="salaryNet" type="text" inputmode="decimal" value="${s.salaryNet}" placeholder="自動計算"><small class="hint" id="salary-net-hint"></small></div>
            <div class="field"><label>發薪日（每月幾號）</label><input class="input" name="payday" type="number" min="1" max="31" value="${s.payday}"></div>
            <div class="notice info" id="salary-status" style="grid-column:1/-1;display:none"></div>
            <div class="actions" style="grid-column:1/-1">
              <button class="btn primary" type="button" data-save-salary>儲存月薪設定</button>
              <button class="btn coral" type="button" data-record-salary>記入本月薪資</button><button class="btn" type="button" data-sync-salary-rule>同步到固定收入</button>
            </div>
          </form>
          <div class="notice info" style="margin-top:16px">實領建議填實際入帳金額。加班費若隨薪水一起發，建議另外記一筆「加班費」，才看得出額外收入佔比。</div>
        </article>
        <article class="glass panel">
          <div class="panel-head"><h2>本月收入組成</h2><span class="hint">${esc(L.monthLabel(currentKey))}</span></div>
          ${mix.length ? mix.map((item) => `
            <div class="row">
              <div class="row-icon" style="color:${esc(item.color || '#55d6f2')}">${esc(item.name.slice(0, 1))}</div>
              <div class="row-main"><b>${esc(item.name)}</b><span>佔本月收入 ${Math.round(item.ratio * 100)}%</span><div class="progress" style="margin-top:8px"><i style="width:${item.ratio * 100}%;background:${esc(item.color || '#55d6f2')}"></i></div></div>
              <div class="row-amt pos">+${fmt(item.amount)}</div>
            </div>`).join('') : '<div class="empty">本月還沒有收入。</div>'}
          <div class="actions"><button class="btn coral" data-quick-income>記一筆額外收入</button></div>
        </article>
      </section>
      <article class="glass panel section">
        <div class="panel-head"><h2>本月收入明細</h2><span class="hint">含不計入收入的退款／回收標記</span></div>
        ${incomeTxs.map(transactionRow).join('') || '<div class="empty">尚無收入明細。</div>'}
      </article>`;
  }

  function paymentsView() {
    const rules = upcomingRules(100);
    const due30 = rules.filter((r) => r.type !== 'income' && L.daysUntil(r.nextDue) <= 30);
    return `
      <section class="title-row">
        <div><div class="eyebrow">FIXED PAYMENTS</div><h1>固定繳費</h1><p class="sub">房租、電話、訂閱、信用卡到期與發薪日排在同一條時間軸。</p></div>
        <div class="kpi-row">
          <div class="kpi"><span class="kpi-icon">繳</span><div><b>${fmt(due30.reduce((s, r) => s + Number(r.amount), 0))}</b><span>未來 30 天待繳</span></div></div>
          <div class="kpi"><span class="kpi-icon">筆</span><div><b>${rules.length} 筆</b><span>固定收支規則</span></div></div>
        </div>
      </section>
      <article class="glass panel">
        <div class="panel-head"><div><h2>即將到期</h2><div class="hint">按「標記已繳」會建立一筆交易，並把規則推進到下個月。金額不固定時，先編輯規則金額再標記。</div></div></div>
        <div class="pay-grid" style="grid-template-columns:repeat(auto-fit,minmax(230px,1fr))">
          ${rules.map(paymentCard).join('') || '<div class="empty">尚未設定固定繳費。</div>'}
        </div>
      </article>
      <section class="grid-2 section">
        <article class="glass panel">
          <div class="panel-head"><h2>新增固定收支</h2></div>
          <form id="rule-form" class="form-grid">
            <div class="field"><label>名稱</label><input class="input" name="title" required placeholder="例如：房租、電話費、月薪"></div>
            <div class="field"><label>類型</label><select class="input" name="type"><option value="expense">支出</option><option value="income">收入</option><option value="transfer">轉帳／繳卡費</option></select></div>
            <div class="field"><label>金額</label><input class="input" name="amount" type="number" min="0" step="1" required></div>
            <div class="field"><label>每月幾號</label><input class="input" name="dayOfMonth" type="number" min="1" max="31" value="1" required></div>
            <div class="field"><label>分類</label><select class="input" name="categoryId">${activeCategories().map((c) => `<option value="${c.id}">${esc(c.kind === 'income' ? '收入' : '支出')} · ${esc(c.name)}</option>`).join('')}</select></div>
            <div class="field"><label>帳戶</label><select class="input" name="accountId">${activeAccounts().map((a) => `<option value="${a.id}" ${a.id === defaultAccount()?.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>轉入帳戶（轉帳才需要）</label><select class="input" name="toAccountId"><option value="">不適用</option>${activeAccounts().map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>提前提醒天數</label><input class="input" name="remindDays" type="number" min="0" max="30" value="3"></div>
            <div class="field" style="grid-column:1/-1"><label>備註</label><input class="input" name="note" placeholder="例如：金額不固定、自動扣款"></div>
            <div class="actions" style="grid-column:1/-1"><button class="btn primary" type="button" data-direct-save>新增固定收支</button></div>
          </form>
        </article>
        <article class="glass panel">
          <div class="panel-head"><h2>全部規則</h2><span class="hint">可編輯或停用</span></div>
          ${rules.map((rule) => `
            <div class="row">
              <div class="row-icon">${esc(rule.title.slice(0, 1))}</div>
              <div class="row-main"><b>${esc(rule.title)}</b><span>每月 ${rule.dayOfMonth} 日 · 下次 ${esc(rule.nextDue)} · ${esc(accountName(rule.accountId))}</span></div>
              <div class="row-amt">${rule.type === 'income' ? '+' : ''}${fmt(rule.amount)}<br><button class="btn small ghost" data-edit-rule="${rule.id}">編輯</button></div>
            </div>`).join('') || '<div class="empty">尚無規則。</div>'}
        </article>
      </section>`;
  }

  function accountsView() {
    const balances = L.accountBalances(activeAccounts(), state().transactions);
    const selected = balances.find((a) => a.id === selectedAccountId);
    if (selected) {
      const txs = state().transactions
        .filter((tx) => tx.accountId === selected.id || tx.toAccountId === selected.id)
        .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
      return `
        <section class="title-row">
          <div><div class="eyebrow">ACCOUNT DETAIL</div><h1>${esc(selected.name)}</h1>
          <p class="sub">目前餘額 ${selected.balance < 0 ? '−' : ''}${fmt(selected.balance)}，共 ${txs.length} 筆。點每筆右邊「編輯」就能改金額、分類、帳戶或刪除。</p></div>
          <div class="actions"><button class="btn" data-account-back>← 回帳戶</button><button class="btn primary" data-quick-account-jump="${selected.id}">用此帳戶記帳</button></div>
        </section>
        <section class="glass panel section">
          <div class="panel-head"><h2>這個帳戶的每一筆</h2><span class="hint">由新到舊</span></div>
          ${txs.length ? txs.map(transactionRow).join('') : '<div class="empty">這個帳戶目前沒有紀錄。</div>'}
        </section>`;
    }
    const assets = balances.filter((a) => a.balance > 0).reduce((s, a) => s + a.balance, 0);
    const liabilities = balances.filter((a) => a.balance < 0).reduce((s, a) => s + Math.abs(a.balance), 0);
    const typeLabels = { bank: '銀行', cash: '現金', credit_card: '信用卡', ewallet: '電子支付', transit: '交通票證', investment: '投資', other: '其他' };
    return `
      <section class="title-row">
        <div><div class="eyebrow">ACCOUNTS</div><h1>帳戶</h1><p class="sub">知道錢在哪，也知道哪張卡快到期。信用卡繳款是轉帳，不會重複算支出。</p></div>
        <div class="kpi-row">
          <div class="kpi"><span class="kpi-icon">淨</span><div><b>${fmt(assets - liabilities)}</b><span>目前淨資產</span></div></div>
          <div class="kpi"><span class="kpi-icon">資</span><div><b>${fmt(assets)}</b><span>資產</span></div></div>
          <div class="kpi"><span class="kpi-icon">債</span><div><b>${fmt(liabilities)}</b><span>待繳／負債</span></div></div>
        </div>
      </section>
      <section class="account-grid">
        ${balances.map((account) => {
          const due = account.type === 'credit_card' && account.balance < 0 ? Math.abs(account.balance) : 0;
          return `<article class="glass account-card clickable" data-account-detail="${account.id}" title="點我看明細">
            <span>${esc(typeLabels[account.type] || account.type)}</span>
            <b class="${account.balance < 0 ? 'neg' : ''}">${account.balance < 0 ? '−' : ''}${fmt(account.balance)}</b>
            <small>${esc(account.name)}${account.creditLimit ? `<br>信用額度 ${fmt(account.creditLimit)}` : ''}${account.dueDay ? `<br>每月 ${account.dueDay} 日繳款` : ''}${due ? `<br><span class="gold">待繳 ${fmt(due)}</span>` : ''}</small>
            <div class="actions"><button class="btn small primary" data-account-detail-btn="${account.id}">看明細</button><button class="btn small" data-edit-account="${account.id}">編輯</button><button class="btn small" data-quick-account-jump="${account.id}">用此帳戶記帳</button></div>
          </article>`;
        }).join('')}
      </section>
      <section class="grid-2 section">
        <article class="glass panel">
          <div class="panel-head"><h2 id="account-form-title">新增帳戶</h2></div>
          <form id="account-form" class="form-grid">
            <input type="hidden" name="id" id="account-id">
            <div class="field"><label>帳戶名稱</label><input class="input" name="name" id="account-name" required placeholder="例如：台新銀行、現金、信用卡"></div>
            <div class="field"><label>類型</label><select class="input" name="type" id="account-type">
              ${Object.entries(typeLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select></div>
            <div class="field"><label>期初餘額</label><input class="input" name="openingBalance" id="account-opening" type="number" step="1" value="0"></div>
            <div class="field"><label>信用額度（信用卡）</label><input class="input" name="creditLimit" id="account-limit" type="number" min="0" step="1"></div>
            <div class="field"><label>繳款日（每月幾號）</label><input class="input" name="dueDay" id="account-due" type="number" min="1" max="31"></div>
            <div class="actions" style="grid-column:1/-1"><button class="btn primary" type="button" data-direct-save>儲存帳戶</button><button class="btn ghost" type="button" data-reset-account-form>清除</button></div>
          </form>
        </article>
        <article class="glass panel">
          <div class="panel-head"><h2>帳戶邏輯</h2></div>
          <div class="stack" style="font-size:13px;line-height:1.75;color:var(--mut)">
            <div>刷卡消費：記「支出」，帳戶選信用卡，信用卡餘額變負數。</div>
            <div>繳信用卡費：記「轉帳」，銀行 → 信用卡，不重複算支出。</div>
            <div>領現金：記「轉帳」，銀行 → 現金，總資產不變。</div>
            <div>電子支付儲值：記「轉帳」，銀行 → LINE Pay，實際消費時再記支出。</div>
          </div>
          <div class="actions"><button class="btn coral" data-quick-transfer>記一筆轉帳</button></div>
        </article>
      </section>`;
  }

  function settingsView() {
    const s = settings();
    const config = window.YAO_FINANCE_CONFIG || {};
    const endpoint = config.SUPABASE_URL ? `${config.SUPABASE_URL.replace(/\/$/, '')}/functions/v1/apple-pay-ingest` : '（填入 Supabase 設定後顯示）';
    return `
      <section class="title-row">
        <div><div class="eyebrow">SETTINGS</div><h1>設定</h1><p class="sub">分類、帳戶、預算、匯入匯出與 Apple Pay 捷徑都在這裡。</p></div>
      </section>

      <section class="grid-2">
        <article class="glass panel">
          <div class="panel-head"><h2>基本設定</h2></div>
          <form id="settings-form" class="form-grid">
            <div class="field"><label>顯示名稱</label><input class="input" name="displayName" value="${esc(s.displayName || '')}"></div>
            <div class="field"><label>每月支出預算</label><input class="input" name="monthlyBudget" type="number" min="0" step="1" value="${s.monthlyBudget}"></div>
            <div class="actions" style="grid-column:1/-1"><button class="btn primary" type="button" data-direct-save>儲存設定</button></div>
          </form>
          <div class="section">
            <div class="panel-head"><h2>分類管理</h2><span class="hint">封存後不顯示在快速記帳</span></div>
            <form id="category-form" class="form-grid">
              <div class="field"><label>新分類名稱</label><input class="input" name="name" required placeholder="例如：寵物、進修"></div>
              <div class="field"><label>類型</label><select class="input" name="kind"><option value="expense">支出</option><option value="income">收入</option></select></div>
              <div class="field"><label>圖示字</label><input class="input" name="icon" maxlength="2" placeholder="例：寵"></div>
              <div class="field"><label>顏色</label><input class="input" name="color" type="color" value="#55d6f2"></div>
              <div class="actions" style="grid-column:1/-1"><button class="btn" type="button" data-direct-save>新增分類</button></div>
            </form>
            <div style="margin-top:10px">
              ${state().categories.slice().sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)).map((c) => `
                <div class="row">
                  <div class="row-icon" style="color:${esc(c.color || '#55d6f2')}">${esc(c.icon || c.name.slice(0, 1))}</div>
                  <div class="row-main"><b>${esc(c.name)}</b><span>${c.kind === 'income' ? '收入' : '支出'}${c.archived ? ' · 已封存' : ''}</span></div>
                  <button class="btn small ghost" data-toggle-category="${c.id}">${c.archived ? '取消封存' : '封存'}</button>
                </div>`).join('')}
            </div>
          </div>
        </article>

        <div class="stack">
          <article class="glass panel">
            <div class="panel-head"><div><h2>Apple Pay 捷徑</h2><div class="hint">專用 token 只能新增待確認支出，不能讀取你的紀錄。</div></div></div>
            <div class="hint" style="line-height:1.75">
              收件端點：<code>${esc(endpoint)}</code><br>
              iPhone「捷徑」→ 自動化 → 錢包／交易 → 選卡片 → 立即執行 → 取得 URL 內容（POST JSON：amount、merchant、card、occurred_at），標頭加 <code>Authorization: Bearer 你的token</code>。
            </div>
            ${tokenPlaintext ? `<div class="token-box" style="margin-top:13px"><strong>請立刻複製保存，離開後不再顯示：</strong><br><code>${esc(tokenPlaintext)}</code><div class="actions"><button class="btn small" data-copy-token>複製 token</button></div></div>` : ''}
            <form id="token-form" class="actions" style="align-items:end">
              <div class="field" style="flex:1;min-width:190px"><label>Token 名稱</label><input class="input" name="name" value="iPhone Apple Pay"></div>
              <button class="btn primary" type="submit">產生新 token</button>
            </form>
            <div style="margin-top:8px">
              ${state().tokens.map((t) => `
                <div class="row">
                  <div class="row-main"><b>${esc(t.name)}</b><span>${esc(t.tokenPrefix)}… · 建立 ${esc(String(t.createdAt || '').slice(0, 10))}${t.lastUsedAt ? ` · 最後使用 ${esc(String(t.lastUsedAt).slice(0, 16).replace('T', ' '))}` : ''}${t.revokedAt ? ' · 已撤銷' : ''}</span></div>
                  ${t.revokedAt ? '' : `<button class="btn small danger" data-revoke-token="${t.id}">撤銷</button>`}
                </div>`).join('') || '<div class="empty">尚未產生捷徑 token。</div>'}
            </div>
            ${store.mode === 'demo' ? '<div class="notice" style="margin-top:12px">示範模式產生的 token 只供介面測試，不能真的接收 Apple Pay；雲端模式才會寫入 Supabase。</div>' : ''}
          </article>

          <article class="glass panel">
            <div class="panel-head"><div><h2>匯入／匯出</h2><div class="hint">支援中文與英文欄位，包含天天記帳常見的日期、類型、分類、帳戶、金額、備註。</div></div></div>
            <div class="field"><label>選擇 CSV 檔案</label><input class="input" id="csv-file" type="file" accept=".csv,.txt,text/csv,text/plain"></div>
            ${importPreview ? importPreviewView() : '<p class="hint" style="margin-top:12px">匯入前會先預覽並自動跳過重複紀錄，不會直接覆蓋資料。</p>'}
            <div class="actions">
              <button class="btn" data-export-csv>匯出 CSV</button>
              <button class="btn" data-export-json>JSON 備份</button>
              <label class="btn" style="display:inline-flex;align-items:center">還原 JSON<input id="json-file" type="file" accept=".json,application/json" hidden></label>
            </div>
          </article>

          <article class="glass panel">
            <div class="panel-head"><h2>帳號與資料</h2></div>
            <p class="hint">模式：${store.mode === 'demo' ? '示範／本機' : 'Supabase 雲端同步'}<br>帳號：${esc(store.user ? store.user.email : '')}</p>
            <div class="notice" style="margin-top:12px">清空會刪除全部交易、固定收支與商家分類記憶，帳戶期初餘額歸零；保留帳戶、分類、月薪與預算設定。刪除後無法復原，建議先匯出 JSON 備份。</div>
            <div class="actions">
              <button class="btn coral" data-clear-before-month>保留本月，清空以前紀錄</button>
              <button class="btn danger" data-clear-records>清空全部紀錄</button>
              ${store.mode === 'demo' ? '<button class="btn danger" data-reset-demo>重置示範資料</button>' : '<button class="btn" data-sign-out>登出</button>'}
            </div>
          </article>
        </div>
      </section>`;
  }
  function importPreviewView() {
    const preview = importPreview;
    return `<div class="notice info" style="margin-top:13px">
      偵測欄位：${esc(preview.headers.join('、'))}<br>
      可匯入 ${preview.records.length} 筆${preview.errors.length ? `，略過／警告 ${preview.errors.length} 項` : ''}。
      ${preview.errors.length ? `<br>${esc(preview.errors.slice(0, 5).join('；'))}` : ''}
    </div>
    <div class="table-wrap" style="margin-top:12px"><table>
      <thead><tr><th>日期</th><th>類型</th><th>分類</th><th>帳戶</th><th>金額</th><th>商家／備註</th></tr></thead>
      <tbody>${preview.records.slice(0, 12).map((r) => `<tr><td>${esc(L.dateKey(r.occurredAt))}</td><td>${esc(r.type)}</td><td>${esc(r.categoryName)}</td><td>${esc(r.accountName)}</td><td>${fmt(r.amount)}</td><td>${esc(r.merchant || r.note)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div class="actions"><button class="btn primary" data-confirm-import>確認匯入 ${preview.records.length} 筆</button><button class="btn ghost" data-cancel-import>取消</button></div>`;
  }

  function editTransactionModal() {
    const tx = state().transactions.find((t) => t.id === editingTxId);
    if (!tx) return '';
    return `<div class="modal-backdrop" data-close-modal>
      <section class="glass modal" role="dialog" aria-modal="true" aria-label="編輯紀錄">
        <div class="panel-head"><h2>編輯紀錄</h2><button class="icon-btn" data-close-modal-btn aria-label="關閉">×</button></div>
        <form id="edit-tx-form" class="form-grid">
          <input type="hidden" name="id" value="${tx.id}">
          <div class="field"><label>類型</label><select class="input" name="type">
            ${[['expense', '支出'], ['income', '收入'], ['transfer', '轉帳']].map(([v, label]) => `<option value="${v}" ${tx.type === v ? 'selected' : ''}>${label}</option>`).join('')}
          </select></div>
          <div class="field"><label>金額（可直接算式，例如 120+80）</label><input class="input" id="edit-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" value="${tx.amount}" required>
            <div class="calc-row">${['+', '-', '×', '÷', '(', ')', '⌫'].map((key) => `<button type="button" data-calc-key="${key}">${key}</button>`).join('')}</div>
            <div class="amount-result" id="edit-amount-result">= ${fmt(tx.amount)}</div>
          </div>
          <div class="field"><label>分類</label><select class="input" name="categoryId"><option value="">未分類</option>${activeCategories().map((c) => `<option value="${c.id}" ${tx.categoryId === c.id ? 'selected' : ''}>${esc(c.kind === 'income' ? '收入' : '支出')} · ${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>帳戶</label><select class="input" name="accountId">${activeAccounts().map((a) => `<option value="${a.id}" ${tx.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
          <div class="field"><label>轉入帳戶</label><select class="input" name="toAccountId"><option value="">不適用</option>${activeAccounts().map((a) => `<option value="${a.id}" ${tx.toAccountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
          <div class="field"><label>日期</label><input class="input" name="date" type="date" value="${esc(L.dateKey(tx.occurredAt))}" required></div>
          <div class="field"><label>商家</label><input class="input" name="merchant" value="${esc(tx.merchant || '')}"></div>
          <div class="field"><label>狀態</label><select class="input" name="status"><option value="confirmed" ${tx.status === 'confirmed' ? 'selected' : ''}>已確認</option><option value="pending" ${tx.status === 'pending' ? 'selected' : ''}>待確認</option></select></div>
          <div class="field" style="grid-column:1/-1"><label>備註</label><input class="input" name="note" value="${esc(tx.note || '')}"></div>
          <label style="display:flex;gap:9px;align-items:center;color:var(--mut);font-size:13px"><input type="checkbox" name="excludeFromStats" ${tx.excludeFromStats ? 'checked' : ''}> 不計入收支（退款／代墊回收）</label>
          <div class="notice" id="edit-error" style="grid-column:1/-1;display:none"></div>
          <div class="actions" style="grid-column:1/-1">
            <button class="btn primary" type="button" data-save-edit-tx>儲存</button>
            <button class="btn danger" type="button" data-delete-tx="${tx.id}">刪除</button>
            <button class="btn ghost" type="button" data-close-modal-btn>取消</button>
          </div>
        </form>
      </section>
    </div>`;
  }
  function editRuleModal() {
    const rule = state().recurringRules.find((r) => r.id === editingRuleId);
    if (!rule) return '';
    return `<div class="modal-backdrop" data-close-modal>
      <section class="glass modal" role="dialog" aria-modal="true" aria-label="編輯固定收支">
        <div class="panel-head"><h2>編輯固定收支</h2><button class="icon-btn" data-close-modal-btn aria-label="關閉">×</button></div>
        <form id="edit-rule-form" class="form-grid">
          <input type="hidden" name="id" value="${rule.id}">
          <div class="field"><label>名稱</label><input class="input" name="title" value="${esc(rule.title)}" required></div>
          <div class="field"><label>類型</label><select class="input" name="type">${[['expense', '支出'], ['income', '收入'], ['transfer', '轉帳']].map(([v, label]) => `<option value="${v}" ${rule.type === v ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
          <div class="field"><label>金額</label><input class="input" name="amount" type="number" min="0" step="1" value="${rule.amount}" required></div>
          <div class="field"><label>每月幾號</label><input class="input" name="dayOfMonth" type="number" min="1" max="31" value="${rule.dayOfMonth}" required></div>
          <div class="field"><label>下次到期日</label><input class="input" name="nextDue" type="date" value="${esc(rule.nextDue)}" required></div>
          <div class="field"><label>提前提醒天數</label><input class="input" name="remindDays" type="number" min="0" max="30" value="${rule.remindDays ?? 3}"></div>
          <div class="field"><label>分類</label><select class="input" name="categoryId"><option value="">未分類</option>${activeCategories().map((c) => `<option value="${c.id}" ${rule.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field"><label>帳戶</label><select class="input" name="accountId">${activeAccounts().map((a) => `<option value="${a.id}" ${rule.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
          <div class="field"><label>轉入帳戶</label><select class="input" name="toAccountId"><option value="">不適用</option>${activeAccounts().map((a) => `<option value="${a.id}" ${rule.toAccountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
          <div class="field"><label>備註</label><input class="input" name="note" value="${esc(rule.note || '')}"></div>
          <label style="display:flex;gap:9px;align-items:center;color:var(--mut);font-size:13px"><input type="checkbox" name="active" ${rule.active !== false ? 'checked' : ''}> 啟用</label>
          <div class="actions" style="grid-column:1/-1">
            <button class="btn primary" type="button" data-direct-save>儲存</button>
            <button class="btn danger" type="button" data-delete-rule="${rule.id}">刪除規則</button>
            <button class="btn ghost" type="button" data-close-modal-btn>取消</button>
          </div>
        </form>
      </section>
    </div>`;
  }

  async function saveEditedTransaction(button) {
    const form = document.getElementById('edit-tx-form');
    const errorBox = document.getElementById('edit-error');
    const showError = (message) => {
      if (errorBox) { errorBox.textContent = message; errorBox.style.display = 'block'; }
      toast(message);
    };
    if (!form) { showError('找不到編輯表單，請關閉後重新開啟'); return; }
    const data = new FormData(form);
    const tx = state().transactions.find((t) => t.id === data.get('id'));
    if (!tx) { showError('找不到這筆紀錄，請重新整理後再試'); return; }
    const amount = L.evaluateAmountExpression(data.get('amount'));
    if (amount === null || amount < 0) {
      showError('金額算式不正確，請檢查後再儲存');
      document.getElementById('edit-amount')?.focus();
      return;
    }
    if (!data.get('date')) { showError('請選擇日期'); return; }
    const originalText = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '儲存中…'; }
    if (errorBox) errorBox.style.display = 'none';
    const before = { ...tx };
    Object.assign(tx, {
      type: data.get('type'), amount,
      categoryId: data.get('categoryId') || null, accountId: data.get('accountId'),
      toAccountId: data.get('toAccountId') || null,
      occurredAt: new Date(`${data.get('date')}T12:00:00`).toISOString(),
      merchant: String(data.get('merchant') || ''), note: String(data.get('note') || ''),
      status: data.get('status'), excludeFromStats: data.get('excludeFromStats') === 'on',
      updatedAt: new Date().toISOString()
    });
    try {
      await persist('transactions', tx);
      if (tx.merchant && tx.categoryId) await upsertMerchantRule(tx.merchant, tx.categoryId, tx.accountId);
      editingTxId = null;
      toast('紀錄已更新');
      render();
    } catch (error) {
      Object.assign(tx, before);
      showError(`儲存失敗：${error.message || String(error)}`);
      if (button && document.body.contains(button)) {
        button.disabled = false;
        button.textContent = originalText;
      }
    }
  }
  async function saveSalary(button) {
    const form = document.getElementById('salary-form');
    const status = document.getElementById('salary-status');
    const show = (message) => {
      if (status) { status.textContent = message; status.style.display = 'block'; }
      toast(message);
    };
    if (!form) { show('找不到月薪表單，請重新整理'); return; }
    const data = new FormData(form);
    const gross = L.evaluateAmountExpression(data.get('salaryGross')) || 0;
    const deductions = L.evaluateAmountExpression(data.get('salaryDeductions')) || 0;
    let net = L.evaluateAmountExpression(data.get('salaryNet')) || 0;
    if (!net && gross) net = Math.max(0, gross - deductions);
    const originalText = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '儲存中…'; }
    Object.assign(settings(), {
      salaryGross: gross, salaryDeductions: deductions, salaryNet: net,
      payday: Math.min(31, Math.max(1, Number(data.get('payday')) || 5))
    });
    try {
      await store.saveSettings();
      show(`月薪已儲存：實領 ${fmt(net)}，每月 ${settings().payday} 日發薪`);
      render();
      const nextStatus = document.getElementById('salary-status');
      if (nextStatus) {
        nextStatus.textContent = `月薪已儲存：實領 ${fmt(net)}，每月 ${settings().payday} 日發薪`;
        nextStatus.style.display = 'block';
      }
    } catch (error) {
      show(`月薪儲存失敗：${error.message || String(error)}`);
      if (button && document.body.contains(button)) {
        button.disabled = false;
        button.textContent = originalText;
      }
    }
  }
  async function clearBeforeCurrentMonth(button) {
    const now = new Date();
    const cutoff = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const oldCount = state().transactions.filter((tx) => tx.occurredAt < cutoff).length;
    const keepCount = state().transactions.length - oldCount;
    if (!oldCount) { toast('本月以前沒有紀錄需要清空'); return; }
    if (!confirm(`確定刪除本月以前的 ${oldCount} 筆紀錄？本月 ${keepCount} 筆會保留，固定收支與帳戶設定不動。`)) return;
    const typed = prompt('最後確認，請輸入「保留本月」：');
    if (typed !== '保留本月') { toast('已取消'); return; }
    const originalText = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '清空中…'; }
    try {
      await store.clearRecordsBefore(cutoff);
      toast(`已清空以前 ${oldCount} 筆，保留本月 ${keepCount} 筆`);
      setView('accounts');
    } catch (error) {
      toast(`清空失敗：${error.message || String(error)}`);
      if (button && document.body.contains(button)) {
        button.disabled = false;
        button.textContent = originalText;
      }
    }
  }
  async function clearAllRecords(button) {
    const count = state().transactions.length;
    if (!confirm(`確定清空全部 ${count} 筆交易、固定收支與商家記憶？帳戶期初餘額也會歸零。`)) return;
    const typed = prompt('這是最後確認。請輸入「清空」兩個字：');
    if (typed !== '清空') { toast('已取消清空'); return; }
    const originalText = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '清空中…'; }
    try {
      await store.clearRecords();
      importPreview = null;
      editingTxId = null;
      editingRuleId = null;
      toast('已清空全部紀錄，帳戶餘額歸零');
      setView('accounts');
    } catch (error) {
      toast(`清空失敗：${error.message || String(error)}`);
      if (button && document.body.contains(button)) {
        button.disabled = false;
        button.textContent = originalText;
      }
    }
  }
  async function persist(key, entity) {
    await store.put(key, entity);
  }
  async function upsertMerchantRule(merchant, categoryId, accountId) {
    const merchantKey = L.normalizeMerchant(merchant);
    if (!merchantKey || !categoryId) return;
    let rule = state().merchantRules.find((r) => r.merchantKey === merchantKey);
    if (rule) {
      rule.categoryId = categoryId;
      rule.accountId = accountId || rule.accountId;
      rule.merchantLabel = merchant;
    } else {
      rule = { id: window.YaoStore.uid(), merchantKey, merchantLabel: merchant, categoryId, accountId: accountId || null };
      state().merchantRules.push(rule);
    }
    await persist('merchantRules', rule);
  }
  async function recordMonthSalary(button) {
    await saveSalary(null);
    const s = settings();
    const net = Number(s.salaryNet) || 0;
    if (!net) { toast('先填應領金額，實領算出來才能記入'); return; }
    const now = new Date();
    const key = L.monthKey(now);
    const category = state().categories.find((c) => c.name === '月薪');
    const existing = state().transactions.find((tx) => tx.type === 'income' && tx.categoryId === category?.id && L.monthKey(tx.occurredAt) === key);
    if (existing && !confirm(`本月已經有一筆月薪 ${fmt(existing.amount)}，確定再記一筆 ${fmt(net)}？`)) return;
    const bank = defaultAccount();
    const day = Math.min(s.payday || 5, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate());
    const occurredAt = new Date(now.getFullYear(), now.getMonth(), day, 12).toISOString();
    const tx = {
      id: window.YaoStore.uid(), type: 'income', amount: net,
      categoryId: category?.id || null, accountId: bank?.id, toAccountId: null,
      merchant: '', note: '月薪', occurredAt, status: 'confirmed', source: 'manual',
      excludeFromStats: false, dedupeKey: null, tags: '',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    if (button) { button.disabled = true; button.textContent = '記入中…'; }
    state().transactions.unshift(tx);
    try {
      await persist('transactions', tx);
      toast(`已記入本月薪資 ${fmt(net)}（${now.getMonth() + 1}/${day}）`);
      render();
    } catch (error) {
      state().transactions = state().transactions.filter((t) => t.id !== tx.id);
      toast(`記入失敗：${error.message || String(error)}`);
      render();
    }
  }
  async function saveQuick(mode) {
    syncQuickInputs();
    const amount = L.evaluateAmountExpression(quick.amount);
    if (amount === null) { toast('金額算式不完整，先按 = 或檢查運算符號'); return; }
    if (!amount || amount <= 0) { toast('先輸入金額'); return; }
    if (!quick.accountId) { toast('請先建立帳戶'); return; }
    if (quick.type === 'transfer' && (!quick.toAccountId || quick.toAccountId === quick.accountId)) {
      toast('轉帳需要不同的轉入帳戶'); return;
    }
    const occurredAt = new Date(`${quick.date}T12:00:00`).toISOString();
    const tx = {
      id: window.YaoStore.uid(), type: quick.type, amount,
      categoryId: quick.type === 'transfer' ? null : quick.categoryId,
      accountId: quick.accountId,
      toAccountId: quick.type === 'transfer' ? quick.toAccountId : null,
      merchant: quick.merchant.trim(), note: quick.note.trim(), occurredAt,
      status: 'confirmed', source: 'manual', excludeFromStats: Boolean(quick.excludeFromStats),
      dedupeKey: null, tags: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    state().transactions.unshift(tx);
    try {
      await persist('transactions', tx);
      if (tx.merchant && tx.categoryId) await upsertMerchantRule(tx.merchant, tx.categoryId, tx.accountId);
      toast(navigator.onLine || store.mode === 'demo' ? '記好了' : '已離線保存，連網後同步');
    } catch (error) {
      toast(`儲存失敗：${error.message || error}`);
    }
    quick.amount = ''; quick.merchant = ''; quick.note = ''; quick.excludeFromStats = false;
    if (mode === 'done') setView('detail');
    else render();
  }
  function syncQuickInputs() {
    const date = document.getElementById('quick-date');
    const merchant = document.getElementById('quick-merchant');
    const note = document.getElementById('quick-note');
    const toAccount = document.getElementById('quick-to-account');
    const exclude = document.getElementById('quick-exclude');
    if (date) quick.date = date.value || quick.date;
    if (merchant) quick.merchant = merchant.value;
    if (note) quick.note = note.value;
    if (toAccount) quick.toAccountId = toAccount.value;
    if (exclude) quick.excludeFromStats = exclude.checked;
  }
  async function markRule(ruleId) {
    const rule = state().recurringRules.find((r) => r.id === ruleId);
    if (!rule) return;
    const tx = {
      id: window.YaoStore.uid(), type: rule.type, amount: Number(rule.amount) || 0,
      categoryId: rule.categoryId || null, accountId: rule.accountId,
      toAccountId: rule.toAccountId || null, merchant: '', note: rule.title,
      occurredAt: new Date().toISOString(), status: 'confirmed', source: 'recurring',
      excludeFromStats: false, dedupeKey: null, tags: '',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    state().transactions.unshift(tx);
    rule.nextDue = L.advanceMonthly(rule.nextDue, rule.dayOfMonth);
    try {
      await persist('transactions', tx);
      await persist('recurringRules', rule);
      toast(rule.type === 'income' ? '已標記入帳' : '已標記繳費');
    } catch (error) { toast(`處理失敗：${error.message || error}`); }
    render();
  }
  async function confirmPending(txId) {
    const tx = state().transactions.find((t) => t.id === txId);
    if (!tx) return;
    const select = document.querySelector(`[data-pending-category="${CSS.escape(txId)}"]`);
    if (select) tx.categoryId = select.value;
    tx.status = 'confirmed';
    tx.updatedAt = new Date().toISOString();
    try {
      await persist('transactions', tx);
      await upsertMerchantRule(tx.merchant, tx.categoryId, tx.accountId);
      toast('已確認，商家分類記住了');
    } catch (error) { toast(`確認失敗：${error.message || error}`); }
    render();
  }
  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function confirmImport() {
    if (!importPreview || importing) return;
    importing = true;
    toast(`匯入 ${importPreview.records.length} 筆中，請不要關閉畫面…`);
    try {
    await runImport();
    } finally { importing = false; }
  }
  async function runImport() {
    const categoryByName = new Map(state().categories.map((c) => [`${c.kind}:${c.name}`, c]));
    const accountByName = new Map(state().accounts.map((a) => [a.name, a]));
    const newCategories = [], newAccounts = [], newTransactions = [];
    // Set lookup keeps a 7,463-row import O(n); scanning the growing
    // array for every record is O(n^2) and freezes the phone.
    const seenDedupeKeys = new Set(
      state().transactions.map((item) => item.dedupeKey).filter(Boolean)
    );
    let skipped = 0;
    for (const record of importPreview.records) {
      const kind = record.type === 'income' ? 'income' : 'expense';
      let category = categoryByName.get(`${kind}:${record.categoryName}`);
      if (!category && record.type !== 'transfer') {
        category = {
          id: window.YaoStore.uid(), name: record.categoryName, kind,
          icon: record.categoryName.slice(0, 1), color: '#55d6f2',
          archived: false, sortOrder: state().categories.length + newCategories.length
        };
        categoryByName.set(`${kind}:${record.categoryName}`, category);
        newCategories.push(category);
      }
      let account = accountByName.get(record.accountName);
      if (!account) {
        const inferredType = /信用卡|credit/i.test(record.accountName) ? 'credit_card'
          : /銀行|bank/i.test(record.accountName) ? 'bank'
          : /現金|cash/i.test(record.accountName) ? 'cash' : 'other';
        account = {
          id: window.YaoStore.uid(), name: record.accountName, type: inferredType,
          openingBalance: 0, creditLimit: null, dueDay: null, archived: false,
          sortOrder: state().accounts.length + newAccounts.length
        };
        accountByName.set(record.accountName, account);
        newAccounts.push(account);
      }
      let toAccount = null;
      if (record.toAccountName) {
        toAccount = accountByName.get(record.toAccountName);
        if (!toAccount) {
          toAccount = {
            id: window.YaoStore.uid(), name: record.toAccountName, type: 'other',
            openingBalance: 0, creditLimit: null, dueDay: null, archived: false,
            sortOrder: state().accounts.length + newAccounts.length
          };
          accountByName.set(record.toAccountName, toAccount);
          newAccounts.push(toAccount);
        }
      }
      const tx = {
        id: window.YaoStore.uid(), type: record.type, amount: record.amount,
        categoryId: category ? category.id : null, accountId: account.id,
        toAccountId: toAccount ? toAccount.id : null,
        merchant: record.merchant || '', note: record.note || '',
        occurredAt: record.occurredAt, status: 'confirmed', source: 'import',
        excludeFromStats: false, tags: record.tags || '',
        dedupeKey: record.dedupeKey || null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      if (!tx.dedupeKey) tx.dedupeKey = L.dedupeKey(tx);
      const alreadyImported = record.dedupeKey
        ? seenDedupeKeys.has(record.dedupeKey)
        : L.isDuplicate(tx, state().transactions, 10);
      if (alreadyImported) {
        skipped++;
        continue;
      }
      if (tx.dedupeKey) seenDedupeKeys.add(tx.dedupeKey);
      newTransactions.push(tx);
    }
    try {
      if (newCategories.length) { state().categories.push(...newCategories); await store.putMany('categories', newCategories); }
      if (newAccounts.length) { state().accounts.push(...newAccounts); await store.putMany('accounts', newAccounts); }
      if (newTransactions.length) { state().transactions.push(...newTransactions); await store.putMany('transactions', newTransactions); }
      if (store.mode === 'demo') await store.put();
      toast(`匯入 ${newTransactions.length} 筆，跳過重複 ${skipped} 筆`);
      importPreview = null;
      setView('detail');
    } catch (error) {
      toast(`匯入失敗：${error.message || error}`);
    }
  }
  async function restoreJson(file) {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.transactions) || !Array.isArray(parsed.accounts)) {
      throw new Error('JSON 格式不正確');
    }
    store.state = { ...window.YaoStore.emptyState(), ...parsed };
    if (store.mode === 'demo') {
      await store.put();
    } else {
      await store.saveSettings();
      await store.putMany('accounts', state().accounts);
      await store.putMany('categories', state().categories);
      await store.putMany('transactions', state().transactions);
      await store.putMany('recurringRules', state().recurringRules);
      await store.putMany('merchantRules', state().merchantRules);
    }
    toast('JSON 備份已還原');
    render();
  }

  document.addEventListener('click', async (event) => {
    const target = event.target.closest('button,label.btn');
    if (event.target.matches('[data-close-modal]')) {
      editingTxId = null; editingRuleId = null; render(); return;
    }
    if (!target) {
      const card = event.target.closest('[data-account-detail]');
      if (card) { selectedAccountId = card.dataset.accountDetail; render(); window.scrollTo({ top: 0 }); }
      return;
    }
    try {
      if (target.hasAttribute('data-direct-save')) { const f = target.closest('form'); if (f) await handleFormSave(f, target); }
      else if (target.hasAttribute('data-save-salary')) await saveSalary(target);
      else if (target.hasAttribute('data-record-salary')) await recordMonthSalary(target);
      else if (target.hasAttribute('data-clear-before-month')) await clearBeforeCurrentMonth(target);
      else if (target.hasAttribute('data-clear-records')) await clearAllRecords(target);
      else if (target.dataset.view) { tokenPlaintext = ''; if (target.dataset.view === 'accounts') selectedAccountId = null; setView(target.dataset.view); }
      else if (target.dataset.chartRange) { chartRange = Number(target.dataset.chartRange); render(); }
      else if (target.dataset.authMode) { authMode = target.dataset.authMode; render(); }
      else if (target.dataset.quickType) { syncQuickInputs(); quick.type = target.dataset.quickType; ensureQuickDefaults(); render(); }
      else if (target.dataset.quickCategory) { syncQuickInputs(); quick.categoryId = target.dataset.quickCategory; render(); }
      else if (target.dataset.quickAccount) { syncQuickInputs(); quick.accountId = target.dataset.quickAccount; ensureQuickDefaults(); render(); }
      else if (target.dataset.calcKey) {
        const input = document.getElementById('edit-amount');
        if (input) {
          if (target.dataset.calcKey === '⌫') input.value = input.value.slice(0, -1);
          else input.value += target.dataset.calcKey;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        }
      }
      else if (target.dataset.key) {
        syncQuickInputs();
        const key = target.dataset.key;
        if (key === '⌫') quick.amount = quick.amount.slice(0, -1);
        else if (key === '=') {
          const result = L.evaluateAmountExpression(quick.amount);
          if (result === null) toast('算式還沒完成');
          else quick.amount = String(result);
        } else if (quick.amount.length < 24) {
          if (/[+\-×÷]/.test(key) && (!quick.amount || /[+\-×÷.]$/.test(quick.amount))) {
            if (key === '-' && !quick.amount) quick.amount = '-';
          } else {
            quick.amount = (quick.amount === '0' && /[0-9]/.test(key) ? '' : quick.amount) + key;
          }
        }
        render();
      }
      else if (target.dataset.saveQuick) await saveQuick(target.dataset.saveQuick);
      else if (target.dataset.markRule) await markRule(target.dataset.markRule);
      else if (target.dataset.confirmPending) await confirmPending(target.dataset.confirmPending);
      else if (target.hasAttribute('data-save-edit-tx')) await saveEditedTransaction(target);
      else if (target.dataset.editTx) { editingTxId = target.dataset.editTx; render(); }
      else if (target.dataset.editRule) { editingRuleId = target.dataset.editRule; render(); }
      else if (target.hasAttribute('data-close-modal-btn')) { editingTxId = null; editingRuleId = null; render(); }
      else if (target.dataset.deleteTx) {
        if (!confirm('確定刪除這筆紀錄？')) return;
        state().transactions = state().transactions.filter((t) => t.id !== target.dataset.deleteTx);
        await store.remove('transactions', target.dataset.deleteTx);
        editingTxId = null; toast('已刪除'); render();
      }
      else if (target.dataset.deleteRule) {
        if (!confirm('確定刪除這個固定收支規則？')) return;
        state().recurringRules = state().recurringRules.filter((r) => r.id !== target.dataset.deleteRule);
        await store.remove('recurringRules', target.dataset.deleteRule);
        editingRuleId = null; toast('規則已刪除'); render();
      }
      else if (target.dataset.monthShift) {
        const [y, m] = selectedMonth.split('-').map(Number);
        selectedMonth = L.monthKey(L.addMonths(new Date(y, m - 1, 1), Number(target.dataset.monthShift)));
        selectedDate = `${selectedMonth}-01`;
        render();
      }
      else if (target.dataset.detailMode) { detailMode = target.dataset.detailMode; render(); }
      else if (target.dataset.selectDate) {
        selectedDate = target.dataset.selectDate;
        selectedMonth = L.monthKey(selectedDate);
        render();
      }
      else if (target.dataset.quickForDate) { quick.date = target.dataset.quickForDate; setView('quick'); }
      else if (target.hasAttribute('data-quick-income')) { quick.type = 'income'; ensureQuickDefaults(); setView('quick'); }
      else if (target.hasAttribute('data-quick-transfer')) { quick.type = 'transfer'; ensureQuickDefaults(); setView('quick'); }
      else if (target.dataset.accountDetailBtn) { selectedAccountId = target.dataset.accountDetailBtn; render(); window.scrollTo({ top: 0 }); }
      else if (target.hasAttribute('data-account-back')) { selectedAccountId = null; render(); }
      else if (target.dataset.quickAccountJump) { quick.accountId = target.dataset.quickAccountJump; setView('quick'); }
      else if (target.dataset.editAccount) {
        const account = accountById(target.dataset.editAccount);
        if (account) {
          document.getElementById('account-form-title').textContent = '編輯帳戶';
          document.getElementById('account-id').value = account.id;
          document.getElementById('account-name').value = account.name;
          document.getElementById('account-type').value = account.type;
          document.getElementById('account-opening').value = account.openingBalance;
          document.getElementById('account-limit').value = account.creditLimit || '';
          document.getElementById('account-due').value = account.dueDay || '';
          document.getElementById('account-name').focus();
        }
      }
      else if (target.hasAttribute('data-reset-account-form')) render();
      else if (target.hasAttribute('data-sync-salary-rule')) {
        const s = settings();
        let rule = state().recurringRules.find((r) => r.type === 'income' && /月薪|薪水/.test(r.title));
        const salaryCategory = state().categories.find((c) => c.name === '月薪');
        const bank = defaultAccount();
        if (!rule) {
          rule = { id: window.YaoStore.uid(), title: '月薪入帳', type: 'income', categoryId: salaryCategory?.id || null, accountId: bank?.id, toAccountId: null, remindDays: 1, active: true, note: '' };
          state().recurringRules.push(rule);
        }
        rule.amount = Number(s.salaryNet) || 0;
        rule.accountId = defaultAccount()?.id;
        rule.dayOfMonth = Number(s.payday) || 5;
        rule.nextDue = L.nextDueFromDay(rule.dayOfMonth);
        await persist('recurringRules', rule);
        toast('已同步月薪固定收入');
        render();
      }
      else if (target.dataset.toggleCategory) {
        const category = categoryById(target.dataset.toggleCategory);
        if (category) {
          category.archived = !category.archived;
          await persist('categories', category);
          render();
        }
      }
      else if (target.dataset.revokeToken) {
        if (!confirm('確定撤銷這個捷徑 token？撤銷後捷徑將無法自動記帳。')) return;
        await store.revokeToken(target.dataset.revokeToken);
        tokenPlaintext = '';
        toast('Token 已撤銷');
        render();
      }
      else if (target.hasAttribute('data-copy-token')) {
        await navigator.clipboard.writeText(tokenPlaintext);
        toast('Token 已複製');
      }
      else if (target.hasAttribute('data-confirm-import')) await confirmImport();
      else if (target.hasAttribute('data-cancel-import')) { importPreview = null; render(); }
      else if (target.hasAttribute('data-export-csv')) {
        download(`yao-finance-${L.dateKey(new Date())}.csv`, L.toCSV(state().transactions, state().categories, state().accounts), 'text/csv;charset=utf-8');
      }
      else if (target.hasAttribute('data-export-json')) {
        const backup = { ...state(), tokens: state().tokens.map(({ tokenHash, ...rest }) => rest) };
        download(`yao-finance-backup-${L.dateKey(new Date())}.json`, JSON.stringify(backup, null, 2), 'application/json');
      }
      else if (target.hasAttribute('data-reset-demo')) {
        if (!confirm('確定重置所有示範資料？')) return;
        await store.resetDemo();
        tokenPlaintext = ''; importPreview = null;
        toast('示範資料已重置');
        render();
      }
      else if (target.hasAttribute('data-sign-out')) {
        await store.signOut();
        render();
      }
    } catch (error) {
      toast(error.message || String(error));
    }
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'edit-amount') {
      const result = L.evaluateAmountExpression(event.target.value);
      const el = document.getElementById('edit-amount-result');
      if (el) el.textContent = result === null ? '算式未完成' : `= ${fmt(result)}`;
    }
    if (['salary-gross', 'salary-deductions', 'salary-net'].includes(event.target.id)) {
      const grossEl = document.getElementById('salary-gross');
      const dedEl = document.getElementById('salary-deductions');
      const netEl = document.getElementById('salary-net');
      const hint = document.getElementById('salary-net-hint');
      if (event.target.id === 'salary-net') netEl.dataset.manual = netEl.value.trim() ? '1' : '';
      const gross = L.evaluateAmountExpression(grossEl.value) || 0;
      const ded = L.evaluateAmountExpression(dedEl.value) || 0;
      const auto = Math.max(0, gross - ded);
      if (!netEl.dataset.manual) netEl.value = auto || '';
      if (hint) hint.textContent = gross ? `應領 − 扣款 = ${fmt(auto)}，實領不同可直接改` : '';
    }
    if (event.target.id === 'search-input') {
      searchText = event.target.value;
      const cursor = event.target.selectionStart;
      render();
      const input = document.getElementById('search-input');
      if (input) { input.focus(); input.setSelectionRange(cursor, cursor); }
    }
  });
  document.addEventListener('change', async (event) => {
    try {
      if (event.target.id === 'csv-file' && event.target.files[0]) {
        const text = await event.target.files[0].text();
        importPreview = L.mapCSVRows(text);
        render();
        toast(`已讀取 ${importPreview.records.length} 筆，請確認預覽`);
      }
      if (event.target.id === 'json-file' && event.target.files[0]) {
        if (!confirm('還原 JSON 會覆蓋目前畫面資料，確定繼續？')) return;
        await restoreJson(event.target.files[0]);
      }
    } catch (error) {
      toast(error.message || String(error));
    }
  });

  async function handleFormSave(form, clickedButton) {
    const data = new FormData(form);
    const submitButton = clickedButton || form.querySelector('button[type="submit"]');
    const originalButtonText = submitButton ? submitButton.textContent : '';
    if (submitButton) { submitButton.disabled = true; submitButton.textContent = '儲存中…'; }
    try {
      if (form.id === 'auth-form') {
        const email = document.getElementById('auth-email').value.trim();
        const password = document.getElementById('auth-password').value;
        if (authMode === 'signin') {
          await store.signIn(email, password);
          toast('登入成功');
        } else {
          const result = await store.signUp(email, password);
          toast(result.session ? '註冊並登入成功' : '註冊成功，請先到信箱點確認連結');
        }
        render();
      }
      else if (form.id === 'salary-form') {
        Object.assign(settings(), {
          salaryGross: Number(data.get('salaryGross')) || 0,
          salaryDeductions: Number(data.get('salaryDeductions')) || 0,
          salaryNet: Number(data.get('salaryNet')) || 0,
          payday: Math.min(31, Math.max(1, Number(data.get('payday')) || 5))
        });
        await store.saveSettings();
        toast('月薪設定已儲存');
        render();
      }
      else if (form.id === 'settings-form') {
        settings().displayName = String(data.get('displayName') || '');
        settings().monthlyBudget = Number(data.get('monthlyBudget')) || 0;
        await store.saveSettings();
        toast('設定已儲存');
        render();
      }
      else if (form.id === 'rule-form') {
        const day = Math.min(31, Math.max(1, Number(data.get('dayOfMonth')) || 1));
        const rule = {
          id: window.YaoStore.uid(), title: String(data.get('title')).trim(),
          type: data.get('type'), amount: Number(data.get('amount')) || 0,
          categoryId: data.get('categoryId') || null, accountId: data.get('accountId'),
          toAccountId: data.get('toAccountId') || null, dayOfMonth: day,
          nextDue: L.nextDueFromDay(day), remindDays: Number(data.get('remindDays')) || 0,
          active: true, note: String(data.get('note') || '')
        };
        state().recurringRules.push(rule);
        await persist('recurringRules', rule);
        toast('固定收支已新增');
        render();
      }
      else if (form.id === 'account-form') {
        const id = data.get('id') || window.YaoStore.uid();
        let account = accountById(id);
        const values = {
          id, name: String(data.get('name')).trim(), type: data.get('type'),
          openingBalance: Number(data.get('openingBalance')) || 0,
          creditLimit: data.get('creditLimit') ? Number(data.get('creditLimit')) : null,
          dueDay: data.get('dueDay') ? Number(data.get('dueDay')) : null,
          archived: false, sortOrder: account ? account.sortOrder : state().accounts.length
        };
        if (account) Object.assign(account, values);
        else { account = values; state().accounts.push(account); }
        await persist('accounts', account);
        toast('帳戶已儲存');
        render();
      }
      else if (form.id === 'category-form') {
        const category = {
          id: window.YaoStore.uid(), name: String(data.get('name')).trim(),
          kind: data.get('kind'), icon: String(data.get('icon') || data.get('name')).slice(0, 1),
          color: data.get('color') || '#55d6f2', archived: false,
          sortOrder: state().categories.length
        };
        state().categories.push(category);
        await persist('categories', category);
        toast('分類已新增');
        render();
      }
      else if (form.id === 'token-form') {
        const result = await store.createToken(String(data.get('name') || 'iPhone Apple Pay'));
        tokenPlaintext = result.token;
        toast('Token 已產生，請立刻複製保存');
        render();
      }
      else if (form.id === 'edit-tx-form') {
        const tx = state().transactions.find((t) => t.id === data.get('id'));
        if (!tx) return;
        const amount = L.evaluateAmountExpression(data.get('amount'));
        if (amount === null || amount < 0) {
          toast('金額算式不正確，請檢查後再儲存');
          document.getElementById('edit-amount')?.focus();
          return;
        }
        Object.assign(tx, {
          type: data.get('type'), amount,
          categoryId: data.get('categoryId') || null, accountId: data.get('accountId'),
          toAccountId: data.get('toAccountId') || null,
          occurredAt: new Date(`${data.get('date')}T12:00:00`).toISOString(),
          merchant: String(data.get('merchant') || ''), note: String(data.get('note') || ''),
          status: data.get('status'), excludeFromStats: data.get('excludeFromStats') === 'on',
          updatedAt: new Date().toISOString()
        });
        await persist('transactions', tx);
        if (tx.merchant && tx.categoryId) await upsertMerchantRule(tx.merchant, tx.categoryId, tx.accountId);
        editingTxId = null;
        toast('紀錄已更新');
        render();
      }
      else if (form.id === 'edit-rule-form') {
        const rule = state().recurringRules.find((r) => r.id === data.get('id'));
        if (!rule) return;
        Object.assign(rule, {
          title: String(data.get('title')).trim(), type: data.get('type'),
          amount: Number(data.get('amount')) || 0,
          dayOfMonth: Math.min(31, Math.max(1, Number(data.get('dayOfMonth')) || 1)),
          nextDue: data.get('nextDue'), remindDays: Number(data.get('remindDays')) || 0,
          categoryId: data.get('categoryId') || null, accountId: data.get('accountId'),
          toAccountId: data.get('toAccountId') || null, note: String(data.get('note') || ''),
          active: data.get('active') === 'on'
        });
        await persist('recurringRules', rule);
        editingRuleId = null;
        toast('固定收支已更新');
        render();
      }
    } catch (error) {
      toast(`儲存失敗：${error.message || String(error)}`);
    } finally {
      if (submitButton && document.body.contains(submitButton)) {
        submitButton.disabled = false;
        submitButton.textContent = originalButtonText;
      }
    }
  }
  document.addEventListener('submit', async (event) => {
    event.preventDefault();
    await handleFormSave(event.target, null);
  });

  let remoteTimer = null;
  window.addEventListener('yao-finance-remote-change', () => {
    clearTimeout(remoteTimer);
    remoteTimer = setTimeout(async () => {
      if (store && store.mode === 'supabase' && store.user) {
        await store.loadAll();
        render();
      }
    }, 450);
  });
  window.addEventListener('online', async () => {
    if (store && store.mode === 'supabase' && store.user) {
      await store.flushQueue();
      await store.loadAll();
      render();
      toast('已恢復連線並同步');
    }
  });
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden && store && store.mode === 'supabase' && store.user && Date.now() - (store.lastLoadedAt || 0) > 60000) {
      await store.flushQueue();
      await store.loadAll();
      render();
    }
  });
  const mobileHomeQuery = window.matchMedia('(max-width: 1080px)');
  const onBreakpointChange = () => { if (view === 'dashboard') render(); };
  if (mobileHomeQuery.addEventListener) mobileHomeQuery.addEventListener('change', onBreakpointChange);
  else if (mobileHomeQuery.addListener) mobileHomeQuery.addListener(onBreakpointChange);
  window.addEventListener('hashchange', () => {
    const next = (location.hash || '#dashboard').replace('#', '');
    if (next && next !== view) { view = next; render(); }
  });

  (async function init() {
    try {
      store = await window.YaoStore.createStore();
      render();
      if (store.ready) store.ready.then(() => render()).catch(() => {});
    } catch (error) {
      app.innerHTML = `<main class="auth-wrap"><section class="glass auth-card">
        <div class="eyebrow">YAO FINANCE</div><h1>載入失敗</h1>
        <p class="sub">${esc(error.message || String(error))}</p>
        <p class="hint">若已填入 Supabase 設定，請確認 URL、publishable key、schema.sql 與 RLS 都已正確設定。</p>
        <div class="actions"><button class="btn primary" onclick="location.reload()">重新整理</button></div>
      </section></main>`;
    }
  })();
})();
