/* Data layer: demo localStorage mode and Supabase mode share the same state shape. */
(function () {
  'use strict';
  const L = window.YaoLogic;
  const DEMO_KEY = 'yao-finance-demo-v1';
  const QUEUE_KEY = 'yao-finance-offline-queue-v1';
  const SNAPSHOT_KEY = 'yao-finance-snapshot-v1';

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function nowIso() { return new Date().toISOString(); }
  function dateAt(year, monthIndex, day, hour = 12) {
    const last = new Date(year, monthIndex + 1, 0).getDate();
    return new Date(year, monthIndex, Math.min(day, last), hour, 0, 0).toISOString();
  }
  function defaultCategories() {
    const rows = [
      ['月薪', 'income', '薪', '#55d6f2'], ['加班費', 'income', '班', '#ffc65c'],
      ['獎金', 'income', '獎', '#ff8a5c'], ['接案', 'income', '案', '#9a7bff'],
      ['投資', 'income', '投', '#6fe3bd'], ['其他收入', 'income', '入', '#8aa5ad'],
      ['餐飲', 'expense', '餐', '#ff8a5c'], ['交通', 'expense', '交', '#55d6f2'],
      ['購物', 'expense', '購', '#9a7bff'], ['生活用品', 'expense', '生', '#43b8a6'],
      ['娛樂', 'expense', '娛', '#ffc65c'], ['醫療', 'expense', '醫', '#ff7a6b'],
      ['固定支出', 'expense', '固', '#7fb3c8'], ['訂閱', 'expense', '訂', '#b49a83'],
      ['孝親', 'expense', '孝', '#e58bb1'], ['其他', 'expense', '其', '#8aa5ad']
    ];
    return rows.map(([name, kind, icon, color], i) => ({
      id: uid(), name, kind, icon, color, archived: false, sortOrder: i
    }));
  }
  function defaultAccounts() {
    return [
      { id: uid(), name: '銀行', type: 'bank', openingBalance: 28000, creditLimit: null, dueDay: null, archived: false, sortOrder: 0 },
      { id: uid(), name: '現金', type: 'cash', openingBalance: 3200, creditLimit: null, dueDay: null, archived: false, sortOrder: 1 },
      { id: uid(), name: '信用卡', type: 'credit_card', openingBalance: 0, creditLimit: 120000, dueDay: 27, archived: false, sortOrder: 2 },
      { id: uid(), name: 'LINE Pay', type: 'ewallet', openingBalance: 3000, creditLimit: null, dueDay: null, archived: false, sortOrder: 3 },
      { id: uid(), name: '悠遊卡', type: 'transit', openingBalance: 1000, creditLimit: null, dueDay: null, archived: false, sortOrder: 4 }
    ];
  }
  function defaultSettings() {
    return {
      displayName: '', currency: 'TWD', monthlyBudget: 45000,
      salaryGross: 56500, salaryDeductions: 4500, salaryNet: 52000, payday: 5
    };
  }
  function emptyState() {
    return {
      settings: defaultSettings(), accounts: [], categories: [], transactions: [],
      recurringRules: [], merchantRules: [], tokens: []
    };
  }
  function seedState() {
    const categories = defaultCategories();
    const accounts = defaultAccounts();
    const cat = (name) => categories.find((c) => c.name === name).id;
    const acct = (name) => accounts.find((a) => a.name === name).id;
    const transactions = [];
    const today = new Date();
    const push = (type, amount, categoryName, accountName, occurredAt, extra = {}) => {
      transactions.push({
        id: uid(), type, amount, categoryId: categoryName ? cat(categoryName) : null,
        accountId: acct(accountName), toAccountId: extra.toAccountId || null,
        merchant: extra.merchant || '', note: extra.note || '', occurredAt,
        status: extra.status || 'confirmed', source: extra.source || 'demo',
        excludeFromStats: Boolean(extra.excludeFromStats), dedupeKey: extra.dedupeKey || null,
        tags: extra.tags || '', createdAt: nowIso(), updatedAt: nowIso()
      });
    };

    for (let offset = 11; offset >= 0; offset--) {
      const base = L.addMonths(new Date(today.getFullYear(), today.getMonth(), 1), -offset);
      const y = base.getFullYear(), m = base.getMonth();
      const isCurrent = offset === 0;
      const maxDay = isCurrent ? today.getDate() : 28;
      if (maxDay >= 5) push('income', 52000, '月薪', '銀行', dateAt(y, m, 5), { note: '月薪入帳' });
      const extraPatterns = [
        [6800, '加班費', 10], [0, '接案', 14], [1250, '投資', 8],
        [4200, '加班費', 11], [8000, '接案', 16], [0, '獎金', 20]
      ];
      const [extraAmount, extraCat, extraDay] = extraPatterns[(11 - offset) % extraPatterns.length];
      if (extraAmount && maxDay >= extraDay) {
        push('income', extraAmount, extraCat, '銀行', dateAt(y, m, extraDay), { note: extraCat });
      }
      if (offset % 3 === 0 && maxDay >= 18) {
        push('income', 3000 + offset * 120, '接案', '銀行', dateAt(y, m, 18), { note: '接案收入' });
      }
      const expenses = [
        [12000, '固定支出', '銀行', 1, '房租／管理費'],
        [799, '固定支出', '信用卡', 3, '電話費'],
        [490, '訂閱', '信用卡', 18, '訂閱服務'],
        [9200 + (offset % 4) * 420, '餐飲', '信用卡', 12, '餐飲合計'],
        [3100 + (offset % 3) * 260, '交通', '悠遊卡', 15, '交通合計'],
        [5200 + (offset % 5) * 380, '購物', '信用卡', 21, '購物合計'],
        [2600 + (offset % 4) * 300, '娛樂', '信用卡', 24, '娛樂合計'],
        [1800, '生活用品', 'LINE Pay', 9, '生活用品']
      ];
      for (const [amount, categoryName, accountName, day, note] of expenses) {
        if (maxDay >= day) push('expense', amount, categoryName, accountName, dateAt(y, m, day), { note });
      }
      if (maxDay >= 2) {
        push('transfer', 1800, null, '銀行', dateAt(y, m, 2), {
          toAccountId: acct('LINE Pay'), note: '電子支付儲值'
        });
        push('transfer', 3400, null, '銀行', dateAt(y, m, 2), {
          toAccountId: acct('悠遊卡'), note: '交通票證儲值'
        });
      }
      if (maxDay >= 27) {
        push('transfer', 20500, null, '銀行', dateAt(y, m, 27), {
          toAccountId: acct('信用卡'), note: '信用卡繳款'
        });
      }
    }

    const pendingAt = new Date(Date.now() - 18 * 60 * 1000).toISOString();
    push('expense', 486, '生活用品', '信用卡', pendingAt, {
      merchant: '全聯福利中心', note: 'Apple Pay 自動記帳', status: 'pending', source: 'apple_pay',
      dedupeKey: L.dedupeKey({ source: 'apple_pay', merchant: '全聯福利中心', amount: 486, occurredAt: pendingAt })
    });
    const coffeeAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    push('expense', 145, '餐飲', '信用卡', coffeeAt, {
      merchant: '咖啡店', note: 'Apple Pay 自動記帳', status: 'pending', source: 'apple_pay',
      dedupeKey: L.dedupeKey({ source: 'apple_pay', merchant: '咖啡店', amount: 145, occurredAt: coffeeAt })
    });

    const recurringRules = [
      ['訂閱服務', 'expense', 490, '訂閱', '信用卡', 18, 3],
      ['水電費', 'expense', 1200, '固定支出', '銀行', 20, 5],
      ['信用卡費', 'transfer', 8920, null, '銀行', 27, 7],
      ['房租／管理費', 'expense', 12000, '固定支出', '銀行', 1, 5],
      ['電話費', 'expense', 799, '固定支出', '信用卡', 3, 3],
      ['月薪入帳', 'income', 52000, '月薪', '銀行', 5, 1]
    ].map(([title, type, amount, categoryName, accountName, day, remindDays]) => ({
      id: uid(), title, type, amount,
      categoryId: categoryName ? cat(categoryName) : null,
      accountId: acct(accountName),
      toAccountId: title === '信用卡費' ? acct('信用卡') : null,
      dayOfMonth: day, nextDue: L.nextDueFromDay(day), remindDays,
      active: true, note: title === '水電費' ? '金額不固定，繳費時改實際金額' : ''
    }));

    return {
      settings: defaultSettings(), accounts, categories, transactions,
      recurringRules,
      merchantRules: [
        { id: uid(), merchantKey: L.normalizeMerchant('全聯福利中心'), merchantLabel: '全聯福利中心', categoryId: cat('生活用品'), accountId: acct('信用卡') },
        { id: uid(), merchantKey: L.normalizeMerchant('星巴克'), merchantLabel: '星巴克', categoryId: cat('餐飲'), accountId: acct('信用卡') }
      ],
      tokens: []
    };
  }

  async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function randomToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const body = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `yf_${body}`;
  }

  class DemoStore {
    constructor() {
      this.mode = 'demo';
      this.user = { email: 'demo@local' };
      this.state = emptyState();
    }
    async init() {
      const raw = localStorage.getItem(DEMO_KEY);
      if (raw) {
        try { this.state = { ...emptyState(), ...JSON.parse(raw) }; }
        catch { this.state = seedState(); }
      } else {
        this.state = seedState();
      }
      this.persist();
      return this;
    }
    persist() { localStorage.setItem(DEMO_KEY, JSON.stringify(this.state)); }
    async put() { this.persist(); }
    async putMany() { this.persist(); }
    async remove() { this.persist(); }
    async saveSettings() { this.persist(); }
    async resetDemo() {
      this.state = seedState();
      this.persist();
    }
    async clearRecordsBefore(isoDate) {
      this.state.transactions = this.state.transactions.filter((tx) => tx.occurredAt >= isoDate);
      this.persist();
    }
    async clearRecords() {
      this.state.transactions = [];
      this.state.recurringRules = [];
      this.state.merchantRules = [];
      this.state.accounts = this.state.accounts.map((a) => ({ ...a, openingBalance: 0 }));
      this.persist();
    }
    async createToken(name) {
      const token = randomToken();
      const record = {
        id: uid(), name: name || 'iPhone 捷徑', tokenPrefix: token.slice(0, 11),
        tokenHash: await sha256Hex(token), createdAt: nowIso(), lastUsedAt: null, revokedAt: null
      };
      this.state.tokens.unshift(record);
      this.persist();
      return { token, record };
    }
    async revokeToken(id) {
      const token = this.state.tokens.find((t) => t.id === id);
      if (token) token.revokedAt = nowIso();
      this.persist();
    }
  }

  const TABLES = {
    accounts: 'accounts',
    categories: 'categories',
    transactions: 'transactions',
    recurringRules: 'recurring_rules',
    merchantRules: 'merchant_rules'
  };
  function toRow(key, entity, userId) {
    const common = { id: entity.id, user_id: userId, updated_at: nowIso() };
    if (key === 'accounts') return { ...common, name: entity.name, type: entity.type, opening_balance: entity.openingBalance, credit_limit: entity.creditLimit, due_day: entity.dueDay, archived: Boolean(entity.archived), sort_order: entity.sortOrder || 0 };
    if (key === 'categories') return { ...common, name: entity.name, kind: entity.kind, icon: entity.icon || '', color: entity.color || '#55d6f2', archived: Boolean(entity.archived), sort_order: entity.sortOrder || 0 };
    if (key === 'transactions') return { ...common, type: entity.type, amount: entity.amount, category_id: entity.categoryId || null, account_id: entity.accountId || null, to_account_id: entity.toAccountId || null, merchant: entity.merchant || '', note: entity.note || '', occurred_at: entity.occurredAt, status: entity.status || 'confirmed', source: entity.source || 'manual', exclude_from_stats: Boolean(entity.excludeFromStats), dedupe_key: entity.dedupeKey || null, tags: entity.tags || '' };
    if (key === 'recurringRules') return { ...common, title: entity.title, type: entity.type, amount: entity.amount, category_id: entity.categoryId || null, account_id: entity.accountId || null, to_account_id: entity.toAccountId || null, day_of_month: entity.dayOfMonth, next_due: entity.nextDue, remind_days: entity.remindDays ?? 3, active: entity.active !== false, note: entity.note || '' };
    if (key === 'merchantRules') return { ...common, merchant_key: entity.merchantKey, merchant_label: entity.merchantLabel || '', category_id: entity.categoryId || null, account_id: entity.accountId || null };
    return entity;
  }
  function fromRow(key, row) {
    if (key === 'accounts') return { id: row.id, name: row.name, type: row.type, openingBalance: Number(row.opening_balance) || 0, creditLimit: row.credit_limit, dueDay: row.due_day, archived: row.archived, sortOrder: row.sort_order };
    if (key === 'categories') return { id: row.id, name: row.name, kind: row.kind, icon: row.icon, color: row.color, archived: row.archived, sortOrder: row.sort_order };
    if (key === 'transactions') return { id: row.id, type: row.type, amount: Number(row.amount) || 0, categoryId: row.category_id, accountId: row.account_id, toAccountId: row.to_account_id, merchant: row.merchant || '', note: row.note || '', occurredAt: row.occurred_at, status: row.status, source: row.source, excludeFromStats: row.exclude_from_stats, dedupeKey: row.dedupe_key, tags: row.tags || '', createdAt: row.created_at, updatedAt: row.updated_at };
    if (key === 'recurringRules') return { id: row.id, title: row.title, type: row.type, amount: Number(row.amount) || 0, categoryId: row.category_id, accountId: row.account_id, toAccountId: row.to_account_id, dayOfMonth: row.day_of_month, nextDue: row.next_due, remindDays: row.remind_days, active: row.active, note: row.note || '' };
    if (key === 'merchantRules') return { id: row.id, merchantKey: row.merchant_key, merchantLabel: row.merchant_label, categoryId: row.category_id, accountId: row.account_id };
    return row;
  }

  class SupabaseStore {
    constructor(config) {
      this.mode = 'supabase';
      this.config = config;
      this.client = null;
      this.user = null;
      this.state = emptyState();
      this.channel = null;
      this.syncing = false;
      this.lastLoadedAt = 0;
      this.ready = Promise.resolve();
    }
    restoreSnapshot() {
      try {
        const raw = localStorage.getItem(SNAPSHOT_KEY);
        if (!raw) return false;
        const snapshot = JSON.parse(raw);
        if (!snapshot || snapshot.userId !== this.user.id || !snapshot.state) return false;
        this.state = { ...emptyState(), ...snapshot.state, tokens: [] };
        return true;
      } catch { return false; }
    }
    saveSnapshot() {
      try {
        const { tokens, ...state } = this.state;
        localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ userId: this.user.id, savedAt: nowIso(), state }));
      } catch {}
    }
    async init() {
      const module = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      this.client = module.createClient(this.config.SUPABASE_URL, this.config.SUPABASE_PUBLISHABLE_KEY);
      const { data } = await this.client.auth.getSession();
      this.user = data.session ? data.session.user : null;
      if (this.user) {
        const hasSnapshot = this.restoreSnapshot();
        this.syncing = true;
        this.ready = this.loadAll()
          .catch((error) => { if (!hasSnapshot) throw error; })
          .finally(() => { this.syncing = false; });
        if (!hasSnapshot) await this.ready;
      }
      return this;
    }
    async signIn(email, password) {
      const { data, error } = await this.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      this.user = data.user;
      await this.loadAll();
    }
    async signUp(email, password) {
      const { data, error } = await this.client.auth.signUp({ email, password });
      if (error) throw error;
      this.user = data.session ? data.user : null;
      if (data.session && this.user) await this.loadAll();
      return data;
    }
    async signOut() {
      if (this.channel) await this.client.removeChannel(this.channel);
      await this.client.auth.signOut();
      this.user = null;
      this.state = emptyState();
      localStorage.removeItem(SNAPSHOT_KEY);
    }
    async loadAll() {
      if (!this.user) return;
      const profileResult = await this.client.from('profiles').select('*').eq('id', this.user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      if (!profileResult.data) {
        const settings = defaultSettings();
        const { error } = await this.client.from('profiles').insert({
          id: this.user.id, display_name: '', currency: settings.currency,
          monthly_budget: settings.monthlyBudget, salary_gross: settings.salaryGross,
          salary_deductions: settings.salaryDeductions, salary_net: settings.salaryNet,
          payday: settings.payday
        });
        if (error) throw error;
        this.state.settings = settings;
      } else {
        const p = profileResult.data;
        this.state.settings = {
          displayName: p.display_name || '', currency: p.currency || 'TWD',
          monthlyBudget: Number(p.monthly_budget) || 45000,
          salaryGross: Number(p.salary_gross) || 0,
          salaryDeductions: Number(p.salary_deductions) || 0,
          salaryNet: Number(p.salary_net) || 0,
          payday: p.payday || 5
        };
      }

      await Promise.all(Object.keys(TABLES).map(async (key) => {
        // Supabase's Data API returns at most 1,000 rows per request by
        // default, silently. Page through with range() (stable order with
        // an id tie-breaker) so a full history import (7,463 rows) is not
        // truncated to the newest 1,000 on reload.
        const PAGE_SIZE = 1000;
        const rows = [];
        for (let from = 0; ; from += PAGE_SIZE) {
          let query = this.client.from(TABLES[key]).select('*').eq('user_id', this.user.id);
          if (key === 'transactions') query = query.order('occurred_at', { ascending: false }).order('id', { ascending: false });
          else if (key === 'recurringRules') query = query.order('next_due', { ascending: true }).order('id', { ascending: true });
          else if (key === 'accounts' || key === 'categories') query = query.order('sort_order', { ascending: true }).order('id', { ascending: true });
          else query = query.order('id', { ascending: true });
          const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
          if (error) throw error;
          rows.push(...(data || []));
          if (!data || data.length < PAGE_SIZE) break;
        }
        this.state[key] = rows.map((row) => fromRow(key, row));
      }));

      if (!this.state.accounts.length && !this.state.categories.length) {
        this.state.accounts = defaultAccounts().map((a) => ({ ...a, openingBalance: 0 }));
        this.state.categories = defaultCategories();
        await this.putMany('accounts', this.state.accounts);
        await this.putMany('categories', this.state.categories);
      }

      const { data: tokens, error: tokenError } = await this.client
        .from('shortcut_tokens')
        .select('id,name,token_prefix,created_at,last_used_at,revoked_at')
        .eq('user_id', this.user.id)
        .order('created_at', { ascending: false });
      if (tokenError) throw tokenError;
      this.state.tokens = (tokens || []).map((t) => ({
        id: t.id, name: t.name, tokenPrefix: t.token_prefix,
        createdAt: t.created_at, lastUsedAt: t.last_used_at, revokedAt: t.revoked_at
      }));
      await this.flushQueue();
      this.subscribe();
      this.lastLoadedAt = Date.now();
      this.saveSnapshot();
    }
    subscribe() {
      if (this.channel || !this.user) return;
      this.channel = this.client
        .channel(`yao-finance-${this.user.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${this.user.id}` }, () => {
          window.dispatchEvent(new CustomEvent('yao-finance-remote-change'));
        })
        .subscribe();
    }
    queueInsert(key, entity) {
      const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      queue.push({ key, entity, queuedAt: nowIso() });
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    }
    async flushQueue() {
      if (!this.user || !navigator.onLine) return;
      const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      if (!queue.length) return;
      const remaining = [];
      for (const item of queue) {
        try {
          const { error } = await this.client.from(TABLES[item.key])
            .upsert(toRow(item.key, item.entity, this.user.id));
          if (error) throw error;
        } catch { remaining.push(item); }
      }
      localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    }
    async put(key, entity) {
      if (!this.user) throw new Error('尚未登入');
      try {
        const { error } = await this.client.from(TABLES[key])
          .upsert(toRow(key, entity, this.user.id));
        if (error) throw error;
      } catch (error) {
        if (key === 'transactions' && !navigator.onLine) {
          this.queueInsert(key, entity);
          return;
        }
        throw error;
      }
    }
    async putMany(key, entities) {
      if (!entities.length) return;
      // Chunk large writes (e.g. a 7,463-row CSV import) so one giant
      // request cannot time out and lose the whole batch; upserts are
      // idempotent, so re-running after a partial failure is safe.
      const CHUNK_SIZE = 500;
      for (let i = 0; i < entities.length; i += CHUNK_SIZE) {
        const rows = entities.slice(i, i + CHUNK_SIZE)
          .map((entity) => toRow(key, entity, this.user.id));
        const { error } = await this.client.from(TABLES[key]).upsert(rows);
        if (error) throw error;
      }
    }
    async remove(key, id) {
      const { error } = await this.client.from(TABLES[key]).delete().eq('id', id).eq('user_id', this.user.id);
      if (error) throw error;
    }
    async saveSettings() {
      const s = this.state.settings;
      const { error } = await this.client.from('profiles').upsert({
        id: this.user.id, display_name: s.displayName || '', currency: s.currency || 'TWD',
        monthly_budget: s.monthlyBudget, salary_gross: s.salaryGross,
        salary_deductions: s.salaryDeductions, salary_net: s.salaryNet,
        payday: s.payday, updated_at: nowIso()
      });
      if (error) throw error;
    }
    async clearRecordsBefore(isoDate) {
      const { error } = await this.client.from('transactions').delete()
        .eq('user_id', this.user.id).lt('occurred_at', isoDate);
      if (error) throw error;
      this.state.transactions = this.state.transactions.filter((tx) => tx.occurredAt >= isoDate);
      this.saveSnapshot();
    }
    async clearRecords() {
      for (const table of ['transactions', 'recurring_rules', 'merchant_rules']) {
        const { error } = await this.client.from(table).delete().eq('user_id', this.user.id);
        if (error) throw error;
      }
      const accounts = this.state.accounts.map((a) => ({ ...a, openingBalance: 0 }));
      if (accounts.length) await this.putMany('accounts', accounts);
      this.state.accounts = accounts;
      this.state.transactions = [];
      this.state.recurringRules = [];
      this.state.merchantRules = [];
      localStorage.removeItem(QUEUE_KEY);
    }
    async createToken(name) {
      const { data, error } = await this.client.rpc('create_shortcut_token', { token_name: name || 'iPhone 捷徑' });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      await this.loadAll();
      return { token: result.token, record: { id: result.id, name: result.name, tokenPrefix: result.token_prefix } };
    }
    async revokeToken(id) {
      const { error } = await this.client.rpc('revoke_shortcut_token', { token_id: id });
      if (error) throw error;
      await this.loadAll();
    }
  }

  async function createStore() {
    const config = window.YAO_FINANCE_CONFIG || {};
    const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);
    const store = configured ? new SupabaseStore(config) : new DemoStore();
    await store.init();
    return store;
  }

  window.YaoStore = { createStore, uid, emptyState, seedState };
})();
