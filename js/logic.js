/* Pure finance logic. Works in browser (window.YaoLogic) and Node (module.exports). */
(function (root, factory) {
const api = factory();
if (typeof module === 'object' && module.exports) module.exports = api;
root.YaoLogic = api;
})(typeof self!== 'undefined'? self: globalThis, function () {
'use strict';

const pad = (n) => String(n).padStart(2, '0');
function toDate(value) {
if (value instanceof Date) return new Date(value.getTime());
if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
const [y, m, d] = value.split('-').map(Number);
return new Date(y, m - 1, d, 12, 0, 0);
}
return new Date(value);
}
function dateKey(value) {
const d = toDate(value);
return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function monthKey(value) { return dateKey(value).slice(0, 7);}
function addMonths(date, count) {
const d = toDate(date);
const day = d.getDate();
d.setDate(1);
d.setMonth(d.getMonth() + count);
const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
d.setDate(Math.min(day, last));
return d;
}
function monthLabel(key) {
const [y, m] = key.split('-').map(Number);
return `${y} 年 ${m} 月`;
}
function money(amount, currency = 'TWD') {
const symbol = currency === 'TWD'? 'NT$ ': `${currency} `;
return symbol + Math.round(Math.abs(Number(amount) || 0)).toLocaleString('zh-TW');
}
function signedMoney(amount, currency) {
return (Number(amount) >= 0? '+': '−') + money(amount, currency);
}
function escapeHtml(value) {
return String(value?? '').replace(/[&<>"']/g, (c) => ({
'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
}
function normalizeMerchant(value) {
return String(value || '')
.normalize('NFKC')
.toLowerCase()
.replace(/[\s　·・\-_/\\|()（）\[\]{}:：;；,，.。'’"“”]+/g, '')
.trim();
}
function dedupeKey(tx) {
if (tx.dedupeKey) return tx.dedupeKey;
const when = toDate(tx.occurredAt || tx.occurred_at || Date.now());
const bucket = Math.floor(when.getTime() / (10 * 60 * 1000));
return [
tx.source || 'manual',
normalizeMerchant(tx.merchant || tx.note || ''),
Math.round((Number(tx.amount) || 0) * 100),
bucket
].join('|');
}
function isDuplicate(candidate, transactions, windowMinutes = 10) {
const key = dedupeKey(candidate);
const when = toDate(candidate.occurredAt).getTime();
return transactions.some((tx) => {
if (candidate.id && tx.id === candidate.id) return false;
if (tx.dedupeKey && tx.dedupeKey === key) return true;
const sameMerchant = normalizeMerchant(tx.merchant || tx.note) ===
normalizeMerchant(candidate.merchant || candidate.note);
const sameAmount = Math.abs(Number(tx.amount) - Number(candidate.amount)) < 0.005;
const closeTime = Math.abs(toDate(tx.occurredAt).getTime() - when) <= windowMinutes * 60 * 1000;
return sameMerchant && sameAmount && closeTime && tx.type === candidate.type;
});
}
function countsInStats(tx) {
return tx &&!tx.excludeFromStats && tx.type!== 'transfer' && tx.status!== 'deleted';
}
function totalsForMonth(transactions, key, options = {}) {
let income = 0, expense = 0, pendingExpense = 0;
for (const tx of transactions) {
if (monthKey(tx.occurredAt)!== key ||!countsInStats(tx)) continue;
// Apple Pay pending items already happened, so they count immediately;
// confirmation only finalizes the category. options.includePending=false
// remains available for confirmed-only reporting.
if (tx.status === 'pending') {
if (tx.type === 'expense') pendingExpense += Number(tx.amount) || 0;
if (options.includePending === false) continue;
}
if (tx.type === 'income') income += Number(tx.amount) || 0;
if (tx.type === 'expense') expense += Number(tx.amount) || 0;
}
const balance = income - expense;
return {
income, expense, balance, pendingExpense,
savingsRate: income > 0? balance / income: 0
};
}
function monthlySeries(transactions, endDate, months = 12) {
const end = toDate(endDate || new Date());
const result = [];
for (let i = months - 1; i >= 0; i--) {
const d = addMonths(new Date(end.getFullYear(), end.getMonth(), 1), -i);
const key = monthKey(d);
result.push({ key, label: `${d.getMonth() + 1}月`,...totalsForMonth(transactions, key)});
}
return result;
}
function accountBalances(accounts, transactions) {
const balances = new Map(accounts.map((a) => [a.id, Number(a.openingBalance) || 0]));
for (const tx of transactions) {
if (tx.status === 'deleted') continue;
const amount = Number(tx.amount) || 0;
if (tx.type === 'income' && balances.has(tx.accountId)) {
balances.set(tx.accountId, balances.get(tx.accountId) + amount);
} else if (tx.type === 'expense' && balances.has(tx.accountId)) {
balances.set(tx.accountId, balances.get(tx.accountId) - amount);
} else if (tx.type === 'transfer') {
if (balances.has(tx.accountId)) balances.set(tx.accountId, balances.get(tx.accountId) - amount);
if (balances.has(tx.toAccountId)) balances.set(tx.toAccountId, balances.get(tx.toAccountId) + amount);
}
}
return accounts.map((account) => ({...account, balance: balances.get(account.id) || 0}));
}
function composition(transactions, categories, key, type = 'income') {
const names = new Map(categories.map((c) => [c.id, c]));
const groups = new Map();
let total = 0;
for (const tx of transactions) {
if (monthKey(tx.occurredAt)!== key || tx.type!== type ||!countsInStats(tx)) continue;
const id = tx.categoryId || 'uncategorized';
const amount = Number(tx.amount) || 0;
total += amount;
if (!groups.has(id)) {
const cat = names.get(id);
groups.set(id, { categoryId: id, name: cat? cat.name: '未分類', color: cat? cat.color: '#8aa5ad', amount: 0});
}
groups.get(id).amount += amount;
}
return [...groups.values()]
.sort((a, b) => b.amount - a.amount)
.map((g) => ({...g, ratio: total > 0? g.amount / total: 0, total}));
}
function budgetStats(transactions, key, budget, today = new Date()) {
const totals = totalsForMonth(transactions, key);
const [y, m] = key.split('-').map(Number);
const daysInMonth = new Date(y, m, 0).getDate();
const isCurrent = monthKey(today) === key;
const remainingDays = isCurrent? Math.max(1, daysInMonth - today.getDate() + 1): daysInMonth;
const remaining = Math.max(0, (Number(budget) || 0) - totals.expense);
return {
budget: Number(budget) || 0,
spent: totals.expense,
remaining,
ratio: budget > 0? totals.expense / budget: 0,
remainingDays,
dailyAllowance: remaining / remainingDays
};
}
function advanceMonthly(dateValue, dayOfMonth) {
const current = toDate(dateValue);
const next = addMonths(new Date(current.getFullYear(), current.getMonth(), 1), 1);
const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
next.setDate(Math.min(Number(dayOfMonth) || current.getDate(), last));
next.setHours(12, 0, 0, 0);
return dateKey(next);
}
function nextDueFromDay(dayOfMonth, from = new Date()) {
const base = toDate(from);
const candidate = new Date(base.getFullYear(), base.getMonth(), 1, 12);
const last = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
candidate.setDate(Math.min(Number(dayOfMonth) || 1, last));
if (dateKey(candidate) < dateKey(base)) return advanceMonthly(candidate, dayOfMonth);
return dateKey(candidate);
}
function daysUntil(dateValue, from = new Date()) {
const a = toDate(dateKey(from)).getTime();
const b = toDate(dateKey(dateValue)).getTime();
return Math.round((b - a) / 86400000);
}
function guessCategoryId(merchant, rules, categories) {
const key = normalizeMerchant(merchant);
if (!key) return null;
const exact = rules.find((r) => normalizeMerchant(r.merchantKey || r.merchant) === key);
if (exact) return exact.categoryId;
const partial = rules.find((r) => {
const ruleKey = normalizeMerchant(r.merchantKey || r.merchant);
return ruleKey && (key.includes(ruleKey) || ruleKey.includes(key));
});
if (partial) return partial.categoryId;
const keywordRules = [
[/全聯|家樂福|超市|便利商店|7-?eleven|全家|萊爾富|ok超商/, '生活'],
[/星巴克|咖啡|餐廳|便當|小吃|麥當勞|肯德基|foodpanda|ubereats/, '餐飲'],
[/捷運|公車|高鐵|台鐵|計程車|uber|停車|加油|中油/, '交通'],
[/藥局|診所|醫院|牙醫/, '醫療'],
[/netflix|spotify|youtube|訂閱|apple\.com/, '訂閱']
];
for (const [pattern, categoryName] of keywordRules) {
if (pattern.test(String(merchant || '').toLowerCase()) || pattern.test(key)) {
const cat = categories.find((c) => c.name.includes(categoryName) && c.kind === 'expense');
if (cat) return cat.id;
}
}
return null;
}

function parseCSV(text) {
const rows = [];
let row = [], field = '', quoted = false;
const input = String(text || '').replace(/^\uFEFF/, '');
for (let i = 0; i < input.length; i++) {
const ch = input[i], next = input[i + 1];
if (quoted) {
if (ch === '"' && next === '"') { field += '"'; i++;}
else if (ch === '"') quoted = false;
else field += ch;
} else if (ch === '"') quoted = true;
else if (ch === ',') { row.push(field); field = '';}
else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '';}
else if (ch!== '\r') field += ch;
}
if (field.length || row.length) { row.push(field); rows.push(row);}
return rows.filter((r) => r.some((cell) => String(cell).trim()!== ''));
}
const HEADER_ALIASES = {
date: ['date', '日期', '時間', '交易日期', '記帳日期', '發生日期'],
type: ['type', '類型', '收支', '收支類型', '收支區分', '種類'],
category: ['category', '分類', '類別', '科目', '項目分類'],
account: ['account', '帳戶', '帳本帳戶', '付款帳戶', '資產帳戶'],
toAccount: ['toaccount', 'to account', '轉入帳戶', '目標帳戶', '收款帳戶'],
amount: ['amount', '金額', '數額', '支出金額', '收入金額', '交易金額'],
merchant: ['merchant', '商家', '店家', '商店', '交易對象'],
note: ['note', '備註', '說明', '描述', '項目', '名稱', 'memo', 'description'],
tags: ['tags', '標籤'],
currency: ['currency', '幣別', '貨幣'],
uuid: ['uuid', 'id', '唯一識別碼']
};
function normalizeHeader(value) {
return String(value || '').normalize('NFKC').trim().toLowerCase().replace(/[\s_-]+/g, '');
}
function detectColumns(headers) {
const normalized = headers.map(normalizeHeader);
const columns = {};
for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
const aliasSet = aliases.map(normalizeHeader);
const index = normalized.findIndex((h) => aliasSet.includes(h));
if (index >= 0) columns[field] = index;
}
return columns;
}
function parseAmount(value) {
if (typeof value === 'number') return value;
const cleaned = String(value || '').replace(/NT\$|TWD|[$,，\s]/gi, '').replace(/^\((.*)\)$/, '-$1');
const number = Number(cleaned);
return Number.isFinite(number)? number: NaN;
}
function parseImportDate(value) {
const text = String(value || '').trim();
let match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
if (match) {
const [, y, m, d] = match;
const date = new Date(Number(y), Number(m) - 1, Number(d), 12);
if (date.getFullYear() !== Number(y) || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) return null;
return date.toISOString();
}
match = text.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
if (match) {
const [, y, m, d, hh = '12', mm = '00'] = match;
return new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)).toISOString();
}
match = text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
if (match) {
const [, m, d, y] = match;
return new Date(Number(y), Number(m) - 1, Number(d), 12).toISOString();
}
const parsed = new Date(text);
return Number.isNaN(parsed.getTime())? null: parsed.toISOString();
}
function inferType(rawType, amount) {
const text = String(rawType || '').trim().toLowerCase();
if (text === '收') return 'income';
if (text === '支') return 'expense';
if (/transfer|轉帳|轉入|轉出/.test(text)) return 'transfer';
if (/income|收入|薪水|薪資|入帳|收款/.test(text)) return 'income';
if (/expense|支出|消費|付款|花費/.test(text)) return 'expense';
return amount < 0? 'expense': 'income';
}
function mapCSVRows(text) {
const rows = parseCSV(text);
if (rows.length < 2) return { headers: rows[0] || [], columns: {}, records: [], errors: ['CSV 至少需要標題列與一筆資料']};
const headers = rows[0].map((h) => String(h).trim());
const columns = detectColumns(headers);
const errors = [];
if (columns.date === undefined) errors.push('找不到日期欄位');
if (columns.amount === undefined) errors.push('找不到金額欄位');
const records = [];
rows.slice(1).forEach((row, index) => {
const get = (field) => columns[field] === undefined? '': String(row[columns[field]]?? '').trim();
const amountRaw = parseAmount(get('amount'));
const occurredAt = parseImportDate(get('date'));
if (!occurredAt ||!Number.isFinite(amountRaw) || amountRaw === 0) {
errors.push(`第 ${index + 2} 列日期或金額無法解析`);
return;
}
const currency = get('currency').toUpperCase();
if (currency && currency !== 'TWD') {
errors.push(`第 ${index + 2} 列幣別 ${currency} 非 TWD，已略過`);
return;
}
const type = inferType(get('type'), amountRaw);
const rawCategory = get('category');
const categoryName = type === 'income' && rawCategory === '薪資' ? '月薪' : rawCategory;
const uuid = get('uuid');
records.push({
type,
amount: Math.abs(amountRaw),
categoryName: categoryName || (type === 'income'? '其他收入': '其他'),
accountName: get('account') || '現金',
toAccountName: get('toAccount'),
merchant: get('merchant'),
note: get('note'),
tags: get('tags'),
occurredAt,
source: 'import',
status: 'confirmed',
dedupeKey: uuid ? `import:${uuid}` : null
});
});
return { headers, columns, records, errors};
}
function toCSV(transactions, categories, accounts) {
const cat = new Map(categories.map((c) => [c.id, c.name]));
const acct = new Map(accounts.map((a) => [a.id, a.name]));
const quote = (v) => `"${String(v?? '').replace(/"/g, '""')}"`;
const lines = [['日期', '類型', '分類', '帳戶', '轉入帳戶', '金額', '商家', '備註', '來源', '狀態'].map(quote).join(',')];
for (const tx of transactions) {
lines.push([
dateKey(tx.occurredAt),
tx.type === 'income'? '收入': tx.type === 'transfer'? '轉帳': '支出',
cat.get(tx.categoryId) || '',
acct.get(tx.accountId) || '',
acct.get(tx.toAccountId) || '',
tx.amount,
tx.merchant || '',
tx.note || '',
tx.source || 'manual',
tx.status || 'confirmed'
].map(quote).join(','));
}
return '\uFEFF' + lines.join('\n');
}
function smoothPath(points) {
if (!points.length) return '';
let d = `M ${points[0][0]} ${points[0][1]}`;
for (let i = 0; i < points.length - 1; i++) {
const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1];
const p3 = points[Math.min(points.length - 1, i + 2)];
const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
}
return d;
}

function evaluateAmountExpression(value) {
const text = String(value ?? '').replace(/[,\s，]/g, '').replace(/×|x|X/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
if (!text || !/^[0-9.+\-*/()]+$/.test(text)) return null;
let pos = 0;
function parseExpression() {
let result = parseTerm();
while (text[pos] === '+' || text[pos] === '-') {
const op = text[pos++];
const rhs = parseTerm();
if (rhs === null) return null;
result = op === '+' ? result + rhs : result - rhs;
}
return result;
}
function parseTerm() {
let result = parseFactor();
while (text[pos] === '*' || text[pos] === '/') {
const op = text[pos++];
const rhs = parseFactor();
if (rhs === null || (op === '/' && rhs === 0)) return null;
result = op === '*' ? result * rhs : result / rhs;
}
return result;
}
function parseFactor() {
if (text[pos] === '+') { pos++; return parseFactor(); }
if (text[pos] === '-') { pos++; const v = parseFactor(); return v === null ? null : -v; }
if (text[pos] === '(') {
pos++;
const v = parseExpression();
if (v === null || text[pos] !== ')') return null;
pos++;
return v;
}
const match = text.slice(pos).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
if (!match) return null;
pos += match[0].length;
return Number(match[0]);
}
const result = parseExpression();
if (result === null || pos !== text.length || !Number.isFinite(result)) return null;
return Math.round(result * 100) / 100;
}

return {
pad, toDate, dateKey, monthKey, addMonths, monthLabel, money, signedMoney,
escapeHtml, normalizeMerchant, dedupeKey, isDuplicate, countsInStats,
totalsForMonth, monthlySeries, accountBalances, composition, budgetStats,
advanceMonthly, nextDueFromDay, daysUntil, guessCategoryId,
parseCSV, detectColumns, parseAmount, parseImportDate, inferType,
mapCSVRows, toCSV, smoothPath, evaluateAmountExpression
};
});
